-- How many results stand in each step of 50 points, for every table. The place in a table is a sum of these few rows, so a
-- game costs the same with ten players or ten thousand (before: all the rows of the table were counted after every game)
-- board: as scores.week; 'all' and 'all/pro': every challenge of the day that was ever played, at each level
CREATE TABLE tally (board TEXT NOT NULL, step INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (board, step)) WITHOUT ROWID;
INSERT INTO tally SELECT week, score / 50, count(*) FROM scores GROUP BY 1, 2;
INSERT INTO tally SELECT CASE WHEN week LIKE '%/pro' THEN 'all/pro' ELSE 'all' END, score / 50, count(*) FROM scores WHERE week LIKE 'day-%' GROUP BY 1, 2;
-- The database keeps the sums by itself. A table that is over loses its sums first, so clearing its rows writes nothing here
CREATE TRIGGER scores_in AFTER INSERT ON scores BEGIN
  INSERT INTO tally VALUES (new.week, new.score / 50, 1) ON CONFLICT (board, step) DO UPDATE SET n = n + 1;
  INSERT INTO tally SELECT CASE WHEN new.week LIKE '%/pro' THEN 'all/pro' ELSE 'all' END, new.score / 50, 1 WHERE new.week LIKE 'day-%' ON CONFLICT (board, step) DO UPDATE SET n = n + 1;
END;
CREATE TRIGGER scores_better AFTER UPDATE OF score ON scores WHEN new.score / 50 <> old.score / 50 BEGIN
  UPDATE tally SET n = n - 1 WHERE board = old.week AND step = old.score / 50;
  INSERT INTO tally VALUES (new.week, new.score / 50, 1) ON CONFLICT (board, step) DO UPDATE SET n = n + 1;
END;
CREATE TRIGGER scores_out AFTER DELETE ON scores BEGIN
  UPDATE tally SET n = n - 1 WHERE board = old.week AND step = old.score / 50;
END;
-- One row for every day of visits. Its numbers are filled when the visits of that day are cleared (functions/api/t.js)
CREATE TABLE days (day TEXT PRIMARY KEY, visits INTEGER, people INTEGER, newPeople INTEGER, seconds INTEGER) WITHOUT ROWID;
