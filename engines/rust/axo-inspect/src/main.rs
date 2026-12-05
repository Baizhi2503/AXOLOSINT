use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{self, Read};
use std::path::Path;

#[derive(Deserialize)]
struct RequestPayload {
    file_path: Option<String>,
    original_name: Option<String>,
    hex_data: Option<String>,
}

#[derive(Serialize)]
struct InspectResult {
    target_name: String,
    size_bytes: usize,
    sha256: String,
    detected_type: String,
    category: String,
    spoof_warning: Option<String>,
    entropy: f64,
    entropy_verdict: String,
    strings_total: usize,
    suspicious_strings: Vec<String>,
    strings_sample: Vec<String>,
}

#[derive(Serialize)]
struct ResponseEnvelope {
    ok: bool,
    data: Option<InspectResult>,
    error: Option<String>,
}

fn emit(ok: bool, data: Option<InspectResult>, error: Option<String>) {
    let env = ResponseEnvelope { ok, data, error };
    println!("{}", serde_json::to_string(&env).unwrap());
}

fn detect_magic(bytes: &[u8]) -> (&'static str, &'static str, &'static [&'static str]) {
    if bytes.is_empty() {
        return ("Empty File (0 bytes)", "empty", &[]);
    }
    if bytes.starts_with(b"MZ") {
        return ("Windows PE Executable / DLL (MZ)", "executable", &["exe", "dll", "sys", "scr"]);
    }
    if bytes.starts_with(b"\x7fELF") {
        return ("Linux ELF Binary", "executable", &["elf", "so", "bin", "out"]);
    }
    if bytes.starts_with(b"\xfe\xed\xfa\xce")
        || bytes.starts_with(b"\xfe\xed\xfa\xcf")
        || bytes.starts_with(b"\xcf\xfa\xed\xfe")
        || bytes.starts_with(b"\xca\xfe\xba\xbe")
    {
        return ("macOS Mach-O Binary", "executable", &["macho", "dylib", "bin"]);
    }
    if bytes.starts_with(b"%PDF-") {
        return ("PDF Document", "document", &["pdf"]);
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return ("PNG Image", "image", &["png"]);
    }
    if bytes.starts_with(b"\xff\xd8\xff") {
        return ("JPEG Image", "image", &["jpg", "jpeg"]);
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return ("GIF Image", "image", &["gif"]);
    }
    if bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(b"PK\x05\x06") {
        return ("ZIP Archive (or DOCX/APK/JAR)", "archive", &["zip", "docx", "xlsx", "pptx", "jar", "apk"]);
    }
    if bytes.starts_with(b"Rar!\x1a\x07") {
        return ("RAR Archive", "archive", &["rar"]);
    }
    if bytes.starts_with(b"7z\xbc\xaf\x27\x1c") {
        return ("7-Zip Archive", "archive", &["7z"]);
    }
    if bytes.starts_with(b"\x1f\x8b") {
        return ("GZIP Compressed Stream", "archive", &["gz", "tgz"]);
    }
    if bytes.starts_with(b"SQLite format 3\x00") {
        return ("SQLite 3 Database", "database", &["db", "sqlite", "sqlite3"]);
    }
    if bytes.starts_with(b"#!") {
        return ("Unix Shebang Script", "script", &["sh", "py", "pl", "rb", "bash"]);
    }

    let sample = &bytes[..bytes.len().min(4096)];
    let printable_count = sample
        .iter()
        .filter(|&&b| (0x20..=0x7e).contains(&b) || b == b'\n' || b == b'\r' || b == b'\t')
        .count();

    if printable_count as f64 / sample.len() as f64 > 0.90 {
        return ("ASCII / UTF-8 Plaintext or Script", "text", &["txt", "json", "xml", "js", "py", "ps1", "bat", "md", "csv", "log", "html"]);
    }

    ("Unknown Binary / Raw Data", "binary", &[])
}

fn check_spoofing(filename: &str, category: &str, expected_exts: &[&str]) -> Option<String> {
    let ext = Path::new(filename)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())?;

    if category == "executable" && !expected_exts.contains(&ext.as_str()) {
        return Some(format!(
            "CRITICAL: File extension is '.{}' but magic bytes reveal an executable binary!",
            ext
        ));
    }

    if !expected_exts.is_empty() && !expected_exts.contains(&ext.as_str()) {
        return Some(format!(
            "Mismatch: File has '.{}' extension but header matches {} ({}).",
            ext,
            category,
            expected_exts.join("/")
        ));
    }

    None
}

