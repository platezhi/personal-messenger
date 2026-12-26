CREATE TABLE gm_recordings(
 group_id TEXT NOT NULL, actor TEXT NOT NULL, client_id TEXT NOT NULL,
 generation TEXT NOT NULL, mime TEXT NOT NULL CHECK(mime IN('audio/mp4','audio/webm','audio/ogg','video/mp4','video/webm')),
 size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 2097152), digest TEXT NOT NULL,
 seq INTEGER, created INTEGER NOT NULL,
 PRIMARY KEY(group_id,actor,client_id), UNIQUE(group_id,seq),
 FOREIGN KEY(group_id,actor) REFERENCES gm_members(group_id,member_id) ON DELETE CASCADE,
 FOREIGN KEY(group_id,seq) REFERENCES gm_events(group_id,seq) ON DELETE CASCADE
);
CREATE TABLE gm_recording_parts(
 group_id TEXT NOT NULL, actor TEXT NOT NULL, client_id TEXT NOT NULL,
 part INTEGER NOT NULL CHECK(part BETWEEN 0 AND 7), data BLOB NOT NULL CHECK(length(data) BETWEEN 1 AND 262144),
 PRIMARY KEY(group_id,actor,client_id,part),
 FOREIGN KEY(group_id,actor,client_id) REFERENCES gm_recordings(group_id,actor,client_id) ON DELETE CASCADE
);
