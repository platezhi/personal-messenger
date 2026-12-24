-- secure is a permanent no-plaintext latch, not proof that the current pair
-- has been confirmed. Existing secure chats retain the latch and history;
-- owners must verify the current pair once more after upgrading.
ALTER TABLE e2ee_keys ADD COLUMN confirmed_local TEXT;
ALTER TABLE e2ee_keys ADD COLUMN confirmed_remote TEXT;
-- Explicit owner opt-in for encrypted-only legacy sending. Never marks
-- mutual readiness; revoked on any key change.
ALTER TABLE e2ee_keys ADD COLUMN legacy_allowed INTEGER NOT NULL DEFAULT 0 CHECK(legacy_allowed IN(0,1));
