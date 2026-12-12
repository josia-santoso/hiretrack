# HireTrack design: Commuter line

HireTrack borrows its look from Jakarta's KRL Commuter Line route maps and station signs.
Every application is a ride on a line: **Applied → Screening → Interview → Offer → Hired**.
A recruiter reads a candidate's position the way a rider reads the route map.

Mode: an operational tool (Operate). Layout, navigation and controls stay standard web patterns;
the world lends type, colour, density and one signature: the route line.
Recorded from the shipped build on `feature/redesign` (seed:b575467f92ac985e).

## Colour means one thing each

| Token | Value | Meaning, and nothing else |
|---|---|---|
| `--red` | `#D7262E` | The **Business** line (Business Manager, Team Leader Funding, Relationship Manager). Also the brand rule under the top bar and the roundel. |
| `--blue` | `#0B5FA5` | The **Operational** line. Also links and the focus ring. |
| `--green` | `#1B7F3B` | **Arrived**: hired, open jobs, targets met. |
| `--grey` | `#9AA0A6` | **Left the line**: rejected, cancelled, closed. |
| `--amber` | `#F2A900` (text `#7A5200`) | **Attention**: waiting 7+ days with no date, closing dates, a planned date left behind. |
| `--ink` | `#1C1C1C` | Text, primary buttons, the selected nav item, neutral lines (dashboard). |
| `--muted` | `#5E6268` | Secondary text (4.5:1+ on white). Zero counts use this too. |
| `--ground` / `--surface` | `#F5F6F7` / `#FFF` | Cool page ground; white station-sign panels. |
| `--line` / `--line-strong` | `#E1E3E6` / `#C9CDD2` | Hairlines; unvisited track and stations; input borders. |

Rules:
- Red never signals errors or gaps. Gaps are bold ink; destructive buttons use `--danger` (`#B3261E`) only on the button itself.
- Never colour text with a series colour except the signal inks above.

## Type

Overpass (the highway-sign face), self-hosted from `client/public/fonts` as a variable font (100–900).
- Page titles: 800, ~1.85rem, tracking -0.025em. Counts and KPIs: 800, tabular numbers.
- Labels and table heads: 700, 0.78rem, muted. Body: 400 at 15px, line-height 1.5.
- The middle dot `·` falls back to Segoe UI/Arial because Overpass's is off-centre.

## The route line (signature)

Components in `client/src/ui.jsx`:
- `Route({ stage, left, category, late })`: five stations on a track. Passed stations are filled in the line colour, the current one is a large ring, later ones are small grey rings. `hired` is a green ringed dot. `rejected` rides grey to the station it left from (`left_stage` from the API) and marks it with a slashed ring. `late` rings the current station amber.
- `Stations({ counts })`: station names (capitalised) on the same 5-column grid, optionally with counts. Used as the job board's column header so every row lines up with it.
- `LineCounts({ items, category, big })`: counts at each station along one line (jobs list, dashboard). A zero station gets a grey ring and muted number. On the dashboard, rejected is shown off the line ("Left the line"), never as a sixth station.

Use the route wherever an application's progress appears; don't invent another progress graphic.

## Layout

- White top bar (60px) with roundel, nav, user and Sign out, over a 4px red rule. Under 900px the nav folds behind a **Menu** button.
- Content max width 1320px, 2rem side padding (1rem on phones).
- **Station-sign header** on a job: line badge (uppercase category on its line colour, grey when closed), title, details (missing parts left out), hired / headcount, actions. **Add candidate** opens the search panel.
- Job board: one row per candidate. Candidate, route, Next stop, Move. Views: Still riding, Needs a date, Waiting 7+ days, Hired or rejected, Everyone (remembered per browser tab).
- Panels: white, 1px `--line`, 10px radius, no shadow (the planning form alone gets a soft shadow).
- Dashboard KPI tiles share one panel divided by hairlines; no separate cards.
- Phones (≤760px): tables marked `.cards` stack into labelled rows. Name cells have no label; the candidates list folds NIK, age, city, education and experience into one line under the name.

## Tags and controls

- Stage tags are station signs: white pill with a ring for current stages, green for hired, grey with a slash for rejected, grey for cancelled/closed.
- Buttons: 8px radius, 600 weight. Primary = ink. Segmented choices (`.seg`) for views and ranges.
- Icons are inline SVG chevrons at a 2px stroke; never Unicode arrows.

## Don'ts

- No side-stripe borders, gradient text, emoji icons or eyebrow labels.
- No decorative pattern or extra colours outside the table above.
- Don't make the route playful: no animation along the line, no vehicles.
