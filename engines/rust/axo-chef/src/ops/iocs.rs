use crate::common::OpResult;
use regex::Regex;
use std::collections::BTreeSet;
use std::sync::OnceLock;

fn extract_iocs_filtered(text: &str, kind: &str) -> (Vec<u8>, String) {
    static URL_RE: OnceLock<Regex> = OnceLock::new();
    static IP_RE: OnceLock<Regex> = OnceLock::new();
    static DOMAIN_RE: OnceLock<Regex> = OnceLock::new();
    static SHA256_RE: OnceLock<Regex> = OnceLock::new();
    static MD5_RE: OnceLock<Regex> = OnceLock::new();
    static EMAIL_RE: OnceLock<Regex> = OnceLock::new();

    let url_re = URL_RE.get_or_init(|| Regex::new(r#"https?://[^\s"'<>\]\)]+"#).unwrap());
    let ip_re = IP_RE.get_or_init(|| Regex::new(r"\b(?:\d{1,3}\.){3}\d{1,3}\b").unwrap());
    let domain_re = DOMAIN_RE.get_or_init(|| Regex::new(r"\b(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,12}\b").unwrap());
    let sha256_re = SHA256_RE.get_or_init(|| Regex::new(r"\b[a-fA-F0-9]{64}\b").unwrap());
    let md5_re = MD5_RE.get_or_init(|| Regex::new(r"\b[a-fA-F0-9]{32}\b").unwrap());
    let email_re = EMAIL_RE.get_or_init(|| Regex::new(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b").unwrap());

    let collect_unique = |re: &Regex| -> Vec<String> {
        let mut set = BTreeSet::new();
        for m in re.find_iter(text) {
            set.insert(m.as_str().to_string());
            if set.len() >= 40 {
                break;
            }
        }
        set.into_iter().collect()
    };

    let mut sections = Vec::new();
    let mut total = 0usize;

    if kind == "all" || kind == "urls" {
        let urls = collect_unique(&url_re);
        total += urls.len();
        if !urls.is_empty() {
            sections.push(format!("[URLs ({})]\n{}", urls.len(), urls.join("\n")));
        }
    }
    if kind == "all" || kind == "ips" || kind == "net" {
        let ips = collect_unique(&ip_re);
        total += ips.len();
        if !ips.is_empty() {
            sections.push(format!("[IPv4 ({})]\n{}", ips.len(), ips.join("\n")));
        }
    }
    if kind == "net" {
        let doms = collect_unique(&domain_re);
        total += doms.len();
        if !doms.is_empty() {
            sections.push(format!("[Domains ({})]\n{}", doms.len(), doms.join("\n")));
        }
    }
    if kind == "all" || kind == "emails" {
        let emails = collect_unique(&email_re);
        total += emails.len();
        if !emails.is_empty() {
            sections.push(format!("[Emails ({})]\n{}", emails.len(), emails.join("\n")));
        }
    }
    if kind == "all" || kind == "hashes" {
        let sha256s = collect_unique(&sha256_re);
        let md5s = collect_unique(&md5_re);
        total += sha256s.len() + md5s.len();
        if !sha256s.is_empty() {
            sections.push(format!("[SHA-256 ({})]\n{}", sha256s.len(), sha256s.join("\n")));
        }
        if !md5s.is_empty() {
            sections.push(format!("[MD5 ({})]\n{}", md5s.len(), md5s.join("\n")));
        }
    }

    let body = if sections.is_empty() {
        "No matching IOCs detected in buffer.".to_string()
    } else {
        sections.join("\n\n")
    };

    (body.into_bytes(), format!("Extracted {} unique item(s)", total))
}

pub fn handle(op: &str, input_bytes: &[u8]) -> Option<OpResult> {
    let input_str = String::from_utf8_lossy(input_bytes);
    match op {
        "extract_iocs" => {
            let (out, note) = extract_iocs_filtered(&input_str, "all");
            Some(Ok(("Extract All IOCs".to_string(), out, Some(note))))
        }
        "extract_urls" => {
            let (out, note) = extract_iocs_filtered(&input_str, "urls");
            Some(Ok(("Extract URLs".to_string(), out, Some(note))))
        }
        "extract_ips" => {
            let (out, note) = extract_iocs_filtered(&input_str, "net");
            Some(Ok(("Extract IPs/Domains".to_string(), out, Some(note))))
        }
        "extract_hashes" => {
            let (out, note) = extract_iocs_filtered(&input_str, "hashes");
            Some(Ok(("Extract Hashes".to_string(), out, Some(note))))
        }
        "extract_emails" => {
            let (out, note) = extract_iocs_filtered(&input_str, "emails");
            Some(Ok(("Extract Emails".to_string(), out, Some(note))))
        }
        _ => None,
    }
}
