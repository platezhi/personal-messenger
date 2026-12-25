-- Additive owner-local personal channels. No contacts, federation, keys or AI history.
CREATE TABLE IF NOT EXISTS personal_channels(
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=32 AND id NOT GLOB '*[^0-9a-f]*'),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 60 AND length(CAST(title AS BLOB))<=240),
 topic TEXT NOT NULL CHECK(length(topic) BETWEEN 1 AND 500 AND length(CAST(topic AS BLOB))<=2000),
 provider TEXT NOT NULL CHECK(provider IN('gpt','grok','claude','gemini','deepseek')),
 created INTEGER NOT NULL CHECK(created>0)
);
CREATE TABLE IF NOT EXISTS personal_channel_posts(
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=32 AND id NOT GLOB '*[^0-9a-f]*'),
 channel TEXT NOT NULL REFERENCES personal_channels(id) ON DELETE CASCADE,
 text TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 4000 AND length(CAST(text AS BLOB))<=16000),
 created INTEGER NOT NULL CHECK(created>0)
);
CREATE INDEX IF NOT EXISTS personal_channel_posts_order ON personal_channel_posts(channel,created,id);
