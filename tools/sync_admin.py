#!/usr/bin/env python3
"""Publish the Ad Studio config from Supabase Auth metadata to the public repo.

The admin panel stores its encrypted/ads state in the service account's Supabase
user metadata. This workflow reads that metadata with the service account
credentials kept in GitHub Actions secrets and writes only the public files:
  * launcher/ads.json   - read by Zen Launcher clients
  * launcher/admin.json - read by the Ad Studio login page
"""

from __future__ import annotations

import base64
import gzip
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

OWNER = "Legendscene"
REPO = "Zenlauncher-releases"
SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://tocoleotjsftrhqvtopo.supabase.co").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_gCS__jFjqv-t-Uupyb3BhA_Qeed05RT")
ADS_PATH = Path("launcher/ads.json")
ADMIN_PATH = Path("launcher/admin.json")
ACCENTS = {"emerald", "diamond", "gold", "redstone", "amethyst", "sky", "copper", "slime"}
PLACEMENTS = {"both", "sidebar", "servers"}
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
USERNAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{2,23}$")


def fail(message: str) -> None:
    print(f"Ad Studio sync: {message}", file=sys.stderr)
    raise SystemExit(1)


def request_json(method: str, url: str, headers: dict, body: dict | None = None):
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            return json.loads(response.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as error:
        try:
            detail = json.loads(error.read().decode("utf-8") or "{}")
            message = detail.get("msg") or detail.get("error_description") or detail.get("message") or ""
        except Exception:
            message = ""
        fail(f"Supabase {method} {url.split('?')[0]} returned {error.code}: {message or 'request failed'}")


def decode_metadata(meta) -> dict:
    if not meta:
        fail("the service account has no zen_admin metadata")
    blob = meta if isinstance(meta, str) else meta.get("data")
    if not isinstance(blob, str) or not blob:
        fail("the service account has no zen_admin data")
    try:
        if blob.startswith("gz:"):
            raw = gzip.decompress(base64.b64decode(blob[3:]))
        elif blob.startswith("raw:"):
            raw = base64.b64decode(blob[4:])
        else:
            fail("unknown metadata encoding")
    except Exception:
        fail("the service account zen_admin data could not be decoded")
    try:
        payload = json.loads(raw.decode("utf-8"))
    except Exception:
        fail("the service account zen_admin data is not valid JSON")
    return payload


def string_field(value, limit: int, name: str, allow_empty: bool = False) -> str:
    if not isinstance(value, str):
        fail(f"{name} must be a string")
    if len(value) > limit:
        fail(f"{name} is too long")
    if not allow_empty and not value.strip():
        fail(f"{name} is empty")
    return value


def http_url(value: str) -> bool:
    try:
        parsed = urllib.parse.urlsplit(value)
        return parsed.scheme in ("http", "https") and bool(parsed.netloc)
    except Exception:
        return False


def validate_auth(auth) -> dict:
    if not isinstance(auth, dict):
        fail("auth is missing")
    username = auth.get("username")
    if not isinstance(username, str) or not USERNAME_RE.fullmatch(username):
        fail("auth.username is invalid")
    out = {"username": username}
    if isinstance(auth.get("force_password_change"), bool):
        out["force_password_change"] = auth["force_password_change"]
    for name in ("password", "recovery"):
        wrapper = auth.get(name)
        if not isinstance(wrapper, dict):
            fail(f"auth.{name} is missing")
        if wrapper.get("kdf") != "PBKDF2-SHA256":
            fail(f"auth.{name}.kdf is invalid")
        iterations = wrapper.get("iterations")
        if isinstance(iterations, bool) or not isinstance(iterations, int) or not (100000 <= iterations <= 1000000):
            fail(f"auth.{name}.iterations is invalid")
        clean = {"kdf": "PBKDF2-SHA256", "iterations": iterations}
        for field in ("salt", "iv", "data"):
            value = wrapper.get(field)
            if not isinstance(value, str) or not value or len(value) > 4096:
                fail(f"auth.{name}.{field} is invalid")
            try:
                base64.b64decode(value, validate=True)
            except Exception:
                fail(f"auth.{name}.{field} is not base64")
            clean[field] = value
        out[name] = clean
    return out


def validate_payload(payload) -> tuple[dict, dict, dict]:
    if not isinstance(payload, dict) or payload.get("version") != 1:
        fail("payload version is invalid")
    ads_root = payload.get("ads")
    if not isinstance(ads_root, dict):
        fail("ads config is missing")
    if ads_root.get("version") != 1:
        fail("ads.version is invalid")
    rotation = ads_root.get("rotation_seconds")
    if isinstance(rotation, bool) or not isinstance(rotation, int) or not (4 <= rotation <= 120):
        fail("ads.rotation_seconds is invalid")
    raw_ads = ads_root.get("ads")
    if not isinstance(raw_ads, list) or len(raw_ads) > 16:
        fail("ads.ads must be a list of at most 16 cards")
    ads = []
    seen = set()
    for index, item in enumerate(raw_ads):
        if not isinstance(item, dict):
            fail(f"ads.ads[{index}] is invalid")
        card_id = string_field(item.get("id"), 64, f"ads.ads[{index}].id")
        if not ID_RE.fullmatch(card_id):
            fail(f"ads.ads[{index}].id is invalid")
        if card_id in seen:
            fail(f"duplicate card id: {card_id}")
        seen.add(card_id)
        placement = item.get("placement")
        if placement not in PLACEMENTS:
            fail(f"ads.ads[{index}].placement is invalid")
        accent = item.get("accent")
        if accent not in ACCENTS:
            fail(f"ads.ads[{index}].accent is invalid")
        enabled = item.get("enabled")
        if not isinstance(enabled, bool):
            fail(f"ads.ads[{index}].enabled is invalid")
        title = string_field(item.get("title"), 80, f"ads.ads[{index}].title")
        label = string_field(item.get("label"), 24, f"ads.ads[{index}].label", allow_empty=True)
        body = string_field(item.get("body"), 220, f"ads.ads[{index}].body", allow_empty=True)
        cta = string_field(item.get("cta"), 32, f"ads.ads[{index}].cta", allow_empty=True).strip() or "Learn more"
        url = string_field(item.get("url"), 500, f"ads.ads[{index}].url")
        if not http_url(url):
            fail(f"ads.ads[{index}].url must be http(s)")
        image = string_field(item.get("image"), 500, f"ads.ads[{index}].image", allow_empty=True)
        if image and not http_url(image):
            fail(f"ads.ads[{index}].image must be http(s) or empty")
        ads.append(
            {
                "id": card_id,
                "enabled": enabled,
                "placement": placement,
                "accent": accent,
                "label": label.strip(),
                "title": title.strip(),
                "body": body.strip(),
                "cta": cta,
                "url": url.strip(),
                "image": image.strip(),
            }
        )
    ads_config = {"version": 1, "rotation_seconds": rotation, "ads": ads}

    whitelist_raw = payload.get("whitelist")
    if not isinstance(whitelist_raw, list) or len(whitelist_raw) > 50:
        fail("whitelist must be a list of at most 50 emails")
    whitelist = []
    for entry in whitelist_raw:
        if not isinstance(entry, str):
            fail("whitelist contains a non-string entry")
        email = entry.strip().lower()
        if len(email) > 254 or not EMAIL_RE.fullmatch(email):
            fail("whitelist contains an invalid email")
        if email not in whitelist:
            whitelist.append(email)

    auth = validate_auth(payload.get("auth"))
    revision = payload.get("revision")
    updated_at = payload.get("updated_at")
    if not isinstance(revision, str) or not revision or len(revision) > 100:
        fail("revision is invalid")
    if not isinstance(updated_at, str) or not updated_at or len(updated_at) > 40:
        fail("updated_at is invalid")
    public = {
        "version": 1,
        "updated_at": updated_at,
        "revision": revision,
        "auth": auth,
        "whitelist": whitelist,
    }
    return ads_config, public, payload


def write_if_changed(path: Path, content: str) -> bool:
    old = path.read_text(encoding="utf-8") if path.exists() else None
    if old == content:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")
    return True


def main() -> int:
    email = os.environ.get("ZEN_ADMIN_EMAIL", "").strip()
    password = os.environ.get("ZEN_ADMIN_PASSWORD", "")
    if not email or not password:
        fail("ZEN_ADMIN_EMAIL / ZEN_ADMIN_PASSWORD repository secrets are not configured")

    headers = {
        "apikey": SUPABASE_KEY,
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "ZenLauncher-Ad-Studio-Sync",
    }
    session = request_json(
        "POST",
        f"{SUPABASE_URL}/auth/v1/token?grant_type=password",
        headers,
        {"email": email, "password": password},
    )
    access = session.get("access_token")
    if not access:
        fail("Supabase did not return a service-account session")
    user = request_json(
        "GET",
        f"{SUPABASE_URL}/auth/v1/user",
        {**headers, "Authorization": f"Bearer {access}"},
    )
    meta = (user.get("user_metadata") or {}).get("zen_admin")
    payload = decode_metadata(meta)
    ads_config, public, full_payload = validate_payload(payload)

    # Keep the launcher file compact and readable, matching the old Ad Studio output.
    ads_text = json.dumps(ads_config, indent=2, ensure_ascii=False) + "\n"
    admin_text = json.dumps(public, indent=2, ensure_ascii=False) + "\n"
    changed_ads = write_if_changed(ADS_PATH, ads_text)
    changed_admin = write_if_changed(ADMIN_PATH, admin_text)
    changed = changed_ads or changed_admin
    print(
        f"Ad Studio sync: {len(ads_config['ads'])} cards, {len(public['whitelist'])} whitelisted, "
        f"revision {full_payload['revision']}, changed={str(changed).lower()}"
    )
    output = os.environ.get("GITHUB_OUTPUT")
    if output:
        with open(output, "a", encoding="utf-8") as handle:
            handle.write(f"changed={'true' if changed else 'false'}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
