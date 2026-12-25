-- Opt-in groups prototype: separate host feed and member replica; personal chat tables are untouched.
CREATE TABLE gm_groups(
 id TEXT PRIMARY KEY, origin TEXT NOT NULL, owner_member TEXT NOT NULL,
 title TEXT NOT NULL, avatar TEXT, seq INTEGER NOT NULL DEFAULT 0,
 event_bytes INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN(0,1)),
 clear_seq INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
);
CREATE TABLE gm_members(
 group_id TEXT NOT NULL REFERENCES gm_groups(id) ON DELETE CASCADE,
 member_id TEXT NOT NULL, origin TEXT NOT NULL, token_hash TEXT, invite_hash TEXT, contact_id TEXT,
 name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('admin','member')),
 status TEXT NOT NULL CHECK(status IN('invited','active','revoked','left','refused','expired')),
 expires INTEGER NOT NULL DEFAULT 0, joined_seq INTEGER NOT NULL DEFAULT 0,
 ack_seq INTEGER NOT NULL DEFAULT 0, offered_seq INTEGER NOT NULL DEFAULT 0,
 revoked_seq INTEGER NOT NULL DEFAULT 0, rpc_window INTEGER NOT NULL DEFAULT 0, rpc_count INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(group_id,member_id)
);
CREATE UNIQUE INDEX gm_member_origin_live ON gm_members(group_id,origin) WHERE status IN('invited','active');
CREATE TABLE gm_events(
 group_id TEXT NOT NULL REFERENCES gm_groups(id) ON DELETE CASCADE,
 seq INTEGER NOT NULL CHECK(seq>0), actor TEXT NOT NULL, client_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN('create','join','message','update','kick','leave','transfer','archive')),
 body TEXT NOT NULL CHECK(length(CAST(body AS BLOB))<=16000), target TEXT, created INTEGER NOT NULL,
 PRIMARY KEY(group_id,seq), UNIQUE(group_id,actor,client_id),
 FOREIGN KEY(group_id,actor) REFERENCES gm_members(group_id,member_id)
);
CREATE TABLE gm_outbox(
 group_id TEXT NOT NULL, member_id TEXT NOT NULL, seq INTEGER NOT NULL,
 PRIMARY KEY(group_id,member_id,seq),
 FOREIGN KEY(group_id,member_id) REFERENCES gm_members(group_id,member_id) ON DELETE CASCADE,
 FOREIGN KEY(group_id,seq) REFERENCES gm_events(group_id,seq) ON DELETE CASCADE
);
-- The event write is the linearization point: auth/role/capacity and seq must still be true
-- when SQLite executes INSERT. The AFTER trigger updates roster, metadata and outbox in the same statement.
CREATE TRIGGER gm_event_guard BEFORE INSERT ON gm_events
WHEN NOT EXISTS(
 SELECT 1 FROM gm_groups g JOIN gm_members a ON a.group_id=g.id AND a.member_id=NEW.actor
 WHERE g.id=NEW.group_id AND NEW.seq=g.seq+1
 AND (
  (NEW.kind='create' AND g.seq=0 AND a.member_id=g.owner_member AND a.status='active' AND a.role='admin')
  OR (NEW.kind='join' AND g.archived=0 AND a.status='invited' AND a.expires>NEW.created
      AND a.token_hash IS NULL AND length(json_extract(NEW.body,'$.activeHash'))=64
      AND g.seq<2000 AND g.event_bytes+length(CAST(NEW.body AS BLOB))<=4194304
      AND (SELECT count(*) FROM gm_members m WHERE m.group_id=g.id AND m.status='active')<25)
  OR (a.status='active' AND (
   (NEW.kind='message' AND g.archived=0 AND g.seq<2000 AND g.event_bytes+length(CAST(NEW.body AS BLOB))<=4194304)
   OR (NEW.kind='update' AND g.archived=0 AND a.role='admin' AND g.seq<2000 AND g.event_bytes+length(CAST(NEW.body AS BLOB))<=4194304)
   OR (NEW.kind='transfer' AND g.archived=0 AND a.role='admin' AND g.seq<2000 AND g.event_bytes+length(CAST(NEW.body AS BLOB))<=4194304
       AND NEW.target<>NEW.actor AND EXISTS(SELECT 1 FROM gm_members t WHERE t.group_id=g.id AND t.member_id=NEW.target AND t.status='active'))
   OR (NEW.kind='kick' AND a.role='admin' AND NEW.target<>NEW.actor AND NEW.target<>g.owner_member
       AND EXISTS(SELECT 1 FROM gm_members t WHERE t.group_id=g.id AND t.member_id=NEW.target AND t.status='active'))
   OR (NEW.kind='leave' AND a.member_id<>g.owner_member AND a.role<>'admin')
   OR (NEW.kind='archive' AND a.member_id=g.owner_member AND g.archived=0)
  ))
 )
)
BEGIN SELECT RAISE(IGNORE); END;

