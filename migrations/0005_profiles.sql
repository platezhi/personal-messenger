ALTER TABLE settings ADD COLUMN avatar TEXT;
ALTER TABLE settings ADD COLUMN profile_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contacts ADD COLUMN avatar TEXT;
ALTER TABLE contacts ADD COLUMN profile_version INTEGER NOT NULL DEFAULT -1;
ALTER TABLE contacts ADD COLUMN profile_checked INTEGER NOT NULL DEFAULT 0;
CREATE INDEX contact_profile_sync ON contacts(profile_checked) WHERE peer IS NOT NULL;
