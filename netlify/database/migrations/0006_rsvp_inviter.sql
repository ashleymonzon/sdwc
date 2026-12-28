ALTER TABLE rsvps ADD COLUMN IF NOT EXISTS invited_by text;      -- Lindsey | Jen | Ashley | Other | Friend
ALTER TABLE rsvps ADD COLUMN IF NOT EXISTS invited_other text;   -- name typed for "Other", or the friend's name
ALTER TABLE rsvps ADD COLUMN IF NOT EXISTS referred_by uuid REFERENCES rsvps(id) ON DELETE SET NULL;
