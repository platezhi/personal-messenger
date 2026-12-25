-- Local owner read state only. No federation, receipt, or old history changes.
CREATE TABLE gm_read_floor(
 scope TEXT NOT NULL CHECK(scope IN('host','local')), group_id TEXT NOT NULL,
 member_id TEXT NOT NULL, through INTEGER NOT NULL CHECK(through>=0),
 PRIMARY KEY(scope,group_id,member_id)
);
INSERT INTO gm_read_floor SELECT 'host',id,owner_member,seq FROM gm_groups;
INSERT INTO gm_read_floor SELECT 'local',group_id,member_id,cursor FROM gm_local;
CREATE TABLE gm_read_events(
 scope TEXT NOT NULL CHECK(scope IN('host','local')),group_id TEXT NOT NULL,
 member_id TEXT NOT NULL,seq INTEGER NOT NULL CHECK(seq>0),
 PRIMARY KEY(scope,group_id,member_id,seq)
);
CREATE INDEX IF NOT EXISTS gm_ai_turns_group_receipt ON gm_ai_turns(group_id,id);
CREATE TRIGGER gm_read_rejoin_cleanup AFTER UPDATE OF member_id ON gm_local WHEN OLD.member_id<>NEW.member_id BEGIN
 DELETE FROM gm_read_floor WHERE scope='local' AND group_id=OLD.group_id AND member_id=OLD.member_id;
 DELETE FROM gm_read_events WHERE scope='local' AND group_id=OLD.group_id AND member_id=OLD.member_id;
END;
CREATE TRIGGER gm_read_local_delete AFTER DELETE ON gm_local BEGIN
 DELETE FROM gm_read_floor WHERE scope='local' AND group_id=OLD.group_id;
 DELETE FROM gm_read_events WHERE scope='local' AND group_id=OLD.group_id;
END;
CREATE TRIGGER gm_read_host_delete AFTER DELETE ON gm_groups BEGIN
 DELETE FROM gm_read_floor WHERE scope='host' AND group_id=OLD.id;
 DELETE FROM gm_read_events WHERE scope='host' AND group_id=OLD.id;
END;
-- Empty at migration: all already answered turns are historical read. New
-- answered inserts/transitions (including those by old workers) enqueue once.
CREATE TABLE ai_dialog_unread(
 provider TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(provider,id),
 FOREIGN KEY(provider,id) REFERENCES ai_dialog_turns(provider,id) ON DELETE CASCADE
);
CREATE TRIGGER ai_dialog_unread_insert AFTER INSERT ON ai_dialog_turns
 WHEN NEW.status='answered' AND NEW.answer IS NOT NULL AND length(trim(NEW.answer))>0
 BEGIN INSERT OR IGNORE INTO ai_dialog_unread VALUES(NEW.provider,NEW.id); END;
CREATE TRIGGER ai_dialog_unread_answer AFTER UPDATE OF status,answer ON ai_dialog_turns
 WHEN NEW.status='answered' AND NEW.answer IS NOT NULL AND length(trim(NEW.answer))>0
 AND (OLD.status<>'answered' OR OLD.answer IS NOT NEW.answer)
 BEGIN INSERT OR IGNORE INTO ai_dialog_unread VALUES(NEW.provider,NEW.id); END;
CREATE TRIGGER ai_dialog_unread_invalid AFTER UPDATE OF status,answer ON ai_dialog_turns
 WHEN NEW.status<>'answered' OR NEW.answer IS NULL OR length(trim(NEW.answer))=0
 BEGIN DELETE FROM ai_dialog_unread WHERE provider=NEW.provider AND id=NEW.id; END;
CREATE TRIGGER ai_dialog_unread_delete AFTER DELETE ON ai_dialog_turns
 BEGIN DELETE FROM ai_dialog_unread WHERE provider=OLD.provider AND id=OLD.id; END;
