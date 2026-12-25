-- Local host AI extension; no federation/schema change to existing group feed.
CREATE TABLE gm_ai_roster(
 group_id TEXT NOT NULL REFERENCES gm_groups(id) ON DELETE CASCADE,
 provider TEXT NOT NULL CHECK(provider IN('gpt','grok','claude','gemini','deepseek')),
 enabled INTEGER NOT NULL CHECK(enabled IN(0,1)), revision INTEGER NOT NULL CHECK(revision>0),
 PRIMARY KEY(group_id,provider)
);
CREATE TABLE gm_ai_turns(
 group_id TEXT NOT NULL REFERENCES gm_groups(id) ON DELETE CASCADE,
 provider TEXT NOT NULL CHECK(provider IN('gpt','grok','claude','gemini','deepseek')),
 id TEXT NOT NULL, receipt TEXT NOT NULL, model TEXT NOT NULL, revision INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN('pending','answered','error')),
 answer TEXT CHECK(answer IS NULL OR length(CAST(answer AS BLOB))<=1800), created INTEGER NOT NULL,
 dismissed INTEGER NOT NULL DEFAULT 0 CHECK(dismissed IN(0,1)),
 PRIMARY KEY(provider,id)
);
CREATE INDEX gm_ai_turns_recovery ON gm_ai_turns(group_id,dismissed,created DESC);
