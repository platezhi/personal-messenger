-- A historical contact keeps its original ID, federation secret, messages and
-- E2EE keys. Repair creates a distinct pair and archives the old row.
ALTER TABLE contacts ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN(0,1));
ALTER TABLE contacts ADD COLUMN repair_for TEXT;
ALTER TABLE contacts ADD COLUMN repair_peer TEXT;
CREATE INDEX contacts_active_peer ON contacts(peer,archived);
-- Temporary proof that the other owner explicitly approved accepting this exact fresh link.
ALTER TABLE invitation_attempts ADD COLUMN repair_proof TEXT;
ALTER TABLE invitation_attempts ADD COLUMN repair_old TEXT;
