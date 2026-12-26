-- Private owner's label and optional known schedule. No federation exposure.
CREATE TABLE IF NOT EXISTS contact_agent_checks (
 contact TEXT PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,
 peer TEXT NOT NULL,
 marked INTEGER NOT NULL CHECK(marked IN (0,1)),
 anchor INTEGER,
 period INTEGER NOT NULL CHECK(period BETWEEN 0 AND 10080),
 revision TEXT NOT NULL,
 CHECK((anchor IS NULL AND period=0) OR (marked=1 AND anchor>=946684800000 AND anchor<4102444800000))
);
CREATE TRIGGER IF NOT EXISTS sync_agent_check_insert AFTER INSERT ON contact_agent_checks BEGIN
 UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS sync_agent_check_update AFTER UPDATE ON contact_agent_checks BEGIN
 UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS sync_agent_check_delete AFTER DELETE ON contact_agent_checks BEGIN
 UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1;
END;