CREATE TRIGGER gm_event_apply AFTER INSERT ON gm_events BEGIN
 UPDATE gm_groups SET seq=NEW.seq,event_bytes=event_bytes+length(CAST(NEW.body AS BLOB)),
  title=CASE WHEN NEW.kind='update' THEN json_extract(NEW.body,'$.title') ELSE title END,
  avatar=CASE WHEN NEW.kind='update' THEN json_extract(NEW.body,'$.avatar') ELSE avatar END,
  archived=CASE WHEN NEW.kind='archive' THEN 1 ELSE archived END
 WHERE id=NEW.group_id;
 UPDATE gm_members SET status='active',name=json_extract(NEW.body,'$.name'),token_hash=json_extract(NEW.body,'$.activeHash'),joined_seq=NEW.seq,ack_seq=NEW.seq-1,offered_seq=NEW.seq-1
 WHERE group_id=NEW.group_id AND member_id=NEW.actor AND NEW.kind='join';
 UPDATE gm_members SET status='revoked',revoked_seq=NEW.seq
 WHERE group_id=NEW.group_id AND member_id=NEW.target AND NEW.kind='kick';
 UPDATE gm_members SET status='left',revoked_seq=NEW.seq
 WHERE group_id=NEW.group_id AND member_id=NEW.actor AND NEW.kind='leave';
 UPDATE gm_members SET role=CASE WHEN member_id=NEW.target THEN 'admin' ELSE 'member' END
 WHERE group_id=NEW.group_id AND status='active' AND NEW.kind='transfer';
 UPDATE gm_members SET status='expired' WHERE group_id=NEW.group_id AND status='invited' AND NEW.kind='archive';
 DELETE FROM gm_outbox WHERE group_id=NEW.group_id AND member_id IN(SELECT member_id FROM gm_members WHERE group_id=NEW.group_id AND status IN('revoked','left'));
 INSERT INTO gm_outbox(group_id,member_id,seq)
 SELECT m.group_id,m.member_id,NEW.seq FROM gm_members m JOIN gm_groups g ON g.id=m.group_id
 WHERE m.group_id=NEW.group_id AND m.status='active' AND m.member_id<>g.owner_member;
END;

CREATE TABLE gm_local(
 group_id TEXT PRIMARY KEY, host_origin TEXT NOT NULL, local_origin TEXT NOT NULL, member_id TEXT NOT NULL,
 secret TEXT, invite_secret TEXT, invite_hash TEXT NOT NULL, contact_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('joining','active','leaving','revoked','left','refused','expired','unsupported','rejected')),
 name TEXT NOT NULL, title TEXT NOT NULL, avatar TEXT, role TEXT NOT NULL DEFAULT 'member',
 members TEXT NOT NULL DEFAULT '[]', archived INTEGER NOT NULL DEFAULT 0,
 expires INTEGER NOT NULL, joined_seq INTEGER NOT NULL DEFAULT 0, cursor INTEGER NOT NULL DEFAULT 0,
 clear_seq INTEGER NOT NULL DEFAULT 0, next_retry INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, join_attempts INTEGER NOT NULL DEFAULT 0,
 last_attempt INTEGER NOT NULL DEFAULT 0, last_kind TEXT NOT NULL DEFAULT '', lease_until INTEGER NOT NULL DEFAULT 0,
 last_error TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL
);
CREATE INDEX gm_local_due ON gm_local(status,next_retry,last_attempt);
-- A rejoin never destroys old local history before the host has acknowledged
-- the new random member key. Persist that key for recovery after a lost response.
CREATE TABLE gm_rejoin_pending(
 group_id TEXT PRIMARY KEY REFERENCES gm_local(group_id) ON DELETE CASCADE,
 old_member TEXT NOT NULL, old_status TEXT NOT NULL, new_member TEXT NOT NULL, contact_id TEXT NOT NULL,
 secret TEXT NOT NULL, invite_secret TEXT NOT NULL, invite_hash TEXT NOT NULL,
 name TEXT NOT NULL, title TEXT NOT NULL, expires INTEGER NOT NULL, created INTEGER NOT NULL,
 join_attempts INTEGER NOT NULL DEFAULT 0, lease_until INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE gm_local_events(
 group_id TEXT NOT NULL REFERENCES gm_local(group_id) ON DELETE CASCADE,
 seq INTEGER NOT NULL, actor TEXT NOT NULL, client_id TEXT NOT NULL, kind TEXT NOT NULL,
 body TEXT NOT NULL CHECK(length(CAST(body AS BLOB))<=16000),target TEXT,created INTEGER NOT NULL,
 PRIMARY KEY(group_id,seq),UNIQUE(group_id,actor,client_id)
);
CREATE TABLE gm_pending(
 group_id TEXT NOT NULL REFERENCES gm_local(group_id) ON DELETE CASCADE,
 client_id TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL CHECK(length(CAST(body AS BLOB))<=16000), target TEXT,
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN('queued','failed')),
 created INTEGER NOT NULL,error TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(group_id,client_id)
);
