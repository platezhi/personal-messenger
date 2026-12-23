ALTER TABLE messages ADD COLUMN read_at INTEGER;
UPDATE messages SET read_at=created WHERE direction='in';
CREATE INDEX messages_unread ON messages(contact,created) WHERE direction='in' AND read_at IS NULL;
CREATE VIRTUAL TABLE message_search USING fts5(body,content='messages',content_rowid='rowid',tokenize='unicode61');
INSERT INTO message_search(message_search) VALUES('rebuild');
CREATE TRIGGER messages_search_insert AFTER INSERT ON messages BEGIN
 INSERT INTO message_search(rowid,body) VALUES(new.rowid,new.body);
END;
CREATE TRIGGER messages_search_delete AFTER DELETE ON messages BEGIN
 INSERT INTO message_search(message_search,rowid,body) VALUES('delete',old.rowid,old.body);
END;
CREATE TRIGGER messages_search_update AFTER UPDATE OF body ON messages BEGIN
 INSERT INTO message_search(message_search,rowid,body) VALUES('delete',old.rowid,old.body);
 INSERT INTO message_search(rowid,body) VALUES(new.rowid,new.body);
END;
CREATE TABLE push_keys (id INTEGER PRIMARY KEY CHECK(id=1),public_key TEXT NOT NULL,private_key TEXT NOT NULL);
CREATE TABLE push_subscriptions (endpoint TEXT PRIMARY KEY,p256dh TEXT NOT NULL,auth TEXT NOT NULL,created INTEGER NOT NULL);
