-- Additive owner-local channel cover/avatar, one bounded raster per channel.
-- No external source URLs, contact/federated media IDs or paid provider path.
CREATE TABLE IF NOT EXISTS personal_channel_avatars(
 channel TEXT PRIMARY KEY NOT NULL REFERENCES personal_channels(id) ON DELETE CASCADE,
 avatar TEXT NOT NULL CHECK(length(CAST(avatar AS BLOB)) BETWEEN 1 AND 11500),
 updated INTEGER NOT NULL CHECK(updated>0)
);
