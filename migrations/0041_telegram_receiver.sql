-- Optional dedicated Telegram receiver metadata; never personal contact or message tables.
ALTER TABLE receiver_events ADD COLUMN telegram_sender_key TEXT CHECK(telegram_sender_key IS NULL OR length(telegram_sender_key)=64);
CREATE INDEX IF NOT EXISTS receiver_events_telegram_sender ON receiver_events(source_id,telegram_sender_key) WHERE visible=1 AND telegram_sender_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS receiver_telegram_avatars (
 source_id TEXT NOT NULL REFERENCES receiver_sources(id) ON DELETE CASCADE,
 sender_key TEXT NOT NULL CHECK(length(sender_key)=64),
 claimed_at INTEGER NOT NULL,
 next_fetch_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL DEFAULT 0,
 data_url TEXT CHECK(data_url IS NULL OR length(data_url)<=18000),
 PRIMARY KEY(source_id,sender_key)
);
-- Tombstones retain only existing receiver receipt metadata. Removing the last visible event also
-- removes its profile photo, even on SQLite runtimes with foreign_keys disabled.
CREATE TRIGGER IF NOT EXISTS receiver_telegram_clear AFTER UPDATE OF visible ON receiver_events
WHEN NEW.visible=0 AND OLD.telegram_sender_key IS NOT NULL BEGIN
 UPDATE receiver_events SET telegram_sender_key=NULL WHERE source_id=NEW.source_id AND event_id=NEW.event_id;
 DELETE FROM receiver_telegram_avatars WHERE source_id=OLD.source_id AND sender_key=OLD.telegram_sender_key
 AND NOT EXISTS (SELECT 1 FROM receiver_events WHERE source_id=OLD.source_id AND telegram_sender_key=OLD.telegram_sender_key AND visible=1);
END;
CREATE TRIGGER IF NOT EXISTS receiver_telegram_prune AFTER DELETE ON receiver_events
WHEN OLD.telegram_sender_key IS NOT NULL BEGIN
 DELETE FROM receiver_telegram_avatars WHERE source_id=OLD.source_id AND sender_key=OLD.telegram_sender_key
 AND NOT EXISTS (SELECT 1 FROM receiver_events WHERE source_id=OLD.source_id AND telegram_sender_key=OLD.telegram_sender_key AND visible=1);
END;
CREATE TRIGGER IF NOT EXISTS receiver_telegram_delete_source AFTER DELETE ON receiver_sources BEGIN
 DELETE FROM receiver_telegram_avatars WHERE source_id=OLD.id;
END;
