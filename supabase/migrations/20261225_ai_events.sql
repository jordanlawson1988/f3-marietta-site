-- AI usage log and knowledge fingerprint (2026-12-25). Additive only.
--
-- ai_events: one row per AI request (home search, AMA widget, Beatdown
-- Builder, the nightly knowledge rebuild, captions, newsletters). It records
-- what was asked and how it ended, never who asked: no address, no account.
-- The public daily budget is the sum of cost_usd over the last 24 hours.
-- Rows older than 180 days are deleted by the nightly reconcile job.

CREATE TABLE IF NOT EXISTS ai_events (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  feature text NOT NULL,
  outcome text NOT NULL,
  model text,
  duration_ms integer,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cache_read_tokens integer NOT NULL DEFAULT 0,
  cache_write_tokens integer NOT NULL DEFAULT 0,
  cost_usd numeric(10,6) NOT NULL DEFAULT 0,
  question text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS ai_events_created_at_idx ON ai_events (created_at DESC);
CREATE INDEX IF NOT EXISTS ai_events_feature_created_at_idx ON ai_events (feature, created_at DESC);

COMMENT ON TABLE ai_events IS 'AI usage log: one row per AI request, with outcome, tokens and estimated cost. No personal identifiers.';

-- The knowledge rebuild compares a hash of what it would read, not a count:
-- a count misses edited backblasts and stops moving past 500 backblasts.
ALTER TABLE marietta_bd_knowledge ADD COLUMN IF NOT EXISTS source_fingerprint text;