fn shannon_entropy(bytes: &[u8]) -> (f64, &'static str) {
    if bytes.is_empty() {
        return (0.0, "Empty (0.00)");
    }

    let mut counts = [0usize; 256];
    for &b in bytes {
        counts[b as usize] += 1;
    }

    let len = bytes.len() as f64;
    let mut entropy = 0.0;
    for &count in &counts {
        if count > 0 {
            let p = count as f64 / len;
            entropy -= p * p.log2();
        }
    }

    let rounded = (entropy * 100.0).round() / 100.0;
    let verdict = if rounded >= 7.2 {
        "High Entropy (Likely Packed, Compressed, or Encrypted)"
    } else if rounded >= 5.0 {
        "Moderate Entropy (Standard Compiled Code / Structured Binary)"
    } else {
        "Low Entropy (Plaintext, Config, or Unpacked Data)"
    };

    (rounded, verdict)
}

fn extract_strings(bytes: &[u8], min_len: usize) -> (usize, Vec<String>, Vec<String>) {
    let mut all_strings = Vec::new();
    let mut current = Vec::new();

    for &b in bytes {
        if (0x20..=0x7e).contains(&b) {
            current.push(b);
        } else {
            if current.len() >= min_len {
                if let Ok(s) = String::from_utf8(current.clone()) {
                    all_strings.push(s);
                }
            }
            current.clear();
        }
    }
    if current.len() >= min_len {
        if let Ok(s) = String::from_utf8(current) {
            all_strings.push(s);
        }
    }

    let keywords = [
        "http://",
        "https://",
        "powershell",
        "cmd.exe",
        "createremotethread",
        "virtualalloc",
        "writeprocessmemory",
        "loadlibrary",
        "getprocaddress",
        "urldownloadtofile",
        "shellexecute",
        "winexec",
        "base64",
        "/bin/sh",
        "/bin/bash",
        "chmod +x",
        "wget ",
        "curl ",
    ];

    let mut suspicious = Vec::new();
    for s in &all_strings {
        let lower = s.to_lowercase();
        if keywords.iter().any(|kw| lower.contains(kw)) {
            let trimmed = if s.len() > 75 {
                format!("{}...", &s[..72])
            } else {
                s.clone()
            };
            if !suspicious.contains(&trimmed) {
                suspicious.push(trimmed);
            }
            if suspicious.len() >= 10 {
                break;
            }
        }
    }

    let sample: Vec<String> = all_strings
        .iter()
        .filter(|s| s.len() >= 6)
        .take(12)
        .map(|s| {
            if s.len() > 60 {
                format!("{}...", &s[..57])
            } else {
                s.clone()
            }
        })
        .collect();

    (all_strings.len(), suspicious, sample)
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

    let (bytes, target_name) = if let Some(ref path_str) = req.file_path {
        if let Ok(meta) = fs::metadata(path_str) {
            if meta.len() > 15 * 1024 * 1024 {
                emit(false, None, Some("Payload exceeds 15 MB inspection limit.".to_string()));
                return;
            }
        }
        let data = match fs::read(path_str) {
            Ok(d) => d,
            Err(e) => {
                emit(false, None, Some(format!("Failed to read file: {}", e)));
                return;
            }
        };
        let name = req.original_name.clone().unwrap_or_else(|| {
            Path::new(path_str)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("uploaded_file")
                .to_string()
        });
        (data, name)
    } else if let Some(ref hex_str) = req.hex_data {
        let cleaned: String = hex_str.chars().filter(|c| !c.is_whitespace()).collect();
        match hex::decode(&cleaned) {
            Ok(d) => (d, req.original_name.unwrap_or_else(|| "raw_hex_payload".to_string())),
            Err(e) => {
                emit(false, None, Some(format!("Invalid hex string: {}", e)));
                return;
            }
        }
    } else {
        emit(false, None, Some("Provide either 'file_path' or 'hex_data'.".to_string()));
        return;
    };

    if bytes.len() > 15 * 1024 * 1024 {
        emit(false, None, Some("Payload exceeds 15 MB inspection limit.".to_string()));
        return;
    }

    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let sha256 = hex::encode(hasher.finalize());

    let (detected_type, category, expected_exts) = detect_magic(&bytes);
    let spoof_warning = check_spoofing(&target_name, category, expected_exts);
    let (entropy, entropy_verdict) = shannon_entropy(&bytes);
    let (strings_total, suspicious_strings, strings_sample) = extract_strings(&bytes, 5);

    emit(
        true,
        Some(InspectResult {
            target_name,
            size_bytes: bytes.len(),
            sha256,
            detected_type: detected_type.to_string(),
            category: category.to_string(),
            spoof_warning,
            entropy,
            entropy_verdict: entropy_verdict.to_string(),
            strings_total,
            suspicious_strings,
            strings_sample,
        }),
        None,
    );
}