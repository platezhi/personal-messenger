-- Existing undelivered messages remain eligible; no changes to history or federation.
ALTER TABLE messages ADD COLUMN retry_after INTEGER NOT NULL DEFAULT 0;
ALTER TABLE messages ADD COLUMN retry_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contacts ADD COLUMN retry_text_last INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contacts ADD COLUMN retry_media_last INTEGER NOT NULL DEFAULT 0;
CREATE INDEX pending_retry_due ON messages(retry_after,contact,created,id) WHERE direction='out' AND delivered=0;
