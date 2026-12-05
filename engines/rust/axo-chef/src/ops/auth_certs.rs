use crate::common::OpResult;
use base64::{engine::general_purpose, Engine as _};
use sha2::{Digest, Sha256};

fn decode_jwt(input: &str) -> Result<(Vec<u8>, String), String> {
    let parts: Vec<&str> = input.trim().split('.').collect();
    if parts.len() < 2 || parts.len() > 3 {
        return Err("Invalid JWT format (expected 2 or 3 dot-separated segments).".to_string());
    }

    let decode_part = |seg: &str| -> Result<serde_json::Value, String> {
        let raw = general_purpose::URL_SAFE_NO_PAD
            .decode(seg)
            .or_else(|_| general_purpose::URL_SAFE.decode(seg))
            .map_err(|e| format!("JWT Base64URL decode failed: {}", e))?;
        serde_json::from_slice(&raw).map_err(|e| format!("JWT JSON parse failed: {}", e))
    };

    let header = decode_part(parts[0])?;
    let payload = decode_part(parts[1])?;
    let sig_status = if parts.len() == 3 && !parts[2].is_empty() {
        format!("Present ({} chars, unverified)", parts[2].len())
    } else {
        "NONE / Unsigned (alg: none risk!)".to_string()
    };

    let formatted = format!(
        "=== HEADER ===\n{}\n\n=== PAYLOAD ===\n{}\n\n=== SIGNATURE ===\n{}",
        serde_json::to_string_pretty(&header).unwrap(),
        serde_json::to_string_pretty(&payload).unwrap(),
        sig_status
    );
    Ok((formatted.into_bytes(), "Decoded JWT header & claims".to_string()))
}

fn inspect_pem(input: &str) -> Result<(Vec<u8>, String), String> {
    let mut lines = Vec::new();
    let mut body_b64 = String::new();
    let mut label = "Unknown PEM Block".to_string();

    for line in input.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("-----BEGIN ") {
            label = rest.trim_end_matches("-----").to_string();
        } else if trimmed.starts_with("-----END ") {
            break;
        } else if !trimmed.is_empty() {
            body_b64.push_str(trimmed);
        }
    }

    if body_b64.is_empty() {
        return Err("No PEM header/body found (expected -----BEGIN ...-----).".to_string());
    }

    let der = general_purpose::STANDARD
        .decode(&body_b64)
        .map_err(|e| format!("Invalid PEM Base64 payload: {}", e))?;

    let mut hasher = Sha256::new();
    hasher.update(&der);
    let fp = hex::encode(hasher.finalize());

    lines.push(format!("PEM Object Type : {}", label));
    lines.push(format!("DER Byte Length : {} bytes", der.len()));
    lines.push(format!("SHA-256 Digest  : {}", fp));
    lines.push(format!(
        "DER Hex Prefix  : {}",
        hex::encode(&der[..der.len().min(64)])
    ));

    Ok((lines.join("\n").into_bytes(), format!("Parsed PEM: {}", label)))
}

pub fn handle(op: &str, input_bytes: &[u8]) -> Option<OpResult> {
    let input_str = String::from_utf8_lossy(input_bytes);
    match op {
        "jwt_decode" => Some(decode_jwt(&input_str).map(|(out, note)| ("JWT Inspect".to_string(), out, Some(note)))),
        "pem_inspect" => Some(inspect_pem(&input_str).map(|(out, note)| ("PEM Inspect".to_string(), out, Some(note)))),
        _ => None,
    }
}
