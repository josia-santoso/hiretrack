# HireTrack – HR recruitment app (React + Express + PostgreSQL)

Users only enter **candidates** and **jobs** (and admins enter **manpower plan targets**).
Timestamps, stage history, MPP progress and the monthly dashboard are all automatic.

## Setup
1. Install PostgreSQL (the database user needs permission to `CREATE EXTENSION pg_trgm`) and create a database: `createdb hiretrack`
2. Backend:
   ```
   cd server
   cp .env.example .env     # edit DATABASE_URL and JWT_SECRET
   npm install
   npm run db:init          # creates or upgrades tables (safe to re-run)
   npm run dev              # http://localhost:4000
   ```
3. Frontend (new terminal):
   ```
   cd client
   npm install
   npm run dev              # http://localhost:5173 (proxies /api to :4000; set API_URL to change)
   ```
4. The first account you register becomes **Admin**. Admins create other users, divisions and MPP targets.

## Deploy to Vercel (free, no card) with a Neon database
The website is served from Vercel's network and the server runs as a function (`api/index.js`, which loads
`server/src/app.js`). `vercel.json` holds the build, the Singapore region, routing and security headers.
Each deploy also creates or upgrades the database tables (`init.js`). Vercel's free Hobby plan is for
personal, non-commercial use, so treat it as a test; for daily company use Vercel expects the Pro plan.
Uploads are limited to 4.5 MB there (split bigger candidate imports).

1. **Database (Neon):** a project in *Singapore*; copy the **direct** connection string (Connection pooling
   *off*) and change `sslmode=require` to `sslmode=verify-full`.
2. **Secrets:** make two long random values in a terminal (run it twice, one for each):
   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```
3. **Vercel:** sign in with GitHub, *Add New → Project*, import this repository (leave the build settings
   as they are; `vercel.json` sets them). Under *Environment Variables* add:
   `DATABASE_URL` (step 1), `JWT_SECRET` and `SETUP_TOKEN` (step 2), `APP_TIMEZONE=Asia/Jakarta`,
   `TRUST_PROXY=1`. Deploy.
4. **First admin:** open the `….vercel.app` address and create the admin account; the **setup code** is
   your `SETUP_TOKEN`. To load demo data instead, see step 2 of the Render guide below.

## Deploy to Render (free) with a Neon database
One Render web service runs the API and serves the built website; `render.yaml` holds its settings.
Free Render services sleep after 15 minutes without visitors, and the next visit takes about a minute.

1. **Database (Neon, free):** create a project in the *Singapore* region. Copy the **direct** connection
   string (not "pooled": the app sets its time zone when it connects, which the pooler rejects).
   It must end with `?sslmode=require`.
2. **Optional demo data** instead of real candidates, from your computer:
   ```powershell
   cd server
   $env:SEED_DATABASE_URL='<Neon direct connection string>'; $env:DEMO_PASSWORD='<your own, 10+ characters>'
   npm run seed:demo
   ```
   This creates a `hiretrack_demo` database on Neon; use `.../hiretrack_demo?sslmode=require` in step 3.
   Every demo account (see the top of `server/scripts/seed-demo.js`) gets your `DEMO_PASSWORD`.
3. **Render:** New → Blueprint → pick this repository. Render reads `render.yaml`, generates `JWT_SECRET`
   and `SETUP_TOKEN`, and asks for `DATABASE_URL`: paste the Neon string. Deploy.
4. **First admin** (skip if you loaded demo data): open the site, fill in "Create the admin account", and
   enter the **setup code**: the `SETUP_TOKEN` value under the service's *Environment* in Render.

Secrets live only in Render's settings: `.env` files are never committed, and only `client/dist` is served.
In production (`NODE_ENV=production`) the server refuses to start with a weak `JWT_SECRET` or a database
connection without `sslmode=require`, and sends strict browser security headers (CSP, HSTS, no framing).

## Roles
| Role | Can do |
|---|---|
| Admin | Everything: users, divisions, MPP targets, delete candidates, remove pipeline entries |
| TA – Business | Add/edit/import candidates; assign candidates to **any** open job and move them through the stages; create/edit **Business** jobs |
| TA – Operational | Add/edit/import candidates; assign candidates to **any** open job and move them through the stages; create/edit **Operational** jobs |
| Supervisor | Read-only access to everything, including the dashboard and exports |

Everyone searches the same candidate database, so a candidate added by one team is visible to the other.
Every API call requires sign-in; the server re-checks the user's role on every request.

## How things work
- **NIK** is the unique key. It's validated (16 digits, province code, real date of birth) and
  decoded into date of birth, gender (day + 40 = female) and province; age is calculated on the fly.
  Typing an existing NIK in "Add candidate" opens that candidate for editing instead.
- **CV auto-fill**: paste CV text on the Add candidate form. Parsing runs in the browser
  (`shared/hr.mjs`), so CV text is never sent anywhere. Always check what it filled in.
- **Pipeline**: Applied → Screening → Interview → Offer → Hired / Rejected. Every stage change
  is written to `stage_history` with who and when. A candidate can be in several pipelines.
  Jobs with pipeline history can't be deleted (close them instead) so reports stay accurate.
- **Manpower plan**: targets per division, period (month, semester — S1 Jan–Jun / S2 Jul–Dec — or year) and position. A hire counts
  toward a target when the job is in that division, its title matches the position
  (case-insensitive), and the candidate reached Hired during the period. The job form suggests
  planned positions as titles.
- **Import** (CSV or .xlsx): matched by NIK; existing candidates are updated (empty cells never
  erase data), new ones added, bad rows reported. Format the NIK column as *Text* in Excel.
- **Export**: CSV of the current search/filters, Excel-safe (NIK and phone kept as text).
- **Dashboard** (per month, division, recruiter): new candidates, stage moves, hires and rejections
  per recruiter; MPP target vs hired, open positions and fill rate per division; funnel with
  stage-to-stage conversion; average days from Applied to Hired; sources report (month, year or lifetime).
- **Schedule** (calendar, everyone): planned dates for Screening/Interview/Offer, every stage change
  (who, what, when) and job closing dates. TAs/Admin plan dates with "Plan date" on a candidate's page
  or a job's board; moving someone to Screening, Interview or Offer offers the form automatically.
- Month boundaries and planned times use `APP_TIMEZONE` (default `Asia/Jakarta`).
- Search uses trigram indexes; tested at 120,000 candidates (searches under 300 ms).

## Code map
- `shared/hr.mjs` – NIK parsing, education levels, roles, CV parser (used by server and client)
- `server/src/schema.sql`, `init.js` – schema and migrations
- `server/src/candidates.js` – search, CRUD, import/export
- `server/src/jobs.js` – jobs and pipeline (applications + stage history)
- `server/src/mpp.js` – divisions and MPP targets
- `server/src/dashboard.js` – monthly dashboard and sources report
- `server/src/schedule.js` – planned dates and the Schedule calendar
- `client/src/*.jsx` – one file per screen
