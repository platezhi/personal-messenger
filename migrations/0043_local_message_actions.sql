-- Local only, never changes the peer's wire or history.
ALTER TABLE messages ADD COLUMN local_edited_at INTEGER;
CREATE TRIGGER IF NOT EXISTS keep_deleted_outgoing_message_absent BEFORE INSERT ON messages
WHEN NEW.direction='out' AND EXISTS(SELECT 1 FROM deleted_message_ids WHERE contact=NEW.contact AND id=NEW.id)
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS keep_deleted_outgoing_media_absent BEFORE INSERT ON media_items
WHEN NEW.direction='out' AND EXISTS(SELECT 1 FROM deleted_message_ids WHERE contact=NEW.contact AND id=NEW.id)
BEGIN SELECT RAISE(IGNORE); END;
