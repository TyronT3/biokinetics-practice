# Biokinetics practice manager (proof of concept)

Online booking, calendar, clients and invoicing for a single-practitioner biokinetics practice.
It's a static React site hosted on GitHub Pages, with Supabase providing the database, login and email.

- **Clients** use the booking page (`/#/`). They pick a session type, see open and taken times for the week, and book. Bookings are confirmed straight away.
- **The practitioner** signs in at `/#/admin` to see the dashboard, calendar, clients and medical aid details, invoices (PDF, email, payments) and settings.

## Codes and tariffs

- **ICD-10:** the full South African ICD-10 Master Industry Table (NDoH, 2021; 41,008 codes) is loaded into
  `icd10_codes`. ICD-10 fields search by code or by words in the description, show the official description,
  and flag codes medical aids reject: headings that aren't billable, codes that can't be the primary
  diagnosis, and retired codes. Issuing an invoice with such codes asks for confirmation first.
  The source is [health.gov.za/icd-10-master-industry-table](https://health.gov.za/icd-10-master-industry-table).
- **Tariff codes** (Admin → Codes & tariffs) hold her procedure codes and her own rate. They can be entered
  one by one or uploaded as CSV (`code, description, price`).
- **Medical aid rates** are per scheme and year, entered or uploaded as CSV. With "Price invoices at medical aid
  rates" switched on, sessions are invoiced at the client's scheme rate when one is on file.

## How it fits together

| Piece | Where |
| --- | --- |
| Web app (Vite + React + Tailwind) | `src/`, deployed to GitHub Pages by `.github/workflows/deploy.yml` |
| Database, security rules, booking logic | `supabase/migrations/` |
| Email (booking confirmations, invoices) via Resend | `supabase/functions/send-email/` |

Only users listed in the `admins` table can read or change data. Anonymous visitors can only call
`get_public_info`, `get_availability` (times only, no names) and `book_appointment`. That function checks
the slot and books it in one transaction, so two people can't book the same time.

## Setup

1. **Database:** run `supabase/migrations/20261207000000_init.sql` in the Supabase SQL editor
   (or `npx supabase db push`).
2. **Admin user:** in Supabase, go to Authentication → Users → Add user. Then run:
   ```sql
   insert into public.admins (user_id) select id from auth.users where email = 'her@email.co.za';
   ```
   Turn off "Allow new users to sign up" under Authentication → Sign In / Providers.
3. **Email (optional):**
   ```sh
   npx supabase secrets set RESEND_API_KEY=re_... EMAIL_FROM="Practice Name <bookings@yourdomain>"
   npx supabase functions deploy send-email --no-verify-jwt
   ```
4. **Site:** in the GitHub repo, go to Settings → Secrets and variables → Actions → Variables and add
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Then go to Settings → Pages → Source and choose GitHub Actions.

## Local development

```sh
cp .env.example .env.local   # fill in the two values
npm install
npm run dev
```

## Later

- Direct medical aid claims (switching via a provider such as MediSwitch or Healthbridge), which would run as an Edge Function.
- Clients cancelling or rescheduling their own bookings.
- SMS or WhatsApp reminders.
