-- Additive preferences and read markers scoped only to the existing receiver.
ALTER TABLE receiver_sources ADD COLUMN category TEXT NOT NULL DEFAULT 'service' CHECK(category IN ('device','service','subscription'));
ALTER TABLE receiver_sources ADD COLUMN delivery_mode TEXT NOT NULL DEFAULT 'quiet' CHECK(delivery_mode IN ('quiet','priority','digest','muted'));
ALTER TABLE receiver_sources ADD COLUMN priority_terms TEXT NOT NULL DEFAULT '[]';
ALTER TABLE receiver_events ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal','urgent'));
ALTER TABLE receiver_events ADD COLUMN read_at INTEGER;
-- Do not flood the owner with unread badges for already-existing history.
UPDATE receiver_events SET read_at=received_at WHERE visible=1;
CREATE INDEX IF NOT EXISTS receiver_events_unread ON receiver_events(source_id,visible,read_at,received_at);
