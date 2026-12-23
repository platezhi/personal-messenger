CREATE TABLE media_items (
 contact TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
 id TEXT NOT NULL,
 direction TEXT NOT NULL CHECK(direction IN ('in','out')),
 name TEXT NOT NULL,
 mime TEXT NOT NULL,
 size INTEGER NOT NULL CHECK(size>0 AND size<=4194304),
 digest TEXT NOT NULL,
 created INTEGER NOT NULL,
 complete INTEGER NOT NULL DEFAULT 0 CHECK(complete IN (0,1)),
 PRIMARY KEY(contact,id)
);
CREATE TABLE media_parts (
 contact TEXT NOT NULL,
 id TEXT NOT NULL,
 part INTEGER NOT NULL CHECK(part>=0 AND part<8),
 digest TEXT NOT NULL,
 data BLOB NOT NULL,
 PRIMARY KEY(contact,id,part),
 FOREIGN KEY(contact,id) REFERENCES media_items(contact,id) ON DELETE CASCADE
);
CREATE INDEX media_staging_age ON media_items(complete,created);
