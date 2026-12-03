-- Results that are expensive to recompute (the leaderboard summaries and the overnight study)
-- are stored here for a short time so a page view does not redo six months of arithmetic.
CREATE TABLE IF NOT EXISTS computed_cache (
  key TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
