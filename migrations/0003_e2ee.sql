CREATE TABLE e2ee_keys (contact TEXT PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,local_public TEXT,remote_public TEXT,secure INTEGER NOT NULL DEFAULT 0 CHECK(secure IN(0,1)));
