import base64
import hashlib
import hmac
import time
import unittest

from usercue import verify_webhook

SECRET = "whsec_" + base64.b64encode(b"test-secret-for-webhooks").decode("ascii")
BODY = (
    '{"id":"6f1c0b7e","event":"post.status_changed","createdAt":"2026-11-09T18:20:00.000Z",'
    '"data":{"id":12,"title":"Café ✓ dark mode","status":"planned"}}'
)
NOW = 1_765_000_000
TIMESTAMP = str(NOW)
# Made with signWebhook from apps/server/src/signatures.ts for SECRET, TIMESTAMP and BODY.
SERVER_SIGNATURE = "sha256=c29d64f7f5f9e3320adef90698df9bfde42e44dc19e6bd00b74473f716089cb6"


def sign(secret: str, timestamp: str, body: str) -> str:
    digest = hmac.new(secret.encode(), f"{timestamp}.{body}".encode(), hashlib.sha256)
    return f"sha256={digest.hexdigest()}"


def delivery(body: str = BODY, timestamp: str = TIMESTAMP, secret: str = SECRET) -> dict:
    return {
        "X-UserCue-Event": "post.status_changed",
        "X-UserCue-Timestamp": timestamp,
        "X-UserCue-Signature": sign(secret, timestamp, body),
    }


class VerifyWebhookTest(unittest.TestCase):
    def test_matches_the_server_signature(self) -> None:
        self.assertEqual(delivery()["X-UserCue-Signature"], SERVER_SIGNATURE)
        headers = {"X-UserCue-Timestamp": TIMESTAMP, "X-UserCue-Signature": SERVER_SIGNATURE}
        self.assertTrue(verify_webhook(SECRET, headers, BODY, now=NOW))

    def test_reads_headers_in_any_case(self) -> None:
        lower = {key.lower(): value for key, value in delivery().items()}
        self.assertTrue(verify_webhook(SECRET, lower, BODY, now=NOW))

    def test_accepts_the_raw_body_as_bytes(self) -> None:
        self.assertTrue(verify_webhook(SECRET, delivery(), BODY.encode(), now=NOW))
        self.assertTrue(verify_webhook(SECRET, delivery(), bytearray(BODY.encode()), now=NOW))

    def test_rejects_a_tampered_body(self) -> None:
        tampered = BODY.replace('"planned"', '"complete"')
        self.assertFalse(verify_webhook(SECRET, delivery(), tampered, now=NOW))
        self.assertFalse(verify_webhook(SECRET, delivery(), BODY + " ", now=NOW))

    def test_rejects_the_wrong_secret(self) -> None:
        self.assertFalse(verify_webhook("whsec_other", delivery(), BODY, now=NOW))
        self.assertFalse(verify_webhook("", delivery(), BODY, now=NOW))

    def test_rejects_a_changed_timestamp(self) -> None:
        moved = {**delivery(), "X-UserCue-Timestamp": str(NOW + 1)}
        self.assertFalse(verify_webhook(SECRET, moved, BODY, now=NOW))

    def test_allows_five_minutes_of_clock_difference(self) -> None:
        self.assertTrue(verify_webhook(SECRET, delivery(), BODY, now=NOW + 300))
        self.assertTrue(verify_webhook(SECRET, delivery(), BODY, now=NOW - 300))
        self.assertFalse(verify_webhook(SECRET, delivery(), BODY, now=NOW + 301))
        self.assertTrue(verify_webhook(SECRET, delivery(), BODY, now=NOW + 600, tolerance=600))

    def test_uses_the_current_time_by_default(self) -> None:
        current = str(int(time.time()))
        self.assertTrue(verify_webhook(SECRET, delivery(timestamp=current), BODY))
        self.assertFalse(verify_webhook(SECRET, delivery(), BODY))

    def test_rejects_missing_or_malformed_headers(self) -> None:
        signed = delivery()
        hex_digest = signed["X-UserCue-Signature"][len("sha256=") :]
        cases = [
            {},
            {"X-UserCue-Signature": signed["X-UserCue-Signature"]},
            {"X-UserCue-Timestamp": TIMESTAMP},
            {**signed, "X-UserCue-Signature": hex_digest},
            {**signed, "X-UserCue-Signature": f"sha1={hex_digest}"},
            {**signed, "X-UserCue-Signature": f"sha256={hex_digest[2:]}"},
            {**signed, "X-UserCue-Signature": f"sha256={hex_digest[:-1]}é"},
            {**signed, "X-UserCue-Timestamp": f"{TIMESTAMP}.5"},
            {**signed, "X-UserCue-Timestamp": "١٢٣"},
        ]
        for headers in cases:
            with self.subTest(headers=headers):
                self.assertFalse(verify_webhook(SECRET, headers, BODY, now=NOW))


if __name__ == "__main__":
    unittest.main()
