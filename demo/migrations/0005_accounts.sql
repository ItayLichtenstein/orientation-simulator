-- Accounts, only for whoever chooses to sign in with Google (functions/api/account/[action].js). No mail address and no picture.
-- WITHOUT ROWID: one row written for each result, because the key is the table itself
CREATE TABLE users (id TEXT PRIMARY KEY, sub TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', created TEXT NOT NULL DEFAULT (date('now')), seen TEXT NOT NULL DEFAULT (date('now'))) WITHOUT ROWID;
-- hash: SHA-256 of the random token in the cookie, so a copy of the database opens no account
CREATE TABLE sessions (hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE, created TEXT NOT NULL DEFAULT (datetime('now'))) WITHOUT ROWID;
CREATE INDEX sessions_user ON sessions (user);
-- at: when the player declared, in milliseconds. With the user it is the key, so a batch that is sent twice is kept once
-- game: when the game began, in milliseconds (a daily challenge: its day, +1 for the professional level), empty in training. distance: metres from the target, only for a miss
CREATE TABLE results (user TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE, at INTEGER NOT NULL, area TEXT, mode TEXT NOT NULL, level TEXT, hit INTEGER NOT NULL, seconds REAL NOT NULL, camera TEXT NOT NULL, craft TEXT NOT NULL, game INTEGER, distance INTEGER, PRIMARY KEY (user, at)) WITHOUT ROWID;
-- Sign-ins that were used, so the same Google token cannot open a second session. Not tied to a user, gone after a day
CREATE TABLE signins (nonce TEXT PRIMARY KEY, created TEXT NOT NULL DEFAULT (datetime('now'))) WITHOUT ROWID;
