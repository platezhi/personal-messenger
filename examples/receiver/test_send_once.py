"""Offline standard-library tests. Network transport is always a fixture."""
import json
import tempfile
import unittest
from pathlib import Path
from send_once import dumps, exclusive_write, private_read, send_pending, signed_headers

NOW = 1798100000
ENDPOINT = "https://source.synthetic.workers.dev/ingress/v1/" + "a" * 32
SECRET = "b" * 64
EVENT = {"v": 1, "kind": "notification", "title": "Test", "text": "Синтетика ⚡"}


class SenderTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        directory = Path(self.tmp.name)
        directory.chmod(0o700)
        self.config = directory / "source.json"
        self.pending = directory / "pending.json"
        exclusive_write(self.config, dumps({"endpoint": ENDPOINT, "source_secret": SECRET, "event": EVENT}))
        self.calls = []

    def tearDown(self):
        self.tmp.cleanup()

    def sender(self, action, response, now=NOW):
        def transport(endpoint, headers, raw):
            self.calls.append((endpoint, headers, raw))
            if isinstance(response, Exception):
                raise response
            return response
        return send_pending(self.config, self.pending, action, transport, now)

    def test_lost_receipt_and_explicit_retry(self):
        self.assertEqual(self.sender("new", TimeoutError()), ("delivery_unknown_pending_saved", False))
        self.assertTrue(self.pending.exists())
        old = self.calls[0]
        self.assertEqual(self.sender("new", (202, b"{}")), ("pending_exists_use_retry", False))
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.sender("retry", (200, b'{"ok":true,"duplicate":true}'), NOW + 1), ("duplicate", True))
        self.assertFalse(self.pending.exists())
        latest = self.calls[1]
        self.assertEqual(old[0], latest[0])
        self.assertEqual(old[2], latest[2])
        self.assertEqual(old[1]["X-Svyaz-Event"], latest[1]["X-Svyaz-Event"])
        self.assertNotEqual(old[1]["X-Svyaz-Signature"], latest[1]["X-Svyaz-Signature"])
        self.assertFalse(any(SECRET in str(x) for x in latest))

    def test_http_rejection_and_malformed_receipt_keep_pending(self):
        self.assertEqual(self.sender("new", (403, b"untrusted key")), ("http_403_pending_saved", False))
        self.assertEqual(self.sender("retry", (429, b"{}"), NOW + 1), ("http_429_pending_saved", False))
        self.assertEqual(self.sender("retry", (202, b'{"ok":true,"duplicate":true}'), NOW + 2), ("receipt_unknown_pending_saved", False))
        self.assertTrue(self.pending.exists())
        self.assertEqual(len(self.calls), 3)
        self.assertTrue(all(c[1]["X-Svyaz-Event"] == self.calls[0][1]["X-Svyaz-Event"] for c in self.calls))

    def test_pending_endpoint_binding_and_retention(self):
        self.sender("new", TimeoutError())
        with self.assertRaises(ValueError):
            self.sender("retry", (202, b"{}"), NOW + 6 * 86400)
        with self.assertRaises(ValueError):
            self.sender("retry", (202, b"{}"), NOW - 1)
        current = private_read(self.config)
        current["endpoint"] = current["endpoint"].replace("source.", "other.")
        self.config.unlink()
        exclusive_write(self.config, dumps(current))
        with self.assertRaises(ValueError):
            self.sender("retry", (202, b"{}"), NOW + 1)
        self.assertEqual(len(self.calls), 1)
        self.assertTrue(self.pending.exists())

    def test_signed_request_rejects_bad_shape_not_raw_echo(self):
        valid = dumps(EVENT)
        signed = signed_headers(ENDPOINT, SECRET, "c" * 32, valid, str(NOW))
        self.assertEqual(set(signed), {"Content-Type", "X-Svyaz-Time", "X-Svyaz-Event", "X-Svyaz-Signature"})
        for endpoint in [ENDPOINT + "?x=1", ENDPOINT + "/", ENDPOINT.replace("https:", "http:")]:
            with self.assertRaises(ValueError):
                signed_headers(endpoint, SECRET, "c" * 32, valid, str(NOW))
        for raw in [b'{"v":1,"kind":"notification","text":"one","text":"two"}',
                    dumps({**EVENT, "priority": "urgent"}), dumps({**EVENT, "text": "⚡" * 2001})]:
            with self.assertRaises(ValueError):
                signed_headers(ENDPOINT, SECRET, "c" * 32, raw, str(NOW))

    def test_busy_and_success(self):
        lock = self.pending.with_name(self.pending.name + ".lock")
        exclusive_write(lock, b"pending")
        self.assertEqual(self.sender("new", (202, b"{}")), ("sender_busy", False))
        self.assertEqual(self.calls, [])
        lock.unlink()
        self.assertEqual(self.sender("new", (202, b'{"ok":true,"duplicate":false}')), ("accepted", True))
        self.assertFalse(self.pending.exists())


if __name__ == "__main__":
    unittest.main()
