CREATE TABLE call_events (
  contact TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  call_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('offer','answer','hangup')),
  mode TEXT NOT NULL CHECK(mode IN ('audio','video')),
  sdp TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  PRIMARY KEY(contact,call_id,kind)
);
CREATE INDEX call_events_time ON call_events(created);
CREATE TABLE call_usage (
  contact TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  call_id TEXT NOT NULL,
  month TEXT NOT NULL,
  bytes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(contact,call_id,month)
);
CREATE INDEX call_usage_month ON call_usage(month,contact);
