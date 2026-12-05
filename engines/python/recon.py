import ipaddress
import json
import re
import socket
import sys
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeout
from datetime import datetime

import dns.resolver
import requests
import whois

DOMAIN_REGEX = re.compile(
    r"^(?=.{1,253}$)(?!-)[A-Za-z0-9-]{1,63}(?<!-)(\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))+$"
)


def emit(ok: bool, data=None, error: str | None = None) -> None:
    print(json.dumps({"ok": ok, "data": data, "error": error}, default=str))
    sys.stdout.flush()


def is_public_ip(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
        return not (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
        )
    except ValueError:
        return False


def format_date(val) -> str | None:
    if isinstance(val, list):
        val = val[0] if val else None
    if isinstance(val, datetime):
        return val.strftime("%Y-%m-%d")
    return str(val) if val else None


def resolve_dns(domain: str) -> dict:
    resolver = dns.resolver.Resolver()
    resolver.timeout = 3.0
    resolver.lifetime = 5.0

    records = {}
    for rtype in ("A", "AAAA", "MX", "NS", "TXT"):
        try:
            answers = resolver.resolve(domain, rtype)
            if rtype == "MX":
                records[rtype] = [
                    f"{r.preference} {str(r.exchange).rstrip('.')}" for r in answers
                ]
            elif rtype == "TXT":
                records[rtype] = [
                    b"".join(r.strings).decode("utf-8", errors="replace")
                    for r in answers
                ]
            else:
                records[rtype] = [str(r).rstrip(".") for r in answers]
        except Exception:
            records[rtype] = []

    return records


def fetch_whois(target: str) -> dict:
    try:
        w = whois.whois(target)
        name_servers = w.name_servers or []
        if isinstance(name_servers, str):
            name_servers = [name_servers]
        return {
            "registrar": w.registrar or "Unknown",
            "creation_date": format_date(w.creation_date),
            "expiration_date": format_date(w.expiration_date),
            "org": w.org or "Redacted / Private",
            "country": w.country or "Unknown",
            "name_servers": sorted({ns.lower() for ns in name_servers})[:4],
        }
    except Exception as exc:
        return {"error": str(exc)}


def fetch_ip_intel(ip_str: str) -> dict:
    if not is_public_ip(ip_str):
        return {"error": "Target resolves to a non-public or reserved IP address."}

    try:
        resp = requests.get(
            f"http://ip-api.com/json/{ip_str}",
            params={"fields": "status,message,country,regionName,city,isp,org,as,query"},
            timeout=4,
        )
        payload = resp.json()
        if payload.get("status") != "success":
            return {"error": payload.get("message", "IP lookup failed")}
        return {
            "ip": payload.get("query"),
            "location": f"{payload.get('city')}, {payload.get('regionName')}, {payload.get('country')}",
            "isp": payload.get("isp"),
            "org": payload.get("org"),
            "asn": payload.get("as"),
        }
    except Exception as exc:
        return {"error": str(exc)}


def main() -> None:
    try:
        raw_input = sys.stdin.read()
        payload = json.loads(raw_input) if raw_input.strip() else {}
    except json.JSONDecodeError as exc:
        emit(False, error=f"Invalid JSON input: {exc}")
        sys.exit(1)

    target = str(payload.get("target", "")).strip().lower()
    target = re.sub(r"^https?://", "", target).split("/")[0].split(":")[0]

    if not target:
        emit(False, error="Missing target domain or IP address.")
        return

    is_ip = False
    try:
        ipaddress.ip_address(target)
        is_ip = True
    except ValueError:
        is_ip = False

    if is_ip:
        if not is_public_ip(target):
            emit(False, error="Private, loopback, or reserved IP addresses are blocked.")
            return

        emit(
            True,
            data={
                "target": target,
                "type": "ip",
                "ip_intel": fetch_ip_intel(target),
                "whois": fetch_whois(target),
            },
        )
        return

    if not DOMAIN_REGEX.match(target):
        emit(False, error=f"Invalid domain or IPv4/IPv6 format: '{target}'")
        return

    with ThreadPoolExecutor(max_workers=2) as pool:
        dns_future = pool.submit(resolve_dns, target)
        whois_future = pool.submit(fetch_whois, target)

        dns_records = dns_future.result()
        primary_ip = dns_records["A"][0] if dns_records.get("A") else None

        if not primary_ip:
            try:
                primary_ip = socket.gethostbyname(target)
            except Exception:
                primary_ip = None

        ip_future = pool.submit(fetch_ip_intel, primary_ip) if primary_ip else None
        ip_intel = ip_future.result() if ip_future else {"error": "No A record found"}

        try:
            whois_info = whois_future.result(timeout=5.0)
        except FuturesTimeout:
            whois_info = {"error": "WHOIS lookup timed out"}
        except Exception as exc:
            whois_info = {"error": str(exc)}

    emit(
        True,
        data={
            "target": target,
            "type": "domain",
            "dns": dns_records,
            "ip_intel": ip_intel,
            "whois": whois_info,
        },
    )


if __name__ == "__main__":
    main()