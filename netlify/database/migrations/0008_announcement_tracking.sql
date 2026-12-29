CREATE TABLE IF NOT EXISTS announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject text NOT NULL,
  audience text,
  html text,
  sent_by text,
  recipient_count int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS announcement_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  announcement_id uuid NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  name text,
  email text NOT NULL,
  resend_id text,
  delivered_at timestamptz,
  opened_at timestamptz,
  open_count int NOT NULL DEFAULT 0,
  clicked_at timestamptz,
  click_count int NOT NULL DEFAULT 0,
  bounced_at timestamptz,
  bounce_reason text,
  complained_at timestamptz
);
CREATE INDEX IF NOT EXISTS announcement_recipients_resend_id ON announcement_recipients (resend_id);
CREATE INDEX IF NOT EXISTS announcement_recipients_ann ON announcement_recipients (announcement_id);
