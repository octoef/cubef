CREATE TABLE IF NOT EXISTS solves (
  id          TEXT    PRIMARY KEY,
  created_at  INTEGER NOT NULL,
  scramble    TEXT    NOT NULL,
  solution    TEXT    NOT NULL,
  time_ms     INTEGER NOT NULL,
  cube_model  TEXT,
  cross_ms    INTEGER,
  f2l_ms      INTEGER,
  oll_ms      INTEGER
);

CREATE INDEX IF NOT EXISTS idx_solves_created_at ON solves(created_at DESC);
