CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK(id=1), name TEXT NOT NULL, origin TEXT NOT NULL);
CREATE TABLE contacts (id TEXT PRIMARY KEY, secret TEXT NOT NULL, peer TEXT, name TEXT, created INTEGER NOT NULL);
CREATE TABLE messages (contact TEXT NOT NULL REFERENCES contacts(id), id TEXT NOT NULL, direction TEXT NOT NULL CHECK(direction IN ('in','out')), body TEXT NOT NULL, created INTEGER NOT NULL, delivered INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(contact,id));
CREATE INDEX messages_time ON messages(contact,created,id);
CREATE INDEX pending ON messages(delivered,direction);
