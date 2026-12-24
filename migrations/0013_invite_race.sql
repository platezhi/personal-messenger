-- Short-lived outbound connection claims coordinate concurrent invitations.
-- Existing contacts (including their IDs and secrets) are never changed by this migration.
CREATE TABLE invitation_attempts (
  peer TEXT PRIMARY KEY,
  invite_id TEXT NOT NULL,
  claim TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX invitation_attempts_expiry ON invitation_attempts(expires);
