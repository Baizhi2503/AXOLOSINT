use crate::common::OpResult;
use std::time::{SystemTime, UNIX_EPOCH};

fn is_leap(y: i64) -> bool {
    (y % 4 == 0 && y % 100 != 0) || (y % 400 == 0)
}

fn format_utc(unix_secs: i64) -> String {
    let days = unix_secs.div_euclid(86_400);
    let rem = unix_secs.rem_euclid(86_400);
    let hour = rem / 3600;
    let min = (rem % 3600) / 60;
    let sec = rem % 60;

    // Howard Hinnant's civil_from_days
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    let _ = is_leap(year);

    format!("{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z", year, m, d, hour, min, sec)
}

pub fn handle(op: &str, input_bytes: &[u8]) -> Option<OpResult> {
    let input_str = String::from_utf8_lossy(input_bytes);
    let trimmed = input_str.trim();

    match op {
        "unix_convert" => {
            if let Ok(num) = trimmed.parse::<i64>() {
                let (secs, millis) = if num.abs() > 1_000_000_000_000 {
                    (num.div_euclid(1000), num)
                } else {
                    (num, num.saturating_mul(1000))
                };
                let out = format!(
                    "UTC / ISO 8601 : {}\nUnix Seconds   : {}\nUnix Millis    : {}",
                    format_utc(secs),
                    secs,
                    millis
                );
                Some(Ok(("Unix <-> UTC".to_string(), out.into_bytes(), None)))
            } else {
                Some(Err("Enter a Unix epoch integer (seconds or milliseconds).".to_string()))
            }
        }
        "win_filetime" => {
            let ft: i64 = match trimmed.parse() {
                Ok(v) => v,
                Err(_) => return Some(Err("Enter a 64-bit Windows FILETIME integer.".to_string())),
            };
            let unix_secs = (ft / 10_000_000) - 11_644_473_600;
            let out = format!(
                "FILETIME : {}\nUTC Time : {}\nUnix Sec : {}",
                ft,
                format_utc(unix_secs),
                unix_secs
            );
            Some(Ok(("Windows FILETIME".to_string(), out.into_bytes(), None)))
        }
        "webkit_time" => {
            let wk: i64 = match trimmed.parse() {
                Ok(v) => v,
                Err(_) => return Some(Err("Enter a Chrome/WebKit microsecond timestamp.".to_string())),
            };
            let unix_secs = (wk / 1_000_000) - 11_644_473_600;
            let out = format!(
                "WebKit   : {}\nUTC Time : {}\nUnix Sec : {}",
                wk,
                format_utc(unix_secs),
                unix_secs
            );
            Some(Ok(("WebKit Timestamp".to_string(), out.into_bytes(), None)))
        }
        "now_epoch" => {
            let dur = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
            let secs = dur.as_secs() as i64;
            let millis = dur.as_millis();
            let out = format!(
                "Current UTC  : {}\nUnix Seconds : {}\nUnix Millis  : {}",
                format_utc(secs),
                secs,
                millis
            );
            Some(Ok(("Current Epoch".to_string(), out.into_bytes(), None)))
        }
        _ => None,
    }
}
