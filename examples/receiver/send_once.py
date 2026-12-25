#!/usr/bin/env python3
"""Minimal local source sender. Only explicit new/retry sends. No automatic retries."""
import argparse
import base64
import hashlib
import hmac
import http.client
import json
import os
import re
import ssl
import stat
import sys
import time
import secrets
from pathlib import Path
from urllib.parse import urlsplit

MAX_PENDING_AGE = 6 * 86400  # before receiver's 7-day dedup retention
ENDPOINT = re.compile(r"https://[a-z0-9.-]+/ingress/v1/[0-9a-f]{32}$")
HEX32 = re.compile(r"[0-9a-f]{32}$")
HEX64 = re.compile(r"[0-9a-f]{64}$")


def require(condition):
    if not condition:
        raise ValueError("invalid local receiver configuration or event")


def strict_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result)
        result[key] = value
    return result


def dumps(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def loads(raw):
    return json.loads(raw.decode("utf-8"), object_pairs_hook=strict_object)


def fields(value, required, optional=()):
    return (type(value) is dict and set(required) <= value.keys()
            and value.keys() <= set(required) | set(optional))


def valid_text(value, limit, empty=False):
    return (type(value) is str and len(value.encode("utf-16-le")) // 2 <= limit
            and (empty or bool(value.strip()))
            and not re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", value))


def event_bytes(event):
    require(fields(event, ("v", "kind", "text"), ("title",)))
    require(type(event["v"]) is int and event["v"] == 1 and event["kind"] in ("message", "notification"))
    require(valid_text(event["text"], 2000))
    require("title" not in event or valid_text(event["title"], 120, True))
    raw = dumps(event)
    require(0 < len(raw) <= 16384)
    return raw


def validated_endpoint(endpoint):
    require(type(endpoint) is str and ENDPOINT.fullmatch(endpoint))
    parts = urlsplit(endpoint)
    require(parts.hostname and parts.netloc == parts.hostname and not parts.query and not parts.fragment)
    require(all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label)
                for label in parts.hostname.split(".")))
    return parts


def signed_headers(endpoint, source_secret, event_id, raw, stamp):
    parts = validated_endpoint(endpoint)
    require(type(source_secret) is str and HEX64.fullmatch(source_secret))
    require(type(event_id) is str and HEX32.fullmatch(event_id))
    require(type(stamp) is str and re.fullmatch(r"[0-9]{10}", stamp))
    require(type(raw) is bytes and 0 < len(raw) <= 16384)
    event_bytes(loads(raw))  # validate; do NOT reserialize authenticated bytes
    digest = hashlib.sha256(raw).hexdigest()
    canonical = "\n".join(("svyaz-api-receiver-v1", "POST", "https://" + parts.netloc,
                          parts.path, stamp, event_id, digest)).encode("utf-8")
    return {"Content-Type": "application/json", "X-Svyaz-Time": stamp,
            "X-Svyaz-Event": event_id,
            "X-Svyaz-Signature": hmac.new(bytes.fromhex(source_secret), canonical, hashlib.sha256).hexdigest()}


def private_directory(path):
    # Configuration/outbox must be in a directory controlled by this source.
    st = path.parent.stat()
    require(stat.S_ISDIR(st.st_mode))
    if os.name == "posix":
        require(not st.st_mode & 0o077)


def private_read(path):
    private_directory(path)
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    with os.fdopen(fd, "rb") as file:
        st = os.fstat(file.fileno())
        require(stat.S_ISREG(st.st_mode))
        if os.name == "posix":
            require(not st.st_mode & 0o077)
        raw = file.read(32769)
        require(0 < len(raw) <= 32768)
        return loads(raw)


def exclusive_write(path, data):
    private_directory(path)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
    with os.fdopen(fd, "wb") as file:
        file.write(data)
        file.flush()
        os.fsync(file.fileno())


def send_https_once(endpoint, headers, raw):
    # No URL from the event, no redirect, proxy, or retry. TLS verifies hostname.
    parts = validated_endpoint(endpoint)
    connection = http.client.HTTPSConnection(parts.hostname, timeout=10, context=ssl.create_default_context())
    try:
        connection.request("POST", parts.path, body=raw, headers=headers)
        response = connection.getresponse()
        return response.status, response.read(2049)  # bounded receipt only
    finally:
        connection.close()


def send_pending(config_path, pending_path, action, transport=send_https_once, now=None):
    # Single-slot queue, not a production queue. Explicit retry reuses immutable ID/body.
    config = private_read(config_path)
    require(fields(config, ("endpoint", "source_secret", "event")))
    endpoint, secret = config["endpoint"], config["source_secret"]
    validated_endpoint(endpoint)
    require(type(secret) is str and HEX64.fullmatch(secret))
    private_directory(pending_path)
    require(config_path.resolve() != pending_path.resolve())
    lock = pending_path.with_name(pending_path.name + ".lock")
    try:
        exclusive_write(lock, b"pending\n")
    except FileExistsError:
        return "sender_busy", False
    try:
        current = int(time.time()) if now is None else now
        require(type(current) is int and re.fullmatch(r"[0-9]{10}", str(current)))
        if action == "new":
            raw = event_bytes(config["event"])
            pending = {"endpoint": endpoint, "id": secrets.token_hex(16), "created": current,
                       "body_b64": base64.b64encode(raw).decode("ascii")}
            try:
                exclusive_write(pending_path, dumps(pending))
            except FileExistsError:
                return "pending_exists_use_retry", False
        elif action == "retry":
            pending = private_read(pending_path)
            require(fields(pending, ("endpoint", "id", "created", "body_b64")))
            require(pending["endpoint"] == endpoint and type(pending["created"]) is int)
            require(0 <= current - pending["created"] < MAX_PENDING_AGE)
            require(type(pending["body_b64"]) is str and len(pending["body_b64"]) <= 21848)
            raw = base64.b64decode(pending["body_b64"], validate=True)
        else:
            raise ValueError("invalid action")
        headers = signed_headers(endpoint, secret, pending["id"], raw, str(current))
        try:
            status, answer = transport(endpoint, headers, raw)
        except Exception:
            return "delivery_unknown_pending_saved", False
        if type(status) is not int or not 100 <= status <= 599:
            return "receipt_unknown_pending_saved", False
        if status in (202, 200):
            try:
                expected = {"ok": True, "duplicate": status == 200}
                receipt = loads(answer)
                require(len(answer) <= 2048 and fields(receipt, ("ok", "duplicate"))
                        and receipt["ok"] is True and receipt["duplicate"] is expected["duplicate"])
            except Exception:
                return "receipt_unknown_pending_saved", False
            pending_path.unlink()
            return ("duplicate" if status == 200 else "accepted"), True
        # Status only, never body, URL, event ID or any key.
        return "http_" + str(status) + "_pending_saved", False
    finally:
        lock.unlink()


def main():
    parser = argparse.ArgumentParser(description="One signed event to your own Svyaz source")
    parser.add_argument("action", choices=("new", "retry"))
    parser.add_argument("--config", required=True, type=Path)
    parser.add_argument("--pending", required=True, type=Path)
    args = parser.parse_args()
    try:
        status, ok = send_pending(args.config, args.pending, args.action)
    except Exception:
        status, ok = "local_error_no_automatic_retry", False
    print(status)  # Safe fixed category only; HA may log stdout.
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
