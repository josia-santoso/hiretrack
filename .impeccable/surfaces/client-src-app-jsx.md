---
version: 1
slug: "client-src-app-jsx"
primary_target: "client/src/App.jsx"
related_targets: ["client/src"]
---

## Scope
Whole HireTrack web app (client/src): shell, Dashboard, Candidates list and profile, Jobs list and job board, Schedule, Manpower plan, Users, sign-in. Replacement visual world; full rethink of layouts allowed, but the team must not have to relearn where things are.

## Mode
Operate. All four areas (job boards, candidates, schedule, dashboard/MPP) get equal care.

## Audience and job
Internal TA team (Business and Operational), Supervisor and Admin at an Indonesian company; office desktop daily, phone on the go.

## Constraints
Not playful, not spreadsheet-dense, not hard to learn. Every feature, permission rule and workflow from Release 1 stays. Standard web controls only.

## Direction contract
- THESIS: Every application is a journey on a commuter line: Applied, Screening, Interview, Offer, Hired are stations, and a candidate's position is read the way a KRL rider reads the route map. Refuses the category default of anonymous kanban columns of white cards.
- OWN-WORLD: White station-sign panels on a cool light ground (#F5F6F7), near-black ink (#1C1C1C), a 4px KRL-red rule under the top bar. Line colours carry meaning: red (#D7262E) for Business jobs, blue (#0B5FA5) for Operational; green (#1B7F3B) ringed station for Hired; grey for left-the-line (rejected, cancelled, closed); signal amber (#F2A900) for waiting too long. Overpass, the highway-signage face, at bold sign weights for titles and counts. Route lines with round stations are the signature move, used on job boards, candidate pipelines, job list summaries and the dashboard funnel.
- STORY: A recruiter opens a job and sees every candidate as a row riding the line, with the next stop (planned date) beside it and anyone waiting too long flagged; they move a candidate one station, plan or reschedule the stop, and move on. A supervisor reads the dashboard funnel as one line with passenger counts at each station.
- FIRST VIEWPORT: White top bar (brand roundel, Dashboard, Candidates, Jobs, Schedule, Manpower plan, user) over a red rule. Job board: station-sign header panel with category line badge, title, meta, hired-of-headcount and the actions; filter row (search, Needs a date); a table whose header lists the five stations and whose rows draw each candidate's route, current station ringed, with Next stop and the move control.
- FORM: KRL Commuter Line route maps and station signs; list position 1 of 7 (IMPECCABLE'S PICK, chosen by the user over the assigned Batik dye); seed:b575467f92ac985e.
- FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

## Open decisions
None.
