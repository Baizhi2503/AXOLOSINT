use std::io::Read;

pub const MAX_INPUT_BYTES: usize = 2 * 1024 * 1024; // 2 MB
pub const MAX_OUTPUT_BYTES: usize = 1024 * 1024;    // 1 MB (prevents zip bombs)

pub type OpResult = Result<(String, Vec<u8>, Option<String>), String>;

pub fn read_bounded<R: Read>(mut reader: R, limit: usize) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut buf = [0u8; 8192];
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Decompression failed: {}", e))?;
        if n == 0 {
            break;
        }
        if out.len() + n > limit {
            return Err("Decompressed output exceeded 1 MB safety limit (zip-bomb guard).".to_string());
        }
        out.extend_from_slice(&buf[..n]);
    }
    Ok(out)
}

pub fn shannon_entropy(bytes: &[u8]) -> f64 {
    if bytes.is_empty() {
        return 0.0;
    }
    let mut counts = [0usize; 256];
    for &b in bytes {
        counts[b as usize] += 1;
    }
    let len = bytes.len() as f64;
    let mut entropy = 0.0;
    for &c in &counts {
        if c > 0 {
            let p = c as f64 / len;
            entropy -= p * p.log2();
        }
    }
    (entropy * 100.0).round() / 100.0
}
