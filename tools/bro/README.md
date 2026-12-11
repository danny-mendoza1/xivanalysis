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

## Before raid (once)

- The FF Logs login from `../fflogs-v2-proxy` must work. If you've already opened its `/login`, you're set.
- Check the names in `roster.json` match the character names in FF Logs exactly.

## After a pull you want roasted

```bash
cd tools/bro
node facts.mjs "https://www.fflogs.com/reports/<code>?fight=<id>"
# or: node facts.mjs <code> <fightId>      (fight defaults to the last boss pull)
```

This writes `out/<code>-<fight>.json`. Give that file to Claude in the project
("Bro this one"), optionally with xivanalysis's top suggestions for each person
pasted in. Claude writes the verdict and sends back the PDF.
xivanalysis suggestions make the coaching much sharper, so they're worth pasting.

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
- `xivanalysis.suggestions`: empty by default. Paste in the advice you want Bro to use.

`sample/` has a sample report built from fake data.

## Tests

```bash
npm test
```
