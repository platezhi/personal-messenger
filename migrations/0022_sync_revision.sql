-- One durable metadata row; no message bodies, profiles, or keys in the revision.
CREATE TABLE sync_revision (id INTEGER PRIMARY KEY CHECK(id=1), generation TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>=0), nonce TEXT NOT NULL);
INSERT INTO sync_revision VALUES(1,lower(hex(randomblob(16))),0,lower(hex(randomblob(16))));
-- Every visible mutation advances the revision inside the same transaction. Retry scheduling, profile check timestamps and staging parts are intentionally excluded.
CREATE TRIGGER sync_settings_insert AFTER INSERT ON settings
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_settings_update AFTER UPDATE ON settings WHEN OLD.name IS NOT NEW.name OR OLD.origin IS NOT NEW.origin OR OLD.avatar IS NOT NEW.avatar OR OLD.profile_version IS NOT NEW.profile_version OR OLD.profile_details IS NOT NEW.profile_details
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_settings_delete AFTER DELETE ON settings
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_contacts_insert AFTER INSERT ON contacts
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_contacts_update AFTER UPDATE ON contacts WHEN OLD.id IS NOT NEW.id OR OLD.secret IS NOT NEW.secret OR OLD.peer IS NOT NEW.peer OR OLD.name IS NOT NEW.name OR OLD.created IS NOT NEW.created OR OLD.avatar IS NOT NEW.avatar OR OLD.profile_version IS NOT NEW.profile_version OR OLD.profile_details IS NOT NEW.profile_details OR OLD.history_revision IS NOT NEW.history_revision OR OLD.archived IS NOT NEW.archived OR OLD.repair_for IS NOT NEW.repair_for OR OLD.repair_peer IS NOT NEW.repair_peer
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_contacts_delete AFTER DELETE ON contacts
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_messages_insert AFTER INSERT ON messages
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_messages_update AFTER UPDATE ON messages WHEN OLD.contact IS NOT NEW.contact OR OLD.id IS NOT NEW.id OR OLD.direction IS NOT NEW.direction OR OLD.body IS NOT NEW.body OR OLD.created IS NOT NEW.created OR OLD.delivered IS NOT NEW.delivered OR OLD.read_at IS NOT NEW.read_at OR OLD.peer_read_at IS NOT NEW.peer_read_at
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_messages_delete AFTER DELETE ON messages
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_media_items_insert AFTER INSERT ON media_items
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_media_items_update AFTER UPDATE ON media_items WHEN OLD.contact IS NOT NEW.contact OR OLD.id IS NOT NEW.id OR OLD.direction IS NOT NEW.direction OR OLD.name IS NOT NEW.name OR OLD.mime IS NOT NEW.mime OR OLD.size IS NOT NEW.size OR OLD.digest IS NOT NEW.digest OR OLD.created IS NOT NEW.created OR OLD.complete IS NOT NEW.complete
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_media_items_delete AFTER DELETE ON media_items
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_e2ee_keys_insert AFTER INSERT ON e2ee_keys
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_e2ee_keys_update AFTER UPDATE ON e2ee_keys WHEN OLD.contact IS NOT NEW.contact OR OLD.local_public IS NOT NEW.local_public OR OLD.remote_public IS NOT NEW.remote_public OR OLD.secure IS NOT NEW.secure OR OLD.confirmed_local IS NOT NEW.confirmed_local OR OLD.confirmed_remote IS NOT NEW.confirmed_remote OR OLD.legacy_allowed IS NOT NEW.legacy_allowed
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_e2ee_keys_delete AFTER DELETE ON e2ee_keys
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_deleted_message_ids_insert AFTER INSERT ON deleted_message_ids
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_deleted_message_ids_update AFTER UPDATE ON deleted_message_ids
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_deleted_message_ids_delete AFTER DELETE ON deleted_message_ids
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_invitation_attempts_insert AFTER INSERT ON invitation_attempts
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_invitation_attempts_update AFTER UPDATE ON invitation_attempts
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_invitation_attempts_delete AFTER DELETE ON invitation_attempts
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_call_events_insert AFTER INSERT ON call_events
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_call_events_update AFTER UPDATE ON call_events
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_call_events_delete AFTER DELETE ON call_events
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_call_usage_insert AFTER INSERT ON call_usage
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_call_usage_update AFTER UPDATE ON call_usage
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER sync_call_usage_delete AFTER DELETE ON call_usage
BEGIN UPDATE sync_revision SET revision=revision+1,nonce=lower(hex(randomblob(16))) WHERE id=1; END;
