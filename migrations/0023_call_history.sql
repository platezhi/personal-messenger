-- Owner-only, bounded call-history metadata. No reconstruction from old signaling,
-- no SDP, network addresses, media, names, keys, or connection credentials.
CREATE TABLE call_history (
 contact TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
 call_id TEXT NOT NULL,
 direction TEXT NOT NULL CHECK(direction IN ('in','out')),
 mode TEXT NOT NULL CHECK(mode IN ('audio','video')),
 created INTEGER NOT NULL,
 signaled_at INTEGER,
 answered_at INTEGER,
 connected_at INTEGER,
 ended_at INTEGER,
 connected_ms INTEGER CHECK(connected_ms IS NULL OR connected_ms BETWEEN 0 AND 86400000),
 outcome TEXT CHECK(outcome IS NULL OR outcome IN ('missed','declined','failed','unanswered','cancelled')),
 PRIMARY KEY(contact,call_id)
);
CREATE INDEX call_history_created ON call_history(created DESC);
