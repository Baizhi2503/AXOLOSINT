use crate::common::OpResult;

pub fn handle(op: &str, input_bytes: &[u8]) -> Option<OpResult> {
    let input_str = String::from_utf8_lossy(input_bytes);
    match op {
        "url_decode" => {
            let res = urlencoding::decode(&input_str)
                .map_err(|e| format!("URL decode failed: {}", e))
                .map(|d| ("URL Decode".to_string(), d.into_owned().into_bytes(), None));
            Some(res)
        }
        "url_encode" => {
            let encoded = urlencoding::encode(&input_str).into_owned();
            Some(Ok(("URL Encode".to_string(), encoded.into_bytes(), None)))
        }
        "defang" => {
            let out = input_str
                .replace("https://", "hxxps[://]")
                .replace("http://", "hxxp[://]")
                .replace('.', "[.]");
            Some(Ok(("Defang URL/IP".to_string(), out.into_bytes(), None)))
        }
        "fang" => {
            let out = input_str
                .replace("hxxps[://]", "https://")
                .replace("hxxp[://]", "http://")
                .replace("hxxps://", "https://")
                .replace("hxxp://", "http://")
                .replace("[.]", ".");
            Some(Ok(("Fang URL/IP".to_string(), out.into_bytes(), None)))
        }
        "parse_uri" => {
            let trimmed = input_str.trim();
            let Some((scheme, rest)) = trimmed.split_once("://") else {
                return Some(Err("Expected URI with scheme (e.g. https://host/path?a=1).".to_string()));
            };
            let (host_port, path_query) = rest.split_once('/').unwrap_or((rest, ""));
            let (path_part, query_part) = path_query.split_once('?').unwrap_or((path_query, ""));
            let mut out = vec![
                format!("Scheme : {}", scheme),
                format!("Host   : {}", host_port),
                format!("Path   : /{}", path_part),
            ];
            if !query_part.is_empty() {
                out.push("Query Params:".to_string());
                for kv in query_part.split('&') {
                    let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
                    let dec_v = urlencoding::decode(v).unwrap_or_else(|_| v.into());
                    out.push(format!("  • {} = {}", k, dec_v));
                }
            }
            Some(Ok(("Parse URI".to_string(), out.join("\n").into_bytes(), None)))
        }
        _ => None,
    }
}
