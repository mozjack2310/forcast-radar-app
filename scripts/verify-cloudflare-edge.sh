#!/usr/bin/env bash
set -euo pipefail

python3 - << 'PYEOF'
import ssl
import sys
import urllib.error
import urllib.request

ctx = ssl.create_default_context()
HEADERS = {"User-Agent": "ForRad-Edge-Auditor/1.0"}


class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


opener = urllib.request.build_opener(
    urllib.request.HTTPSHandler(context=ctx),
    NoRedirectHandler(),
)


def check_redirect_domain():
    url = "https://forradwx.com/test-path?lat=33.52"
    print(f"[1/3] Auditing Edge 301 Redirect: {url}")
    req = urllib.request.Request(url, headers=HEADERS, method="HEAD")
    try:
        resp = opener.open(req, timeout=10)
        code = resp.getcode()
        hdrs = {k.lower(): v for k, v in resp.info().items()}
    except urllib.error.HTTPError as e:
        code = e.code
        hdrs = {k.lower(): v for k, v in e.headers.items()}
    except Exception as exc:
        print(f"  ❌ [FAIL] Could not reach {url}: {exc}")
        return False

    location = hdrs.get("location", "")
    if code == 301 and location == "https://forradwx.app/test-path?lat=33.52":
        print(f"  ✅ [PASS] 301 Redirect verified -> {location}")
        return True
    elif "[" in location or "]" in location:
        print(f"  ❌ [FAIL] Markdown brackets detected in Location header: {location}")
        return False
    else:
        print(f"  ⚠️ [WARN] Expected 301 to https://forradwx.app/test-path?lat=33.52, got HTTP {code} -> {location}")
        return False


def check_primary_gateway():
    url = "https://forradwx.app"
    print(f"[2/3] Auditing Primary Published Application: {url}")
    req = urllib.request.Request(url, headers=HEADERS, method="GET")
    try:
        resp = opener.open(req, timeout=10)
        code = resp.getcode()
        if code == 200:
            print(f"  ✅ [PASS] Primary Next.js Gateway reachable (HTTP {code})")
            return True
        print(f"  ⚠️ [WARN] Unexpected status code: HTTP {code}")
        return False
    except urllib.error.HTTPError as e:
        print(f"  ❌ [FAIL] HTTP {e.code} returned from {url} (Is forrad-cloudflared up?)")
        return False
    except Exception as exc:
        print(f"  ❌ [FAIL] Connection error to {url}: {exc}")
        return False


def check_api_cache_bypass():
    url = "https://forradwx.app/api/alerts"
    print(f"[3/3] Auditing API Cache Bypass Rule: {url}")
    req = urllib.request.Request(url, headers=HEADERS, method="GET")
    try:
        resp = opener.open(req, timeout=10)
        hdrs = {k.lower(): v for k, v in resp.info().items()}
        cf_cache = hdrs.get("cf-cache-status", "UNKNOWN")
        if cf_cache in ("DYNAMIC", "BYPASS"):
            print(f"  ✅ [PASS] Edge Cache Bypass active (cf-cache-status: {cf_cache})")
            return True
        print(f"  ⚠️ [WARN] Unexpected cf-cache-status: {cf_cache}")
        return False
    except Exception as exc:
        print(f"  ❌ [FAIL] Could not verify API route {url}: {exc}")
        return False


if __name__ == "__main__":
    r1 = check_redirect_domain()
    r2 = check_primary_gateway()
    r3 = check_api_cache_bypass()
    sys.exit(0 if (r1 and r2 and r3) else 1)
PYEOF
