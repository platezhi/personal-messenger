ALTER TABLE messages ADD COLUMN peer_read_at INTEGER;
ALTER TABLE messages ADD COLUMN receipt_pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contacts ADD COLUMN receipt_retry_after INTEGER NOT NULL DEFAULT 0;
CREATE INDEX messages_receipt_pending ON messages(contact,read_at) WHERE receipt_pending=1;
