use crate::common::{shannon_entropy, OpResult};
use std::collections::HashMap;

fn hex_dump(bytes: &[u8], limit: usize) -> String {
    let slice = &bytes[..bytes.len().min(limit)];
    let mut out = Vec::new();
    for (row, chunk) in slice.chunks(16).enumerate() {
        let hex_cols: Vec<String> = chunk.iter().map(|b| format!("{:02x}", b)).collect();
        let ascii: String = chunk
            .iter()
            .map(|&b| if (0x20..=0x7e).contains(&b) { b as char } else { '.' })
            .collect();
        out.push(format!("{:08x}: {:<47}  |{}|", row * 16, hex_cols.join(" "), ascii));
    }
    if bytes.len() > limit {
        out.push(format!("... ({} more bytes omitted; use Export File)", bytes.len() - limit));
    }
    out.join("\n")
}

pub fn handle(op: &str, input_bytes: &[u8]) -> Option<OpResult> {
    match op {
        "magic_check" => {
            let sig = if input_bytes.starts_with(b"MZ") {
                "Windows PE Executable / DLL (MZ)"
            } else if input_bytes.starts_with(b"\x7fELF") {
                "Linux ELF Binary"
            } else if input_bytes.starts_with(b"%PDF-") {
                "PDF Document"
            } else if input_bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                "PNG Image"
            } else if input_bytes.starts_with(b"\xff\xd8\xff") {
                "JPEG Image"
            } else if input_bytes.starts_with(b"PK\x03\x04") {
                "ZIP / DOCX / APK / JAR Archive"
            } else if input_bytes.starts_with(b"\x1f\x8b") {
                "GZIP Compressed Stream"
            } else if input_bytes.starts_with(b"SQLite format 3\x00") {
                "SQLite 3 Database"
            } else {
                "Raw / Plaintext / Unrecognized Header"
            };
            let ent = shannon_entropy(input_bytes);
            let report = format!(
                "Detected Header : {}\nBuffer Size     : {} bytes\nShannon Entropy : {:.2} / 8.00\nFirst 16 Bytes  : {}",
                sig,
                input_bytes.len(),
                ent,
                hex::encode(&input_bytes[..input_bytes.len().min(16)])
            );
            Some(Ok(("Magic & Entropy".to_string(), report.into_bytes(), None)))
        }
        "hex_dump" => {
            let dump = hex_dump(input_bytes, 512);
            Some(Ok(("Hex Dump (xxd)".to_string(), dump.into_bytes(), None)))
        }
        "strings" => {
            let mut found = Vec::new();
            let mut cur = Vec::new();
            for &b in input_bytes {
                if (0x20..=0x7e).contains(&b) {
                    cur.push(b);
                } else {
                    if cur.len() >= 6 {
                        found.push(String::from_utf8_lossy(&cur).into_owned());
                    }
                    cur.clear();
                }
            }
            if cur.len() >= 6 {
                found.push(String::from_utf8_lossy(&cur).into_owned());
            }
            let total = found.len();
            let out = if found.is_empty() {
                "No printable ASCII strings (>= 6 chars) found.".to_string()
            } else {
                found.into_iter().take(120).collect::<Vec<_>>().join("\n")
            };
            Some(Ok((
                "Extract Strings".to_string(),
                out.into_bytes(),
                Some(format!("{} printable string(s) found", total)),
            )))
        }
        "byte_freq" => {
            let mut counts = HashMap::new();
            for &b in input_bytes {
                *counts.entry(b).or_insert(0usize) += 1;
            }
            let mut pairs: Vec<(u8, usize)> = counts.into_iter().collect();
            pairs.sort_by(|a, b| b.1.cmp(&a.1));
            let total = input_bytes.len().max(1) as f64;
            let lines: Vec<String> = pairs
                .iter()
                .take(25)
                .map(|(b, c)| {
                    let ch = if (0x20..=0x7e).contains(b) {
                        format!("'{}'", *b as char)
                    } else {
                        "non-print".to_string()
                    };
                    format!(
                        "0x{:02x} ({:<9}) : {:>6} ({:.2}%)",
                        b,
                        ch,
                        c,
                        (*c as f64 / total) * 100.0
                    )
                })
                .collect();
            Some(Ok((
                "Byte Frequency".to_string(),
                lines.join("\n").into_bytes(),
                Some(format!("{} unique byte values", pairs.len())),
            )))
        }
        "strip_nulls" => {
            let out: Vec<u8> = input_bytes.iter().copied().filter(|&b| b != 0).collect();
            Some(Ok(("Strip Null Bytes".to_string(), out, None)))
        }
        "utf16le_to_utf8" => {
            if input_bytes.len() % 2 != 0 {
                return Some(Err("UTF-16LE buffer must have an even number of bytes.".to_string()));
            }
            let u16s: Vec<u16> = input_bytes
                .chunks_exact(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .collect();
            let res = String::from_utf16(&u16s)
                .map_err(|e| format!("Invalid UTF-16LE sequence: {}", e))
                .map(|decoded| ("UTF-16LE -> UTF-8".to_string(), decoded.into_bytes(), None));
            Some(res)
        }
        _ => None,
    }
}
