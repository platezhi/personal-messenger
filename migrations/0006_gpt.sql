CREATE TABLE gpt_config (id INTEGER PRIMARY KEY CHECK(id=1),key_salt TEXT,key_iv TEXT,key_cipher TEXT,model TEXT NOT NULL,instructions TEXT NOT NULL,daily_limit INTEGER NOT NULL CHECK(daily_limit BETWEEN 1 AND 100));
CREATE TABLE gpt_requests (id TEXT PRIMARY KEY,created INTEGER NOT NULL);
CREATE INDEX gpt_requests_time ON gpt_requests(created);
