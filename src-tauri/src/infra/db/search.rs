//! Compile user text into bound FTS5 terms and, where FTS drops punctuation,
//! literal checks. Only a genuinely blank search means "show all history".

use regex::Regex;

const MIN_PREFIX_LEN: usize = 2;

/// FTS5's NOT is binary: exclusion-only searches need a SQL anti-join.
pub(crate) enum Expression {
    Match(String),
    Exclude(String),
}

pub(crate) struct Literal {
    pub forms: Vec<String>,
    pub exclude: bool,
}

#[derive(Default)]
pub(crate) struct Plan {
    pub expression: Option<Expression>,
    pub literals: Vec<Literal>,
    focus: Option<String>,
}

impl Plan {
    /// Match only the last positive term for positioning the visible excerpt.
    /// The index, not this regex, decides which rows qualify.
    pub fn focus(&self) -> Option<Regex> {
        let pattern = self.focus.as_ref()?;
        if pattern.len() > 2048 {
            return None;
        }
        Regex::new(pattern).ok()
    }
}

/// Standalone MATCH expression. History queries use `plan` as they also
/// support exclusions alone and punctuation that is not indexed by unicode61.
pub fn build(input: &str) -> Option<String> {
    match plan(input).expression? {
        Expression::Match(expr) => Some(expr),
        Expression::Exclude(_) => None,
    }
}

/// Bare words are ANDed, the last word also accepts prefix matches, quoted
/// phrases keep whole tokens, and -word excludes. All FTS input is quoted.
pub(crate) fn plan(input: &str) -> Plan {
    let input = input.trim();
    let mut plan = Plan::default();
    if input.is_empty() {
        return plan;
    }
    let tokens = tokenize(input);
    let mut terms = Vec::new();
    let mut excluded = Vec::new();
    for (i, token) in tokens.iter().enumerate() {
        let negative = token.kind == TokenKind::Exclude;
        let cleaned = sanitize(&token.text);
        let literal = cleaned.is_empty()
            || token
                .text
                .chars()
                .any(|c| !c.is_alphanumeric() && !separator(c));
        if literal {
            // C++, C#, #tags, URLs and emoji must not degrade to "C", a
            // bare word, or an unfiltered timeline. FTS still narrows mixed
            // searches before the exact punctuation check.
            plan.literals.push(Literal {
                forms: keyboard_forms(&token.text.to_ascii_lowercase()),
                exclude: negative,
            });
        }
        let prefix = token.kind == TokenKind::Word
            && i + 1 == tokens.len()
            && cleaned.chars().count() >= MIN_PREFIX_LEN;
        if !negative {
            let text = if literal { &token.text } else { &cleaned };
            plan.focus = Some(focus_pattern(text, literal, prefix));
        }
        if cleaned.is_empty() || (negative && literal) {
            continue;
        }

        let mut choices = vec![];
        for form in keyboard_forms(&cleaned) {
            let quoted = quote(&form);
            if prefix {
                // The exact term contributes to BM25 as well as the prefix.
                // Otherwise "notebook" ties "note" for a search for "note".
                choices.push(format!("{quoted}*"));
            }
            choices.push(quoted);
        }
        let part = if choices.len() == 1 {
            choices.pop().unwrap()
        } else {
            format!("({})", choices.join(" OR "))
        };
        if negative {
            excluded.push(part);
        } else {
            terms.push(part);
        }
    }
    if !terms.is_empty() {
        let mut expr = terms.join(" AND ");
        for term in excluded {
            expr.push_str(" NOT ");
            expr.push_str(&term);
        }
        plan.expression = Some(Expression::Match(expr));
    } else if !excluded.is_empty() {
        plan.expression = Some(Expression::Exclude(excluded.join(" OR ")));
    } else if plan.literals.is_empty() {
        // An unmatched quote or empty quoted phrase still isn't a blank query.
        plan.literals.push(Literal {
            forms: vec![input.to_ascii_lowercase()],
            exclude: false,
        });
        plan.focus = Some(focus_pattern(input, true, false));
    }
    plan
}

/// Keep the original spelling and at most four keyboard variants. This works
/// with existing indexes and does not rewrite the user's clipboard data.
fn keyboard_forms(text: &str) -> Vec<String> {
    let mut forms = vec![text.to_owned()];
    if text.contains(['ی', 'ي', 'ک', 'ك']) {
        for kaf in ["ک", "ك"] {
            for yeh in ["ی", "ي"] {
                let form = text.replace(['ک', 'ك'], kaf).replace(['ی', 'ي'], yeh);
                if !forms.contains(&form) {
                    forms.push(form);
                }
            }
        }
    }
    forms
}

