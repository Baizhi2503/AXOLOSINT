use aho_corasick::{AhoCorasickBuilder, MatchKind};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::env;
use std::fs;
use std::io::{self, BufRead, Write};

#[derive(Deserialize)]
struct PhraseRule {
    pattern: String,
    #[serde(default)]
    anger: i32,
    #[serde(default)]
    kindness: i32,
    #[serde(default)]
    charm: i32,
    #[serde(default)]
    intellect: i32,
    #[serde(default)]
    joy: i32,
}

#[derive(Deserialize)]
struct MessageInput {
    id: String,
    user_id: String,
    content: String,
}

#[derive(Deserialize)]
struct BatchRequest {
    batch_id: String,
    messages: Vec<MessageInput>,
}

#[derive(Serialize, Default, Clone)]
struct StatDelta {
    anger: i32,
    kindness: i32,
    charm: i32,
    intellect: i32,
    joy: i32,
    matched_phrases: Vec<String>,
}

#[derive(Serialize)]
struct BatchResponse {
    batch_id: String,
    deltas: HashMap<String, StatDelta>,
}

fn is_word_boundary(bytes: &[u8], start: usize, end: usize) -> bool {
    let left_ok = start == 0 || !bytes[start - 1].is_ascii_alphanumeric();
    let right_ok = end >= bytes.len() || !bytes[end].is_ascii_alphanumeric();
    left_ok && right_ok
}

fn main() {
    let rules_path = env::args()
        .nth(1)
        .unwrap_or_else(|| "phrases.json".to_string());

    let raw_rules = fs::read_to_string(&rules_path)
        .unwrap_or_else(|e| panic!("Failed to read {}: {}", rules_path, e));
    let rules: Vec<PhraseRule> =
        serde_json::from_str(&raw_rules).expect("Invalid phrases.json format");

    let patterns: Vec<String> = rules.iter().map(|r| r.pattern.to_lowercase()).collect();
    let ac = AhoCorasickBuilder::new()
        .ascii_case_insensitive(true)
        .match_kind(MatchKind::LeftmostLongest)
        .build(&patterns)
        .expect("Failed to compile Aho-Corasick automaton");

    let stdin = io::stdin();
    let mut stdout = io::stdout();

    for line in stdin.lock().lines() {
        let Ok(raw_line) = line else { break };
        if raw_line.trim().is_empty() {
            continue;
        }

        let Ok(req) = serde_json::from_str::<BatchRequest>(&raw_line) else {
            continue;
        };

        let mut user_deltas: HashMap<String, StatDelta> = HashMap::new();

        for msg in req.messages {
            let bytes = msg.content.as_bytes();
            let mut msg_delta = StatDelta::default();
            let mut matched_any = false;

            for mat in ac.find_iter(&msg.content) {
                if !is_word_boundary(bytes, mat.start(), mat.end()) {
                    continue;
                }
                let rule = &rules[mat.pattern().as_usize()];
                msg_delta.anger += rule.anger;
                msg_delta.kindness += rule.kindness;
                msg_delta.charm += rule.charm;
                msg_delta.intellect += rule.intellect;
                msg_delta.joy += rule.joy;
                if !msg_delta.matched_phrases.contains(&rule.pattern) {
                    msg_delta.matched_phrases.push(rule.pattern.clone());
                }
                matched_any = true;
            }

            if matched_any {
                let entry = user_deltas.entry(msg.user_id).or_default();
                entry.anger = (entry.anger + msg_delta.anger).clamp(-15, 15);
                entry.kindness = (entry.kindness + msg_delta.kindness).clamp(-15, 15);
                entry.charm = (entry.charm + msg_delta.charm).clamp(-15, 15);
                entry.intellect = (entry.intellect + msg_delta.intellect).clamp(-15, 15);
                entry.joy = (entry.joy + msg_delta.joy).clamp(-15, 15);
                for phrase in msg_delta.matched_phrases {
                    if !entry.matched_phrases.contains(&phrase) {
                        entry.matched_phrases.push(phrase);
                    }
                }
            }
        }

        let resp = BatchResponse {
            batch_id: req.batch_id,
            deltas: user_deltas,
        };

        if let Ok(json_out) = serde_json::to_string(&resp) {
            let _ = writeln!(stdout, "{}", json_out);
            let _ = stdout.flush();
        }
    }
}