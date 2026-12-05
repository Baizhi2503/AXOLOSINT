use crate::common::{read_bounded, OpResult, MAX_OUTPUT_BYTES};
use flate2::read::{DeflateDecoder, GzDecoder, ZlibDecoder};
use flate2::write::{DeflateEncoder, GzEncoder, ZlibEncoder};
use flate2::Compression;
use std::io::Write;

pub fn handle(op: &str, input_bytes: &[u8]) -> Option<OpResult> {
    match op {
        "gunzip" => {
            let dec = GzDecoder::new(input_bytes);
            Some(read_bounded(dec, MAX_OUTPUT_BYTES).map(|out| ("Gunzip".to_string(), out, None)))
        }
        "gzip" => {
            let mut enc = GzEncoder::new(Vec::new(), Compression::default());
            if let Err(e) = enc.write_all(input_bytes) {
                return Some(Err(e.to_string()));
            }
            Some(enc.finish().map_err(|e| e.to_string()).map(|out| ("Gzip".to_string(), out, None)))
        }
        "zlib_inflate" => {
            let dec = ZlibDecoder::new(input_bytes);
            Some(read_bounded(dec, MAX_OUTPUT_BYTES).map(|out| ("Zlib Inflate".to_string(), out, None)))
        }
        "zlib_deflate" => {
            let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
            if let Err(e) = enc.write_all(input_bytes) {
                return Some(Err(e.to_string()));
            }
            Some(enc.finish().map_err(|e| e.to_string()).map(|out| ("Zlib Deflate".to_string(), out, None)))
        }
        "raw_inflate" => {
            let dec = DeflateDecoder::new(input_bytes);
            Some(read_bounded(dec, MAX_OUTPUT_BYTES).map(|out| ("Raw Deflate Inflate".to_string(), out, None)))
        }
        _ => None,
    }
}
