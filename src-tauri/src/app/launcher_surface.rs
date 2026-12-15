//! Opaque fallback for the picker during native window creation and resizing.
//! Mirror the renderer's persisted accent aliases and --surface values. Tests
//! compare both variants against the actual palette files to prevent drift.

pub(crate) fn rgb(accent: &str, dark: bool) -> [u8; 3] {
    let (day, night): (u32, u32) = match accent.trim().to_ascii_lowercase().as_str() {
        "#6366f1" | "#8b5cf6" => (0xfffbff, 0x221f29), // Iris
        "#3b82f6" | "#06b6d4" => (0xfbfdff, 0x1a2430), // Steel
        "#f43f5e" | "#ec4899" => (0xfffbfd, 0x291e25), // Rose
        "#f59e0b" => (0xfffcf8, 0x29211a),             // Copper
        "#94a3b8" => (0xfdfdff, 0x1f2125),             // Graphite
        _ => (0xfafffc, 0x182121),                     // Mint / unknown seed
    };
    let [_, red, green, blue] = (if dark { night } else { day }).to_be_bytes();
    [red, green, blue]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn underpaint_matches_every_light_and_dark_picker_surface() {
        let css = include_str!("../../../src/styles/palettes.css");
        let palettes = include_str!("../../../src/lib/palette.ts");
        let mut count = 0;
        for line in palettes.lines().filter(|line| line.contains("seed: \"#")) {
            let id = line
                .split("id: \"")
                .nth(1)
                .unwrap()
                .split('"')
                .next()
                .unwrap();
            let seed = line
                .split("seed: \"")
                .nth(1)
                .unwrap()
                .split('"')
                .next()
                .unwrap();
            let selector = format!(r#"[data-palette="{id}"]"#);
            let block = css
                .split_once(&selector)
                .unwrap()
                .1
                .split('}')
                .next()
                .unwrap();
            for (dark, token) in [(false, "--metal-light"), (true, "--metal-dark")] {
                let [r, g, b] = rgb(seed, dark);
                let expected = format!("{token}: #{r:02x}{g:02x}{b:02x}");
                assert!(
                    block.contains(&expected),
                    "surface mismatch for {id}: {expected}"
                );
            }
            count += 1;
        }
        assert_eq!(count, 6);
    }

    #[test]
    fn fallback_and_legacy_seeds_match_renderer_aliases() {
        for (old, current) in [
            ("#8B5CF6", "#6366f1"),
            (" #06b6d4 ", "#3b82f6"),
            ("#ec4899", "#f43f5e"),
            ("invalid", "#10b981"),
        ] {
            for dark in [true, false] {
                assert_eq!(rgb(old, dark), rgb(current, dark));
            }
        }
    }
}
