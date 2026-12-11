-- Each service's status now: one row per service, rewritten every minute.
CREATE TABLE current (
  service TEXT PRIMARY KEY,
  status TEXT NOT NULL,        -- up | degraded | down | unknown
  since INTEGER NOT NULL,      -- ms since the epoch: when this status began
  fails INTEGER NOT NULL,      -- failed checks in a row
  latency_ms INTEGER,
  checked_at INTEGER NOT NULL  -- ms since the epoch
);

-- One row per service per UTC day. Uptime is up / (checks - unknown): a check
-- that could not decide counts neither way.
CREATE TABLE daily (
  service TEXT NOT NULL,
  day TEXT NOT NULL,           -- YYYY-MM-DD, UTC
  checks INTEGER NOT NULL,
  up INTEGER NOT NULL,
  unknown INTEGER NOT NULL,
  PRIMARY KEY (service, day)
);

-- OAuth tokens, cDot ID's alarm state and the providers' notices (src/state.ts).
CREATE TABLE state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
