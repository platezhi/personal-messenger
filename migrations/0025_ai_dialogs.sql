-- Private owner-only AI turns. No contact/peer linkage or federation.
CREATE TABLE IF NOT EXISTS ai_dialog_turns (
  provider TEXT NOT NULL CHECK(provider IN ('gpt','grok','claude','gemini','deepseek')),
  id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  prompt_digest TEXT NOT NULL,
  answer TEXT,
  error TEXT,
  model TEXT NOT NULL,
  created INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','answered','error')),
  PRIMARY KEY(provider,id)
);
CREATE INDEX IF NOT EXISTS ai_dialog_turns_order ON ai_dialog_turns(provider,created,id);
