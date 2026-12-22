-- Remember Base44 record IDs so the one-time import can safely be run twice
ALTER TABLE events ADD COLUMN IF NOT EXISTS legacy_id text UNIQUE;
ALTER TABLE rsvps ADD COLUMN IF NOT EXISTS legacy_id text UNIQUE;
ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS legacy_id text;
ALTER TABLE scans ADD COLUMN IF NOT EXISTS legacy_id text UNIQUE;
