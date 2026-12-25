-- Owner-private bounded encrypted Office JSON; never part of ordinary history.
CREATE TABLE IF NOT EXISTS ai_office_artifacts (
 provider TEXT NOT NULL CHECK(provider='gpt'),
 id TEXT NOT NULL,
 type TEXT NOT NULL CHECK(type IN ('docx','xlsx')),
 salt TEXT NOT NULL CHECK(length(salt)=22),
 iv TEXT NOT NULL CHECK(length(iv)=16),
 cipher TEXT NOT NULL CHECK(length(cipher)<=21867),
 PRIMARY KEY(provider,id),
 FOREIGN KEY(provider,id) REFERENCES ai_dialog_turns(provider,id) ON DELETE CASCADE
);
-- Explicit cascade also protects local older SQLite environments without PRAGMA foreign_keys.
CREATE TRIGGER IF NOT EXISTS ai_office_artifacts_delete_turn AFTER DELETE ON ai_dialog_turns
BEGIN
 DELETE FROM ai_office_artifacts WHERE provider=OLD.provider AND id=OLD.id;
END;
