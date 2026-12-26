-- Owner-local presentation marks, separate from the immutable federated log.
CREATE TABLE gm_hidden_events(
 scope TEXT NOT NULL CHECK(scope IN('host','local')),
 group_id TEXT NOT NULL, member_id TEXT NOT NULL,
 seq INTEGER NOT NULL CHECK(seq>0 AND seq<=2026),
 PRIMARY KEY(scope,group_id,member_id,seq)
);
CREATE TRIGGER gm_hidden_rejoin_cleanup AFTER UPDATE OF member_id ON gm_local WHEN OLD.member_id<>NEW.member_id BEGIN
 DELETE FROM gm_hidden_events WHERE scope='local' AND group_id=OLD.group_id AND member_id=OLD.member_id;
END;
CREATE TRIGGER gm_hidden_local_delete AFTER DELETE ON gm_local BEGIN
 DELETE FROM gm_hidden_events WHERE scope='local' AND group_id=OLD.group_id;
END;
CREATE TRIGGER gm_hidden_host_delete AFTER DELETE ON gm_groups BEGIN
 DELETE FROM gm_hidden_events WHERE scope='host' AND group_id=OLD.id;
END;
CREATE TRIGGER gm_hidden_local_clear AFTER UPDATE OF clear_seq ON gm_local WHEN NEW.clear_seq>OLD.clear_seq BEGIN
 DELETE FROM gm_hidden_events WHERE scope='local' AND group_id=NEW.group_id AND member_id=NEW.member_id AND seq<=NEW.clear_seq;
END;
CREATE TRIGGER gm_hidden_host_clear AFTER UPDATE OF clear_seq ON gm_groups WHEN NEW.clear_seq>OLD.clear_seq BEGIN
 DELETE FROM gm_hidden_events WHERE scope='host' AND group_id=NEW.id AND member_id=NEW.owner_member AND seq<=NEW.clear_seq;
END;
