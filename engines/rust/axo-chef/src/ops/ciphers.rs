use crate::common::OpResult;

fn rot_n(bytes: &[u8], shift: u8) -> Vec<u8> {
    bytes
        .iter()
        .map(|&b| match b {
            b'a'..=b'z' => b'a' + (b - b'a' + shift) % 26,
            b'A'..=b'Z' => b'A' + (b - b'A' + shift) % 26,
            _ => b,
        })
        .collect()
}

fn atbash(bytes: &[u8]) -> Vec<u8> {
    bytes
        .iter()
        .map(|&b| match b {
            b'a'..=b'z' => b'z' - (b - b'a'),
            b'A'..=b'Z' => b'Z' - (b - b'A'),
            _ => b,
        })
        .collect()
}

fn vigenere(bytes: &[u8], key: &str, decrypt: bool) -> Result<Vec<u8>, String> {
    let shifts: Vec<u8> = key
        .bytes()
        .filter(|b| b.is_ascii_alphabetic())
        .map(|b| b.to_ascii_lowercase() - b'a')
        .collect();
    if shifts.is_empty() {
        return Err("Vigenere key must contain at least one letter (A-Z).".to_string());
    }
    let mut idx = 0usize;
    let out = bytes
        .iter()
        .map(|&b| {
            if b.is_ascii_lowercase() {
                let s = shifts[idx % shifts.len()];
                idx += 1;
                let offset = if decrypt { (26 - s) % 26 } else { s };
                b'a' + (b - b'a' + offset) % 26
            } else if b.is_ascii_uppercase() {
                let s = shifts[idx % shifts.len()];
                idx += 1;
                let offset = if decrypt { (26 - s) % 26 } else { s };
                b'A' + (b - b'A' + offset) % 26
            } else {
                b
            }
        })
        .collect();
    Ok(out)
}

pub fn handle(op: &str, input_bytes: &[u8], param: &str) -> Option<OpResult> {
    match op {
        "rot13" => Some(Ok(("ROT13".to_string(), rot_n(input_bytes, 13), None))),
        "atbash" => Some(Ok(("Atbash Cipher".to_string(), atbash(input_bytes), None))),
        "caesar" => {
            let shift_raw: i32 = param.trim().parse().unwrap_or(13);
            let shift = shift_raw.rem_euclid(26) as u8;
            Some(Ok((format!("Caesar (+{})", shift), rot_n(input_bytes, shift), None)))
        }
        "vigenere_dec" => Some(
            vigenere(input_bytes, param, true)
                .map(|out| (format!("Vigenere Decrypt ({})", param.trim()), out, None)),
        ),
        "vigenere_enc" => Some(
            vigenere(input_bytes, param, false)
                .map(|out| (format!("Vigenere Encrypt ({})", param.trim()), out, None)),
        ),
        _ => None,
    }
}
