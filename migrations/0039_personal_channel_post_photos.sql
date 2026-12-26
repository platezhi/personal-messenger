-- Owner-local JPEG only. No peer, provider, or anonymous access.
CREATE TABLE IF NOT EXISTS personal_channel_post_photos(
 post TEXT PRIMARY KEY NOT NULL REFERENCES personal_channel_posts(id) ON DELETE CASCADE,
 size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 524288),
 digest TEXT NOT NULL CHECK(length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]*'),
 data BLOB NOT NULL CHECK(length(data)=size)
);
CREATE TRIGGER IF NOT EXISTS personal_channel_photo_quota BEFORE INSERT ON personal_channel_post_photos
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM personal_channel_posts WHERE id=NEW.post)
 OR (SELECT coalesce(sum(size),0) FROM personal_channel_post_photos)+NEW.size>52428800
 OR (SELECT coalesce(sum(a.size),0) FROM personal_channel_post_photos a JOIN personal_channel_posts p ON p.id=a.post WHERE p.channel=(SELECT channel FROM personal_channel_posts WHERE id=NEW.post))+NEW.size>20971520
 THEN RAISE(ABORT,'channel_photo_quota') END;
END;
