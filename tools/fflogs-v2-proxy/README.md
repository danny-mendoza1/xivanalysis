# fflogs-v2-proxy

A small local server that lets a locally running xivanalysis read **private**
FF Logs reports.

xivanalysis only makes two FF Logs v1 calls:

- `GET report/fights/{code}`: report, fights and actors
- `GET report/events/{code}?start&end`: events for one pull

The v1 API can't see private reports. This proxy answers those same two calls,
gets the data from the FF Logs **v2 user API** (signed in as you), and converts
it back to the v1 shape. xivanalysis itself is unchanged: you just point it at
the proxy.

No dependencies. It needs Node 20 or newer (the repo's `mise.toml` pins 22).

## One-time setup

1. **Create an FF Logs API client** at https://www.fflogs.com/api/clients/
   - Redirect URL: `http://localhost:8787/callback`
   - Tick **Public client** if the option is there (PKCE, no secret).
2. **Create `tools/fflogs-v2-proxy/.env`** (git ignores it):

   ```
   FFLOGS_CLIENT_ID=your-client-id
   # Only if FF Logs gave you a secret:
   # FFLOGS_CLIENT_SECRET=your-secret
   ```

3. **Point xivanalysis at the proxy.** Create `.env.local` in the repo root (git ignores it too):

   ```
   REACT_APP_FFLOGS_V1_BASE_URL=http://localhost:8787/
   ```

   Restart `pnpm start` after you add it. Delete the file to go back to the public proxy.

## Running

```bash
cd tools/fflogs-v2-proxy
node server.mjs
```

The first time, open http://localhost:8787/login and approve the access request on FF Logs.
The token is saved in `tokens.json` (git ignores it) and refreshed automatically.

Then use xivanalysis as normal: paste a report link, including private ones.

## Checking it against the real v1 data (do this once)

v2 returns the same data in a different shape, so the conversion has to be
checked against the real thing. With the proxy running, pick any **public**
report (yours or anyone's) and run:

```bash
node compare.mjs <reportCode> [fightId]
```

This fetches the report through the real v1 API (via the xivanalysis.com proxy)
and through this proxy, then lists every difference in the fights and actors,
plus event counts by type, fields that differ, and event order. Full output
goes to `compare-output/`. Ideally the event section ends with "events only
in v1: 0, only in proxy: 0" and only a few harmless fields differ.

## Tests

```bash
npm test
```

## What the conversion does

All conversion lives in `adapt.mjs` as pure functions with unit tests.

- **Fights:** `encounterID` becomes `boss`, `gameZone` becomes `zoneID`/`zoneName`, and `startTime`/`endTime`
  become `start_time`/`end_time`. Percentages are converted to v1's integer hundredths (45.67 becomes 4567).
- **Actors:** v1's `friendlies`, `enemies`, `friendlyPets` and `enemyPets` lists, each with its `fights` instances,
  are rebuilt from `masterData.actors` and each fight's player, NPC and pet lists.
- **Events:** `abilityGameID` is expanded to a v1 `ability` object using `masterData.abilities`.
  Resources that v2 puts flat on the event become `sourceResources`/`targetResources`.
  `sourceIsFriendly`/`targetIsFriendly` are added.
- **Hostility:** v2 returns friendly and enemy events separately, so the proxy fetches both and merges them by timestamp.

## Known gaps to confirm with `compare.mjs`

- v2 attaches resources for only one actor per event, while v1 sometimes had both.
- Event order within the same millisecond after the friendly/enemy merge.
- Report language is not read from v2. Set `FFLOGS_LANG` (`en`, `ja`, `de`, `fr`, `kr`, `cn`) if it isn't English.
- `phases` is returned empty (xivanalysis doesn't read it).
