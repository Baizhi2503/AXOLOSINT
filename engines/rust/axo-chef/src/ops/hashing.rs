use crate::common::OpResult;
use crc32fast::Hasher as Crc32Hasher;
use hmac::{Hmac, Mac};
use md5::Md5;
use sha1::Sha1;
use sha2::{Digest, Sha256, Sha512};

pub fn handle(op: &str, input_bytes: &[u8], param: &str) -> Option<OpResult> {
    match op {
        "md5" => {
            let mut h = Md5::new();
            h.update(input_bytes);
            Some(Ok(("MD5".to_string(), hex::encode(h.finalize()).into_bytes(), None)))
        }
        "sha1" => {
            let mut h = Sha1::new();
            h.update(input_bytes);
            Some(Ok(("SHA-1".to_string(), hex::encode(h.finalize()).into_bytes(), None)))
        }
        "sha256" => {
            let mut h = Sha256::new();
            h.update(input_bytes);
            Some(Ok(("SHA-256".to_string(), hex::encode(h.finalize()).into_bytes(), None)))
        }
        "sha512" => {
            let mut h = Sha512::new();
            h.update(input_bytes);
            Some(Ok(("SHA-512".to_string(), hex::encode(h.finalize()).into_bytes(), None)))
        }
        "crc32" => {
            let mut h = Crc32Hasher::new();
            h.update(input_bytes);
            Some(Ok((
                "CRC32".to_string(),
                format!("{:08x}", h.finalize()).into_bytes(),
                None,
            )))
        }
        "hmac_sha256" => {
            let key = param.trim();
            if key.is_empty() {
                return Some(Err("Provide an HMAC secret key.".to_string()));
            }
            type HmacSha256 = Hmac<Sha256>;
            let mut mac = match HmacSha256::new_from_slice(key.as_bytes()) {
                Ok(m) => m,
                Err(e) => return Some(Err(e.to_string())),
            };
            mac.update(input_bytes);
            let digest = hex::encode(mac.finalize().into_bytes());
            Some(Ok(("HMAC-SHA256".to_string(), digest.into_bytes(), None)))
        }
        _ => None,
    }
}
