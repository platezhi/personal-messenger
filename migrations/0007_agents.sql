CREATE TABLE agent_configs (provider TEXT PRIMARY KEY CHECK(provider IN ('grok','claude','gemini','deepseek')),key_salt TEXT,key_iv TEXT,key_cipher TEXT,model TEXT NOT NULL,instructions TEXT NOT NULL,daily_limit INTEGER NOT NULL CHECK(daily_limit BETWEEN 1 AND 100));
CREATE TABLE agent_requests (provider TEXT NOT NULL,id TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(provider,id));
CREATE INDEX agent_requests_time ON agent_requests(provider,created);
