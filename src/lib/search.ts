import { emptyQuery, type Kind, type Query } from "@/lib/types";

/**
 * The backend can rank only positive indexed terms. Symbols and exclusion-
 * only queries are valid searches too, but SQLite orders them by recency.
 * Never remove syntax or rewrite keyboard variants before sending the query.
 */
export function automaticSort(text: string): "recent" | "relevance" {
  for (const [term] of text.matchAll(/[!-]?"[^"]*"?|\S+/gu)) {
    if (/^[!-](?=\p{L}|")/u.test(term)) continue;
    if (/[\p{L}\p{N}]/u.test(term)) return "relevance";
  }
  return "recent";
}

/** The quick picker never inherits a filter or sort from the library. */
export function pickerQuery(text: string, kind: Kind | null): Query {
  return {
    ...emptyQuery(),
    text,
    kinds: kind ? [kind] : [],
    sort: automaticSort(text),
    limit: 60,
  };
}
