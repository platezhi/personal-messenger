-- Keep only short-lived identifiers after ACK; never retain SDP in markers.
-- Original call_events records/columns are unchanged for legacy workers.
CREATE TABLE call_event_markers (
 contact TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
 call_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('offer','answer','hangup')),
 mode TEXT NOT NULL CHECK(mode IN ('audio','video')),
 created INTEGER NOT NULL,
 PRIMARY KEY(contact,call_id,kind)
);
CREATE INDEX call_event_markers_time ON call_event_markers(created);
