-- Fewer rows written, so the free daily quota of the database (100,000 rows written) lasts for about four times as many
-- visits: the events of a visit go together, one row for every batch that src/track.js sends, and "events" becomes a
-- view that opens the batches, so the admin page reads them as before
CREATE TABLE batches (id INTEGER PRIMARY KEY, session TEXT NOT NULL, created TEXT NOT NULL DEFAULT (datetime('now')), items TEXT NOT NULL);
CREATE INDEX batches_created ON batches (created);
INSERT INTO batches (session, created, items)
  SELECT session, created, json_array(json_object('kind', kind, 'data', CASE WHEN json_valid(data) THEN json(data) END)) FROM events ORDER BY id;
DROP TABLE events;
ALTER TABLE visits ADD COLUMN n INTEGER NOT NULL DEFAULT 0;
ALTER TABLE visits ADD COLUMN problems INTEGER NOT NULL DEFAULT 0;
UPDATE visits SET n = (SELECT count(*) FROM batches b WHERE b.session = visits.session);
CREATE VIEW events AS
  SELECT b.id * 1000 + j.key AS id, b.session, b.created, json_extract(j.value, '$.kind') AS kind,
    CASE json_type(j.value, '$.data') WHEN 'text' THEN json_quote(json_extract(j.value, '$.data')) ELSE json_extract(j.value, '$.data') END AS data
  FROM batches b, json_each(b.items) j;
