# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One company's internal recruitment team in Indonesia. HireTrack is not sold or shared with other companies.

- **TA – Business** recruiters hire for business roles. These are multi-round processes (HR screen, user interview, final, offer) with lower volume per job.
- **TA – Operational** recruiters handle volume hiring for operational roles: job fairs, walk-ins and group test sessions with hundreds of candidates.
- **Supervisor (Head of TA)** reads everything and is accountable to management for hiring numbers and manpower-plan fill rates.
- **Admin** manages users, divisions and manpower-plan targets, and is the only role that can delete candidates.

Most daily work happens at an office desktop or laptop: imports, pipeline boards, the dashboard and exports. Phones are used on the go to check the schedule and look up candidates. Tablets are not a confirmed use case.

## Product Purpose

HireTrack gets the team off Excel and WhatsApp and into one shared candidate database. Users enter candidates and jobs, and admins enter manpower-plan (MPP) targets. Everything else is recorded automatically: timestamps, who did what, stage history, schedule history, MPP progress and the monthly dashboard.

Success means:
- **Trustworthy numbers.** Management can rely on the dashboard and MPP fill rates, and past months don't change after the fact.
- **Fast at volume.** Operational hiring moves hundreds of candidates with few clicks.
- **Replaces spreadsheets.** The whole team works from one database instead of personal files and chats.

## Positioning

HireTrack is built for how this company hires in Indonesia, not a generic ATS:
- Candidates are keyed and de-duplicated by **NIK**, which is validated and decoded into birth date, gender and province.
- Indonesian formats are understood: rupiah amounts like "Rp 5.000.000,00" or "7,5 juta", and +62/08 phone numbers.
- Hiring is tied directly to the company's **manpower plan**: targets per division, position and period (month, semester or year).
- Business and Operational hiring are treated as different kinds of work in one shared database.

## Operating Context

- **Pipeline:** Applied → Screening → Interview → Offer → Hired / Rejected. A candidate can be in several jobs' pipelines at once.
- **Scheduling:** dates are planned for Screening, Interview and Offer. They can be rescheduled with a reason or cancelled with a reason, and are never deleted.
- **Data in and out:** candidates are imported in bulk from CSV or Excel files (often from job fairs and job portals). Exports go to Excel for management reporting.
- **CV auto-fill:** CV text is pasted into the candidate form and parsed in the browser.
- **Reporting:** the Supervisor reviews the monthly dashboard (per division and recruiter) and the MPP fill rates with management.
- **Time:** times and month boundaries use Asia/Jakarta time.
- **Review history:** an internal review (`FINAL_REPORT.md`, Dec 2026) set a release roadmap. Release 1 (safety fixes and quick wins) is done. Later releases cover archiving instead of deleting, hires counted from history, one owner per application, interview outcomes, close reasons, bulk actions and group sessions.

## Capabilities and Constraints

- **Stack:** React 18 + Vite client, Express + PostgreSQL server. Code shared by both lives in `shared/hr.mjs`.
- **Permissions:** any TA can process candidates on any open job. Creating and editing jobs stays limited to the job's own category team. The Supervisor is read-only.
- **UI language:** English. Users, candidate data, places and currency are Indonesian.
- **Personal data:** NIK, phone and salary are handled with care under UU PDP. NIKs are masked in lists, user emails are visible only to admins, logs never contain personal data, and CV parsing never leaves the browser.
- **Scale:** the candidate database is designed for 100k+ records, with search under 300 ms.
- **Terminology:** candidate, job, pipeline, stage, MPP / manpower plan, division, category (Business or Operational), source, planned date, reschedule, cancel.
- **Undecided** (open management questions in the review): data retention period, audit-log visibility, export limits, SLA days per stage, and how offers and over-headcount hiring are handled.

## Brand Commitments

- The product is named **HireTrack**.
- It is an internal tool: plain and direct English, with no marketing voice.

## Evidence on Hand

- No real testimonials, metrics or case studies exist; don't invent any.
- Test data exists only in throwaway test databases.
- The review report (`FINAL_REPORT.md`) records needs from the supervisor's and both recruiter roles' perspectives.

## Product Principles

1. **Numbers must hold.** Nothing a user does should silently rewrite past reports; prefer logging and cancelling over deleting.
2. **Volume without friction.** Common actions on many candidates should take few clicks. Operational hiring is the largest share of the work.
3. **Record automatically, type rarely.** Capture who and when by default, ask for clicks rather than free text, and type only what can't be derived.
4. **One shared truth.** One candidate database for both teams, so it can replace personal spreadsheets and chat threads.
