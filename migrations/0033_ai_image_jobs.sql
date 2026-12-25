-- Owner's explicit, separately metered private image generation receipts.
-- No prompt, provider response, image bytes or API credentials are stored.
CREATE TABLE ai_image_jobs(
 id TEXT PRIMARY KEY,
 day INTEGER NOT NULL UNIQUE,
 created INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('reserved','submitted','response','error'))
);
