ALTER TABLE settings ADD COLUMN profile_details TEXT NOT NULL DEFAULT '{}';
ALTER TABLE contacts ADD COLUMN profile_details TEXT NOT NULL DEFAULT '{}';
