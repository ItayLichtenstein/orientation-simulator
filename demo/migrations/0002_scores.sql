CREATE TABLE scores (week TEXT NOT NULL, player TEXT NOT NULL, name TEXT NOT NULL, score INTEGER NOT NULL, hits INTEGER NOT NULL, seconds REAL NOT NULL, region TEXT NOT NULL, created TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (week, player));
CREATE INDEX scores_order ON scores (week, score DESC);
