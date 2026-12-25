-- Separate inbox; never joins personal message, contact, E2EE or GPT tables.
CREATE TABLE IF NOT EXISTS receiver_sources (
  id TEXT PRIMARY KEY CHECK(length(id)=32),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  generation TEXT NOT NULL CHECK(length(generation)=64),
  revision INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  allowed_kind TEXT NOT NULL CHECK(allowed_kind IN ('both','message','notification')),
  blocked_terms TEXT NOT NULL DEFAULT '[]',
  created INTEGER NOT NULL,
  changed INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS receiver_events (
  source_id TEXT NOT NULL REFERENCES receiver_sources(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL CHECK(length(event_id)=32),
  digest TEXT NOT NULL CHECK(length(digest)=64),
  kind TEXT NOT NULL CHECK(kind IN ('message','notification')),
  title TEXT,
  body TEXT,
  outcome TEXT NOT NULL CHECK(outcome IN ('accepted','filtered')),
  visible INTEGER NOT NULL CHECK(visible IN (0,1)),
  received_at INTEGER NOT NULL,
  PRIMARY KEY(source_id,event_id),
  CHECK((visible=1 AND outcome='accepted' AND title IS NOT NULL AND body IS NOT NULL)
     OR (visible=0 AND title IS NULL AND body IS NULL))
);
CREATE INDEX IF NOT EXISTS receiver_events_source_time ON receiver_events(source_id, received_at);
CREATE INDEX IF NOT EXISTS receiver_events_time ON receiver_events(received_at);
CREATE INDEX IF NOT EXISTS receiver_events_feed ON receiver_events(visible,received_at DESC);
