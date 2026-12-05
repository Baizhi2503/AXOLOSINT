use crate::common::OpResult;
use regex::Regex;
use std::collections::BTreeSet;
use std::sync::OnceLock;

pub fn handle(op: &str, input_bytes: &[u8]) -> Option<OpResult> {
    let input_str = String::from_utf8_lossy(input_bytes);
    match op {
        "json_beautify" => {
            let res = serde_json::from_str::<serde_json::Value>(&input_str)
                .map_err(|e| format!("Invalid JSON: {}", e))
                .map(|val| ("JSON Beautify".to_string(), serde_json::to_string_pretty(&val).unwrap().into_bytes(), None));
            Some(res)
        }
        "json_minify" => {
            let res = serde_json::from_str::<serde_json::Value>(&input_str)
                .map_err(|e| format!("Invalid JSON: {}", e))
                .map(|val| ("JSON Minify".to_string(), serde_json::to_string(&val).unwrap().into_bytes(), None));
            Some(res)
        }
        "escape_str" => {
            let escaped = input_str.escape_default().to_string();
            Some(Ok(("Escape String".to_string(), escaped.into_bytes(), None)))
        }
        "unescape_str" => {
            let out = input_str
                .replace("\\n", "\n")
                .replace("\\r", "\r")
                .replace("\\t", "\t")
                .replace("\\\"", "\"")
                .replace("\\'", "'")
                .replace("\\\\", "\\");
            Some(Ok(("Unescape String".to_string(), out.into_bytes(), None)))
        }
        "strip_tags" => {
            static TAG_RE: OnceLock<Regex> = OnceLock::new();
            static ANSI_RE: OnceLock<Regex> = OnceLock::new();
            let tag_re = TAG_RE.get_or_init(|| Regex::new(r"<[^>]+>").unwrap());
            let ansi_re = ANSI_RE.get_or_init(|| Regex::new(r"\x1b\[[0-9;]*[A-Za-z]").unwrap());
            let no_ansi = ansi_re.replace_all(&input_str, "");
            let clean = tag_re.replace_all(&no_ansi, "").into_owned();
            Some(Ok(("Strip HTML/ANSI".to_string(), clean.into_bytes(), None)))
        }
        "to_upper" => Some(Ok(("Uppercase".to_string(), input_str.to_uppercase().into_bytes(), None))),
        "to_lower" => Some(Ok(("Lowercase".to_string(), input_str.to_lowercase().into_bytes(), None))),
        "text_stats" => {
            let lines = input_str.lines().count();
            let words = input_str.split_whitespace().count();
            let chars = input_str.chars().count();
            let out = format!(
                "Bytes      : {}\nCharacters : {}\nWords      : {}\nLines      : {}",
                input_bytes.len(),
                chars,
                words,
                lines
            );
            Some(Ok(("Text Stats".to_string(), out.into_bytes(), None)))
        }
        "sort_lines" => {
            let mut lines: Vec<&str> = input_str.lines().collect();
            lines.sort_unstable();
            Some(Ok(("Sort Lines".to_string(), lines.join("\n").into_bytes(), None)))
        }
        "unique_lines" => {
            let mut seen = BTreeSet::new();
            let mut out = Vec::new();
            for line in input_str.lines() {
                if seen.insert(line) {
                    out.push(line);
                }
            }
            Some(Ok(("Unique Lines".to_string(), out.join("\n").into_bytes(), None)))
        }
        _ => None,
    }
}
