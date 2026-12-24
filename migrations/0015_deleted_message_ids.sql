-- Keep the minimum needed to distinguish a retransmission from new input.
-- No body, file metadata, hash or timestamp survives local history cleanup.
CREATE TABLE deleted_message_ids (
  contact TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  PRIMARY KEY(contact,id)
);

-- Record deletions in the same SQLite statement. Incomplete media staging expiry
-- must not suppress future delivery of an attachment that never completed.
CREATE TRIGGER deleted_incoming_message BEFORE DELETE ON messages
WHEN OLD.direction='in' AND EXISTS(SELECT 1 FROM contacts WHERE id=OLD.contact)
BEGIN
  INSERT OR IGNORE INTO deleted_message_ids(contact,id) VALUES(OLD.contact,OLD.id);
END;

CREATE TRIGGER deleted_incoming_media BEFORE DELETE ON media_items
WHEN OLD.direction='in' AND OLD.complete=1 AND EXISTS(SELECT 1 FROM contacts WHERE id=OLD.contact)
BEGIN
  INSERT OR IGNORE INTO deleted_message_ids(contact,id) VALUES(OLD.contact,OLD.id);
END;

-- Guard at INSERT to close the race after an initial request check, including
-- an older worker briefly remaining active after the migration.
CREATE TRIGGER keep_deleted_message_absent BEFORE INSERT ON messages
WHEN NEW.direction='in' AND EXISTS(
  SELECT 1 FROM deleted_message_ids WHERE contact=NEW.contact AND id=NEW.id
)
BEGIN
  SELECT RAISE(IGNORE);
END;

CREATE TRIGGER keep_deleted_media_absent BEFORE INSERT ON media_items
WHEN NEW.direction='in' AND EXISTS(
  SELECT 1 FROM deleted_message_ids WHERE contact=NEW.contact AND id=NEW.id
)
BEGIN
  SELECT RAISE(IGNORE);
END;
