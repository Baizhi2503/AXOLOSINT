use crate::common::OpResult;

fn score_english(bytes: &[u8]) -> f64 {
    let mut score = 0.0;
    for &b in bytes {
        match b {
            b' ' | b'e' | b'E' | b't' | b'T' | b'a' | b'A' | b'o' | b'O' | b'i' | b'I' | b'n' | b'N' => {
                score += 3.0;
            }
            b's' | b'S' | b'h' | b'H' | b'r' | b'R' | b'd' | b'D' | b'l' | b'L' | b'u' | b'U' => {
                score += 2.0;
            }
            0x21..=0x7e | b'\n' | b'\r' | b'\t' => score += 0.5,
            _ => score -= 6.0,
        }
    }
    score
}

fn xor_bruteforce_1byte(bytes: &[u8]) -> (Vec<u8>, String) {
    let mut ranked: Vec<(u8, f64, Vec<u8>)> = (0u8..=255)
        .map(|k| {
            let dec: Vec<u8> = bytes.iter().map(|&b| b ^ k).collect();
            let sc = score_english(&dec);
            (k, sc, dec)
        })
        .collect();

    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let best_key = ranked[0].0;
    let best_out = ranked[0].2.clone();

    let top5: Vec<String> = ranked
        .iter()
        .take(5)
        .map(|(k, _, dec)| {
            let sample: String = String::from_utf8_lossy(dec)
                .chars()
                .take(40)
                .map(|c| if c.is_control() { '.' } else { c })
                .collect();
            format!("0x{:02x}: {}", k, sample)
        })
        .collect();

    let note = format!("Best key 0x{:02x} | Top 5: {}", best_key, top5.join("  ||  "));
    (best_out, note)
}

pub fn handle(op: &str, input_bytes: &[u8], param: &str) -> Option<OpResult> {
    match op {
        "reverse" => {
            let mut rev = input_bytes.to_vec();
            rev.reverse();
            Some(Ok(("Reverse Bytes".to_string(), rev, None)))
        }
        "xor" => {
            let trimmed = param.trim();
            if trimmed.is_empty() {
                return Some(Err("Provide an XOR key (text or 0xHEX).".to_string()));
            }
            let key_bytes = if let Some(hex_part) = trimmed.strip_prefix("0x") {
                match hex::decode(hex_part) {
                    Ok(b) => b,
                    Err(e) => return Some(Err(format!("Invalid hex XOR key: {}", e))),
                }
            } else {
                trimmed.as_bytes().to_vec()
            };
            if key_bytes.is_empty() {
                return Some(Err("XOR key cannot be empty.".to_string()));
            }
            let out: Vec<u8> = input_bytes
                .iter()
                .enumerate()
                .map(|(i, &b)| b ^ key_bytes[i % key_bytes.len()])
                .collect();
            Some(Ok((format!("XOR ({})", trimmed), out, None)))
        }
        "xor_brute" => {
            let (out, note) = xor_bruteforce_1byte(input_bytes);
            Some(Ok(("XOR Brute (1-Byte)".to_string(), out, Some(note))))
        }
        "add_bytes" => {
            let val: i32 = match param.trim().parse() {
                Ok(v) => v,
                Err(_) => return Some(Err("Enter a valid integer offset (e.g. 5 or -5).".to_string())),
            };
            let out: Vec<u8> = input_bytes
                .iter()
                .map(|&b| ((b as i32 + val).rem_euclid(256)) as u8)
                .collect();
            Some(Ok((format!("ADD Bytes ({:+})", val), out, None)))
        }
        "sub_bytes" => {
            let val: i32 = match param.trim().parse() {
                Ok(v) => v,
                Err(_) => return Some(Err("Enter a valid integer offset (e.g. 5).".to_string())),
            };
            let out: Vec<u8> = input_bytes
                .iter()
                .map(|&b| ((b as i32 - val).rem_euclid(256)) as u8)
                .collect();
            Some(Ok((format!("SUB Bytes (-{})", val), out, None)))
        }
        "bitwise_not" => {
            let out: Vec<u8> = input_bytes.iter().map(|&b| !b).collect();
            Some(Ok(("Bitwise NOT".to_string(), out, None)))
        }
        _ => None,
    }
}
