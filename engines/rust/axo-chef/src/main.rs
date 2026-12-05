mod common;
mod ops;

use crate::common::{OpResult, MAX_INPUT_BYTES, MAX_OUTPUT_BYTES};
use base64::{engine::general_purpose, Engine as _};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{self, Read};

#[derive(Deserialize)]
struct RequestPayload {
    op: String,
    input_b64: Option<String>,
    file_path: Option<String>,
    param: Option<String>,
}

#[derive(Serialize)]
struct ChefResult {
    op_label: String,
    output_b64: String,
    preview_text: String,
    is_binary: bool,
    byte_len: usize,
    sha256: String,
    notes: Option<String>,
}

#[derive(Serialize)]
struct ResponseEnvelope {
    ok: bool,
    data: Option<ChefResult>,
    error: Option<String>,
}

fn emit(ok: bool, data: Option<ChefResult>, error: Option<String>) {
    let env = ResponseEnvelope { ok, data, error };
    println!("{}", serde_json::to_string(&env).unwrap());
}

fn load_input_bytes(req: &RequestPayload) -> Result<Vec<u8>, String> {
    if let Some(ref path_str) = req.file_path {
        let meta = fs::metadata(path_str).map_err(|e| format!("Failed to stat file: {}", e))?;
        if meta.len() as usize > MAX_INPUT_BYTES {
            return Err("File exceeds 2 MB Decoder/Analyser processing limit.".to_string());
        }
        fs::read(path_str).map_err(|e| format!("Failed to read file: {}", e))
    } else if let Some(ref b64) = req.input_b64 {
        let bytes = general_purpose::STANDARD
            .decode(b64.trim())
            .map_err(|e| format!("Internal base64 transport error: {}", e))?;
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("Input exceeds 2 MB limit.".to_string());
        }
        Ok(bytes)
    } else {
        Err("No input bytes provided.".to_string())
    }
}

fn dispatch_op(op: &str, input_bytes: Vec<u8>, param: &str) -> OpResult {
    if op == "load" {
        return Ok(("Raw Input Loaded".to_string(), input_bytes, None));
    }

    ops::encoding::handle(op, &input_bytes)
        .or_else(|| ops::url_web::handle(op, &input_bytes))
        .or_else(|| ops::ciphers::handle(op, &input_bytes, param))
        .or_else(|| ops::bitwise::handle(op, &input_bytes, param))
        .or_else(|| ops::compression::handle(op, &input_bytes))
        .or_else(|| ops::hashing::handle(op, &input_bytes, param))
        .or_else(|| ops::binary_forensics::handle(op, &input_bytes))
        .or_else(|| ops::auth_certs::handle(op, &input_bytes))
        .or_else(|| ops::network::handle(op, &input_bytes))
        .or_else(|| ops::timestamps::handle(op, &input_bytes))
        .or_else(|| ops::iocs::handle(op, &input_bytes))
        .or_else(|| ops::text_json::handle(op, &input_bytes))
        .unwrap_or_else(|| Err(format!("Unsupported operation: {}", op)))
}

fn main() {
    let mut raw_input = String::new();
    if let Err(e) = io::stdin().read_to_string(&mut raw_input) {
        emit(false, None, Some(format!("Failed reading stdin: {}", e)));
        std::process::exit(1);
    }

    let req: RequestPayload = match serde_json::from_str(&raw_input) {
        Ok(r) => r,
        Err(e) => {
            emit(false, None, Some(format!("Invalid JSON payload: {}", e)));
            std::process::exit(1);
        }
    };

    let input_bytes = match load_input_bytes(&req) {
        Ok(b) => b,
        Err(e) => {
            emit(false, None, Some(e));
            return;
        }
    };

    let param = req.param.unwrap_or_default();
    let (op_label, out_bytes, notes) = match dispatch_op(req.op.as_str(), input_bytes, &param) {
        Ok(v) => v,
        Err(e) => {
            emit(false, None, Some(e));
            return;
        }
    };

    if out_bytes.len() > MAX_OUTPUT_BYTES {
        emit(false, None, Some("Transformed output exceeded 1 MB safety cap.".to_string()));
        return;
    }

    let mut hasher = Sha256::new();
    hasher.update(&out_bytes);
    let sha256 = hex::encode(hasher.finalize());

    let is_utf8 = std::str::from_utf8(&out_bytes).is_ok();
    let control_bytes = out_bytes
        .iter()
        .filter(|&&b| b < 0x20 && b != b'\n' && b != b'\r' && b != b'\t')
        .count();
    let is_binary = !is_utf8 || (!out_bytes.is_empty() && control_bytes * 10 > out_bytes.len());

    let preview_text = if is_binary {
        let hex_preview = hex::encode(&out_bytes[..out_bytes.len().min(256)]);
        format!("[Binary Output — {} bytes]\nHex Preview:\n{}", out_bytes.len(), hex_preview)
    } else {
        let s = String::from_utf8_lossy(&out_bytes);
        s.chars().take(1500).collect()
    };

    emit(
        true,
        Some(ChefResult {
            op_label,
            output_b64: general_purpose::STANDARD.encode(&out_bytes),
            preview_text,
            is_binary,
            byte_len: out_bytes.len(),
            sha256,
            notes,
        }),
        None,
    );
}
