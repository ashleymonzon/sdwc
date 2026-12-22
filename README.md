# San Diego Wellness Collective

Public site, event RSVPs, metabolic scan + raffle, and admin for SDWC.

- **Hosting:** Netlify (static site in `public/`, server code in `netlify/functions/`)
- **Database + admin login:** Supabase (`supabase/schema.sql`)
- **Email:** Resend, sending from events@sandiegowellnesscollective.com

## Netlify environment variables
| Name | What it is |
|---|---|
| `SUPABASE_URL` | Supabase > Project Settings > API > Project URL |
| `SUPABASE_ANON_KEY` | Supabase > Project Settings > API > anon public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase > Project Settings > API > service_role key (secret) |
| `RESEND_API_KEY` | Resend > API Keys |
| `ADMIN_EMAILS` | Comma list of emails allowed into /admin |
| `TEAM_EMAILS` | Comma list that gets the "New scan" email (Ashley, Lindsey, Jen, SDWC gmail) |
| `SITE_URL` | The live address, e.g. https://sandiegowellnesscollective.com |
| `EMAIL_FROM` | Optional. Defaults to `San Diego Wellness Collective <events@sandiegowellnesscollective.com>` |

## Pages
`/` home + events + RSVP · `/scan` metabolic scan · `/report?t=` report · `/rsvp?id=` cancel RSVP · `/admin/`

Reminder emails go out daily at 9 AM Pacific for events happening the next day.
