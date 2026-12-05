use crate::common::{OpResult, MAX_OUTPUT_BYTES};
use base64::{engine::general_purpose, Engine as _};
use data_encoding::BASE32;

pub fn handle(op: &str, input_bytes: &[u8]) -> Option<OpResult> {
    match op {
        "to_base64" => {
            if (input_bytes.len() * 4) / 3 > MAX_OUTPUT_BYTES {
                return Some(Err("Input too large for Base64 output (exceeds 1 MB cap).".to_string()));
            }
            let enc = general_purpose::STANDARD.encode(input_bytes);
            Some(Ok(("To Base64".to_string(), enc.into_bytes(), None)))
        }
        "to_base32" => {
            let enc = BASE32.encode(input_bytes);
            Some(Ok(("To Base32".to_string(), enc.into_bytes(), None)))
        }
        "to_hex" => {
            if input_bytes.len() > MAX_OUTPUT_BYTES / 2 {
                return Some(Err("Input too large for Hex output (exceeds 1 MB cap).".to_string()));
            }
            let enc = hex::encode(input_bytes);
            Some(Ok(("To Hex".to_string(), enc.into_bytes(), None)))
        }
        "to_binary" => {
            if input_bytes.len() > MAX_OUTPUT_BYTES / 9 {
                return Some(Err("Input too large for Binary output (exceeds 1 MB cap).".to_string()));
            }
            let out = input_bytes
                .iter()
                .map(|b| format!("{:08b}", b))
                .collect::<Vec<_>>()
                .join(" ");
            Some(Ok(("To Binary".to_string(), out.into_bytes(), None)))
        }
        "b64url_encode" => {
            if (input_bytes.len() * 4) / 3 > MAX_OUTPUT_BYTES {
                return Some(Err("Input too large for Base64URL output (exceeds 1 MB cap).".to_string()));
            }
            let enc = general_purpose::URL_SAFE_NO_PAD.encode(input_bytes);
            Some(Ok(("To Base64URL".to_string(), enc.into_bytes(), None)))
        }
        "from_base64" => {
            let input_str = String::from_utf8_lossy(input_bytes);
            let cleaned: String = input_str.chars().filter(|c| !c.is_whitespace()).collect();
            let res = general_purpose::STANDARD
                .decode(&cleaned)
                .or_else(|_| general_purpose::URL_SAFE.decode(&cleaned))
                .or_else(|_| general_purpose::STANDARD_NO_PAD.decode(&cleaned))
                .or_else(|_| general_purpose::URL_SAFE_NO_PAD.decode(&cleaned))
                .map_err(|e| format!("Base64 decode failed: {}", e))
                .map(|d| ("From Base64".to_string(), d, None));
            Some(res)
        }
        "from_base32" => {
            let input_str = String::from_utf8_lossy(input_bytes);
            let cleaned: String = input_str
                .chars()
                .filter(|c| !c.is_whitespace())
                .collect::<String>()
                .to_uppercase();
            let res = BASE32
                .decode(cleaned.as_bytes())
                .map_err(|e| format!("Base32 decode failed: {}", e))
                .map(|d| ("From Base32".to_string(), d, None));
            Some(res)
        }
        "from_hex" => {
            let input_str = String::from_utf8_lossy(input_bytes);
            let cleaned: String = input_str
                .replace("0x", "")
                .replace("\\x", "")
                .chars()
                .filter(|c| !c.is_whitespace() && *c != ':' && *c != '-')
                .collect();
            let res = hex::decode(&cleaned)
                .map_err(|e| format!("Hex decode failed: {}", e))
                .map(|d| ("From Hex".to_string(), d, None));
            Some(res)
        }
        "from_binary" => {
            let input_str = String::from_utf8_lossy(input_bytes);
            let bits: String = input_str.chars().filter(|c| *c == '0' || *c == '1').collect();
            if bits.is_empty() || bits.len() % 8 != 0 {
                return Some(Err(
                    "Binary input must contain a multiple of 8 bits (0s and 1s).".to_string(),
                ));
            }
            let mut out = Vec::with_capacity(bits.len() / 8);
            for chunk in bits.as_bytes().chunks(8) {
                let s = std::str::from_utf8(chunk).unwrap();
                match u8::from_str_radix(s, 2) {
                    Ok(byte) => out.push(byte),
                    Err(e) => return Some(Err(e.to_string())),
                }
            }
            Some(Ok(("From Binary".to_string(), out, None)))
        }
        "b64url_decode" => {
            let input_str = String::from_utf8_lossy(input_bytes);
            let cleaned: String = input_str.chars().filter(|c| !c.is_whitespace()).collect();
            let res = general_purpose::URL_SAFE_NO_PAD
                .decode(&cleaned)
                .or_else(|_| general_purpose::URL_SAFE.decode(&cleaned))
                .map_err(|e| format!("Base64URL decode failed: {}", e))
                .map(|d| ("From Base64URL".to_string(), d, None));
            Some(res)
        }
        _ => None,
    }
}