fn focus_pattern(text: &str, literal: bool, prefix: bool) -> String {
    let body = keyboard_forms(text)
        .iter()
        .map(|form| regex::escape(form).replace(' ', r"[\s\x{200c}]+"))
        .collect::<Vec<_>>()
        .join("|");
    let before = if literal { "" } else { r"\b" };
    let after = if literal || prefix { "" } else { r"\b" };
    format!("(?i){before}(?:{body}){after}")
}

/// Return a compact, Unicode-safe snippet only when the matching text would
/// otherwise be beyond the visible part of the row.
pub(crate) fn excerpt(text: &str, start: usize) -> String {
    let left = text[..start]
        .char_indices()
        .rev()
        .nth(11)
        .map_or(0, |(n, _)| n);
    let right = text[start..]
        .char_indices()
        .nth(105)
        .map_or(text.len(), |(n, _)| start + n);
    let mut result = String::new();
    if left > 0 {
        result.push('…');
    }
    result.push_str(
        &text[left..right]
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" "),
    );
    if right < text.len() {
        result.push('…');
    }
    result
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum TokenKind {
    Word,
    Phrase,
    Exclude,
}

#[derive(Debug)]
struct Token {
    text: String,
    kind: TokenKind,
}

fn tokenize(input: &str) -> Vec<Token> {
    let mut tokens = Vec::new();
    let mut chars = input.chars().peekable();

    while let Some(&c) = chars.peek() {
        if c.is_whitespace() {
            chars.next();
            continue;
        }
        let mut text = String::new();
        let mut kind = TokenKind::Word;
        if c == '-' || c == '!' {
            chars.next();
            // Treat --flags, negative numbers, and isolated signs literally.
            if chars
                .peek()
                .is_some_and(|ch| ch.is_alphabetic() || *ch == '"')
            {
                kind = TokenKind::Exclude;
            } else {
                text.push(c);
            }
        }

        if chars.peek() == Some(&'"') {
            chars.next();
            if kind == TokenKind::Word {
                kind = TokenKind::Phrase;
            }
            for c in chars.by_ref() {
                if c == '"' {
                    break;
                }
                text.push(c);
            }
        } else {
            while let Some(&c) = chars.peek() {
                if c.is_whitespace() {
                    break;
                }
                text.push(c);
                chars.next();
            }
        }

        if !text.trim().is_empty() {
            tokens.push(Token { text, kind });
        }
    }
    tokens
}

fn separator(c: char) -> bool {
    c.is_whitespace() || c == '\u{200c}'
}

fn sanitize(s: &str) -> String {
    s.chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn quote(s: &str) -> String {
    format!("\"{}\"", s.replace('"', "\"\""))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_input_has_no_expression() {
        assert!(build("").is_none());
        assert!(build("   ").is_none());
        assert!(build("!!!").is_none());
    }

    #[test]
    fn last_word_is_a_prefix() {
        let expr = build("hello wor").unwrap();
        assert_eq!(expr, r#""hello" AND ("wor"* OR "wor")"#);
    }

    #[test]
    fn single_char_gets_no_wildcard() {
        assert_eq!(build("a").unwrap(), "\"a\"");
    }

    #[test]
    fn phrases_are_preserved() {
        let expr = build("\"hello world\" x").unwrap();
        assert!(expr.contains("\"hello world\""));
    }

    #[test]
    fn exclusions_become_not() {
        let expr = build("rust -python").unwrap();
        assert!(expr.contains("NOT \"python\""));
    }

    #[test]
    fn fts_operators_cannot_leak_through() {
        // Any of these would be a syntax error if passed to FTS5 verbatim.
        for input in [
            "a AND (b OR c*",
            "foo: bar",
            "\"unclosed",
            "* * *",
            "NEAR(a b)",
        ] {
            if let Some(expr) = build(input) {
                assert!(
                    !expr.contains("NEAR("),
                    "operator leaked from {input:?}: {expr}"
                );
                assert!(!expr.contains(':'), "colon leaked from {input:?}: {expr}");
            }
        }
    }

    #[test]
    fn unicode_is_searchable() {
        let expr = build("سلام دنیا").unwrap();
        assert!(expr.contains("سلام"));
    }
}
