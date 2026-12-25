-- Additive opt-in issuance receipts. Existing groups and membership keys are unchanged.
ALTER TABLE gm_groups ADD COLUMN create_request_id TEXT;
CREATE UNIQUE INDEX gm_create_request ON gm_groups(origin,create_request_id) WHERE create_request_id IS NOT NULL;
ALTER TABLE gm_members ADD COLUMN invite_request_id TEXT;
ALTER TABLE gm_members ADD COLUMN invite_nonce TEXT;
ALTER TABLE gm_members ADD COLUMN invite_title TEXT;
CREATE UNIQUE INDEX gm_invite_request ON gm_members(group_id,invite_request_id) WHERE invite_request_id IS NOT NULL;
-- A consumed/cancelled/expired link cannot be regenerated, but its issuance ID
-- remains reserved for the group's lifetime so delayed retries cannot reissue it.
CREATE TRIGGER gm_invite_receipt_consume AFTER UPDATE OF status ON gm_members
WHEN OLD.status='invited' AND NEW.status<>'invited'
BEGIN
 UPDATE gm_members SET invite_nonce=NULL,invite_title=NULL WHERE group_id=NEW.group_id AND member_id=NEW.member_id;
END;
