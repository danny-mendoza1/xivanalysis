# Final Fantasy Bro: 2Bro 2Furious

One-page roast reports for a single FF Logs pull, for Brother Deez, Lord Nutz and Zeke Rambo.

The numbers come from code, not the AI:
1. `facts.mjs` pulls one fight from FF Logs (private reports are fine) and writes a facts JSON.
2. Claude reads the facts JSON with `persona.md` and writes Bro's verdict as JSON.
3. `render.mjs` turns facts + verdict into a PDF: a cover page with everyone's grade and roast, then one
   coaching page per person (focus on this first, what you did well, what you did poorly, ability and cast breakdown).

## Grades

Everyone gets a score out of 100 and a letter grade. The script computes a data-only baseline
(55 + 0.45 × estimated public percentile, or group standing when there's no public data, minus 8 per death).
Bro can move it up to 10 points either way. The letter is always derived from the score in code, and
`maxGrade` in `roster.json` caps a player (Zeke is capped at B+, enforced in `template.mjs`, so the AI can't override it).

## Setup (once)

- The FF Logs login from `../fflogs-v2-proxy` must work (open its `/login` once).
- Check the names in `roster.json` match the character names in FF Logs exactly. Any job works.

## Getting a report: the "Bro this pull" button

Run three things (three terminals):

```bash
node tools/fflogs-v2-proxy/server.mjs      # FF Logs proxy, port 8787
node tools/bro/server.mjs                  # Bro server, port 8790
pnpm start                                 # xivanalysis, port 3000
```

Then in xivanalysis open any player on the pull you want, e.g.
`http://localhost:3000/fflogs/<code>/<fight>/<actor>`, and press **Bro this pull** at the top.

It runs xivanalysis's own analysis for every roster player in that pull (not just the one on screen),
sends the Checklist and Suggestions to the Bro server, which adds the FF Logs stats and writes
`tools/bro/out/<code>-<fight>.json`. Drop that file in the Bro chat and Claude sends back the PDF.

The button lives in `src/components/ReportFlow/Bro/` and is added to the analysis page in
`ReportFlow.tsx`. Set `REACT_APP_BRO_URL` in `.env.local` if you change the Bro server port.

## Without the button

`node facts.mjs "<report URL>?fight=<id>"` still writes a facts file with the stats only (paste
xivanalysis suggestions in by hand if you want them).

To render yourself: `node render.mjs out/<file>.json verdict.json` (needs Playwright with Chromium).

## What's in the facts

- The fight: encounter, Normal or Savage, kill or wipe, duration, boss HP left.
- For each roster player: DPS, active time, damage taken, deaths (with what killed them), damage share by ability,
  cast counts, and the baseline score.
- **Public comparison:** FF Logs never ranks private reports, so the script samples the public
  DPS rankings for that encounter and job at several percentiles and places each player on that curve.
  It's an estimate (raw DPS, kills only). If FF Logs has no rankings, `comparisonMode` is `group-only`
  and Bro ranks the crew against each other.
- **King Ky** (NA, Sargatanas): his best public DPS on this encounter, and on Savage if you ran Normal.
- The rest of the party, for context.
- `xivanalysis.players[name]`: from the button, each checklist rule (name, %, target, passed, description,
  sub-requirements) and each suggestion (severity, content, why).

`sample/` has a sample report built from fake data.

## Tests

```bash
npm test
```
