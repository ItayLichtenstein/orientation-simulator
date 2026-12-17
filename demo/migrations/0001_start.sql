CREATE TABLE reports (id INTEGER PRIMARY KEY, created TEXT NOT NULL DEFAULT (datetime('now')), kind TEXT NOT NULL, text TEXT NOT NULL, email TEXT, area TEXT, browser TEXT, screen TEXT);
CREATE TABLE links (code TEXT PRIMARY KEY, created TEXT NOT NULL DEFAULT (datetime('now')), offer TEXT NOT NULL, answer TEXT);
