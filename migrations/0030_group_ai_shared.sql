-- Explicit owner-hosted shared AI policy; additive, all groups disabled until opt-in.
CREATE TABLE gm_ai_shared_policy(
 group_id TEXT PRIMARY KEY REFERENCES gm_groups(id) ON DELETE CASCADE,
 enabled INTEGER NOT NULL CHECK(enabled IN(0,1)),
 default_provider TEXT CHECK(default_provider IN('gpt','grok','claude','gemini','deepseek')),
 revision INTEGER NOT NULL CHECK(revision>0),
 audience_digest TEXT NOT NULL CHECK(length(audience_digest)=64),
 CHECK(enabled=0 OR default_provider IS NOT NULL)
);
-- No prompt, names, membership snapshots or secret material are copied here.
-- Durable proof exists only for newly committed question events from shared-ask.
CREATE TABLE gm_ai_shared_intents(
 group_id TEXT NOT NULL REFERENCES gm_groups(id) ON DELETE CASCADE,
 provider TEXT NOT NULL, id TEXT NOT NULL,
 policy_revision INTEGER NOT NULL CHECK(policy_revision>0),
 audience_digest TEXT NOT NULL CHECK(length(audience_digest)=64),
 roster_digest TEXT NOT NULL CHECK(length(roster_digest)=64),
 route TEXT NOT NULL CHECK(route IN('default','named')),
 question_id TEXT NOT NULL CHECK(length(question_id)=32),
 question_seq INTEGER NOT NULL CHECK(question_seq>0),
 PRIMARY KEY(provider,id),
 UNIQUE(group_id,question_id),
 FOREIGN KEY(provider,id) REFERENCES gm_ai_turns(provider,id) ON DELETE CASCADE
);
