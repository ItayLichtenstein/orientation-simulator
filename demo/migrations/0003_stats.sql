-- Visits and what happens in them, for the admin page. No names and no addresses: net is a code of the network that changes every day
CREATE TABLE visits (session TEXT PRIMARY KEY, visitor TEXT NOT NULL, back INTEGER NOT NULL, first TEXT NOT NULL DEFAULT (datetime('now')), last TEXT NOT NULL DEFAULT (datetime('now')), seconds INTEGER NOT NULL DEFAULT 0, source TEXT, country TEXT, browser TEXT, os TEXT, device TEXT, screen TEXT, gpu TEXT, net TEXT);
CREATE INDEX visits_first ON visits (first);
CREATE INDEX visits_visitor ON visits (visitor);
CREATE TABLE events (id INTEGER PRIMARY KEY, session TEXT NOT NULL, created TEXT NOT NULL DEFAULT (datetime('now')), kind TEXT NOT NULL, data TEXT);
CREATE INDEX events_kind ON events (kind, created);
CREATE INDEX events_session ON events (session);
-- One mail for each kind of problem a day
CREATE TABLE mails (sign TEXT PRIMARY KEY, sent TEXT NOT NULL DEFAULT (datetime('now')));
