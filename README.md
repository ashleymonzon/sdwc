# San Diego Wellness Collective

Public site, event RSVPs, metabolic scan + raffle, and admin for SDWC.

Everything runs on **Netlify**:
- Static pages in `public/`, server code in `netlify/functions/`
- **Netlify Database** stores events, RSVPs, subscribers, scans, admin login. Tables are created
  automatically on deploy from `netlify/database/migrations/`.
- **Netlify Blobs** stores event images.
- **Resend** sends email. Paste the Resend key in Admin > Settings (no Netlify settings needed).

## First run
Open `/admin/` and create the admin login (only possible while no admin exists).

## Pages
`/` home + events + RSVP · `/scan` metabolic scan · `/report?t=` report · `/rsvp?id=` cancel RSVP · `/admin/`

Reminder emails go out daily at 17:00 UTC for events happening the next day (Pacific).
