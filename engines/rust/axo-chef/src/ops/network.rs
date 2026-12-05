use crate::common::OpResult;
use std::net::{Ipv4Addr, Ipv6Addr};

pub fn handle(op: &str, input_bytes: &[u8]) -> Option<OpResult> {
    if op != "ip_convert" {
        return None;
    }
    let input_str = String::from_utf8_lossy(input_bytes);
    let trimmed = input_str.trim();

    if let Ok(v4) = trimmed.parse::<Ipv4Addr>() {
        let n = u32::from(v4);
        let out = format!(
            "IPv4    : {}\nDecimal : {}\nHex     : 0x{:08x}\nBinary  : {:032b}\nIPv6Map : ::ffff:{}",
            v4, n, n, n, v4
        );
        Some(Ok(("IPv4 Convert".to_string(), out.into_bytes(), None)))
    } else if let Ok(v6) = trimmed.parse::<Ipv6Addr>() {
        let n = u128::from(v6);
        let out = format!("IPv6    : {}\nDecimal : {}\nHex     : 0x{:032x}", v6, n, n);
        Some(Ok(("IPv6 Convert".to_string(), out.into_bytes(), None)))
    } else if let Ok(num) = trimmed.parse::<u32>() {
        let v4 = Ipv4Addr::from(num);
        let out = format!("Decimal : {}\nIPv4    : {}\nHex     : 0x{:08x}", num, v4, num);
        Some(Ok(("Int -> IPv4".to_string(), out.into_bytes(), None)))
    } else if let Some(hex_str) = trimmed.strip_prefix("0x") {
        let num = match u32::from_str_radix(hex_str, 16) {
            Ok(n) => n,
            Err(_) => return Some(Err("Invalid hex IPv4 value.".to_string())),
        };
        let v4 = Ipv4Addr::from(num);
        let out = format!("Hex     : 0x{:08x}\nIPv4    : {}\nDecimal : {}", num, v4, num);
        Some(Ok(("Hex -> IPv4".to_string(), out.into_bytes(), None)))
    } else {
        Some(Err("Enter an IPv4, IPv6, decimal u32, or 0xHEX IP.".to_string()))
    }
}
