# Idle Duelists (web prototype)

Browser prototype of a pixel-art idle auto-battler, modeled on the core loop of
[Duelist: Idle Expedition](https://store.steampowered.com/app/4282780). Character art is the
PixelLab set from the `auto-battler` (Fjord Battlegrounds) project. Everything runs locally (localStorage save).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine tests (vitest)
npm run build      # typecheck + production build
```

### Dev tools (only in `npm run dev`, never in the build)

- **Debug panel**: click **DEV** (bottom right) or press <kbd>`</kbd>. Time pause / 1x / 4x, add gold,
  reset save, add any hero class at any level, put heroes straight into a lane (no COST check),
  start a test fight vs any monsters / hero classes / the current outpost's duel squad (optional repeat),
  and Kill / Heal-Revive / Skill on each unit of the current battle. **Warrior+Mage vs Troll** sets up a
  long fight in one click. Tip: Pause, then Kill to watch a death clip without the fight ending.
  Code: `src/dev/` (mounted from `App.vue` behind `import.meta.env.DEV`).
- **Animation preview**: http://localhost:5173/anim-preview.html loops every east clip of each character
  from its `metadata.json`, on a shared feet line, with zoom / FPS sliders. Use it after adding or
  replacing PixelLab frames.

## Core loop

```
recruit (Tavern) → build squads (COST limit) → auto-battle frontier waves
   → gold / EXP / drops / Followers → Followers full → challenge outpost Duel
   → win: next outpost + Bronze Badge → rank-up (Class Hall), upgrade camp → repeat
```

| Mechanic | Prototype rule | Source of truth |
|---|---|---|
| Lanes / squads | up to 3 lanes, 4 duelists each, sum of COST ≤ Quarters limit | `engine/game.ts` `assign` |
| COST | Rank I=1, II=2 (ref: III=3, IV=4, V=6) | `data/classes.ts` |
| Combat | 1-D lane, move to range, attack on interval, +energy on attack/hit, skill at 100 | `engine/battle.ts` |
| Followers | +1 per cleared wave, capped at outpost requirement → unlocks Duel | `grantWaveRewards` |
| Potential | F–S stat multiplier ×0.75–×1.25 | `data/world.ts` |
| Quarters | level cap / squad count / COST limit table | `QUARTERS` |
| Drops | 15% per kill, ¼ gear (common→mythic), rest ore/tomes | `DROP_CHANCE` |
| Rank-up | Lv 20 + 5,000g + Bronze Badge + Class Hall Lv1 | `rankUp` |
| Offline | samples 6 waves per lane → win-rate × time away (max 8h) | `applyOffline` |

## Architecture

```
src/
  engine/        pure TS, no DOM/Vue — deterministic (seeded RNG in state)
    types.ts       all data shapes
    data/          classes, outposts, facilities, gear tables (tune here)
    battle.ts      lane combat sim (createBattle / stepBattle / simulate)
    game.ts        world tick, rewards, player actions (return error | null)
    save.ts        localStorage + offline progress
  assets/sprites/  PixelLab exports (east-facing frames only), copied from auto-battler
  render/        canvas renderer (400×80 world units per lane, 2 device px per unit)
    art.ts         loads exports, maps class → art (+ hue-shift palette swaps), idle/walk/attack/death clips
    sprites.ts     16×16 procedural fallback for classes without art + pixel digits
    renderer.ts    consumes battle events → animations, hit flash, projectiles, numbers
  stores/game.ts Pinia store: raw engine state + triggerRef @4Hz, 10Hz logic loop
  ui/            Vue 3 components (tabs: Squads, Tavern, Armory, Camp, Map, Log)
tests/           vitest specs for engine rules
```

Design rules for refactoring:
- **Engine owns rules, UI only calls actions.** Every mutation is `action(state, ...args) → string | null`.
  Swap Vue for anything, or move the engine to a Worker / NestJS server, without touching rules.
- **Data-driven.** New class = one entry in `CLASSES`; new outpost = one entry in `OUTPOSTS`.
- **Deterministic.** RNG seed lives in `GameState`, so tests and replays are reproducible.
- **Events, not callbacks.** Battle emits `BattleEvent[]`; the renderer drains them. Headless sims just ignore them.

## Art

| Class / mob | Art | Notes |
|---|---|---|
| Warrior | `warrior` | Cleave plays `heavy-strike` |
| Knight | `knight` | attack plays `attack_thrust`, Shield Wall plays `shield-bash` |
| Mage | `mage` | |
| Wizard | `wizard` | attack and Meteor both play `cast_meteor` |
| Priest | `priest` | attack and Heal both play `cast_heal` |
| Bishop | `bishop` | attack and Holy Smite both play `cast_smite` |
| Archer | `ranger` | |
| Ranger | `huntmaster` | attack and Arrow Rain both play `shoot_arrow` |
| Monsters | slime, wolf, orc, skeleton, wraith, troll; elites draugr, jotunn, drake | |

New art: drop a PixelLab export into `src/assets/sprites/<id>/` and add `classId → { id, hue? }` in `render/art.ts`.

### Art generator (PixelLab API, free quota only)

`tools/pixellab/` makes new character art through the PixelLab API and writes it in the same
`src/assets/sprites/<id>/` layout as the exports above. Needs Node 22.6+ and `PIXELLAB_TOKEN=...` in `.env.local` (gitignored).

```bash
npm run art -- balance            # show your PixelLab balance (no generation)
npm run art -- plan --id priest   # steps and estimated generations (no API call)
npm run art -- run --id priest    # generate; stops by itself, see below
```

- **Manifest**: `tools/pixellab/manifest.ts` (one entry per art id; clip names must match `ROLES` in `render/art.ts`).
- **Free daily generations**: calls go through PixelLab's MCP server. The REST API refuses the daily generations (402).
- **Hard stops before every call**: a paid balance or a paid plan on the account, free generations left < next step, or more than `--max` (default 5) generations in one run.
  After every call the balance is read again and the run aborts if the paid balance moved.
- **Check the still**: the first run stops after the east still. Replace the file if it needs a fix (for example a missing weapon), then run again for the clips.
- **Resume**: progress and submitted job ids are saved in `tools/pixellab/.state/<id>.json`; run again when free generations are available. A job that was already submitted is collected, not paid for again. `spend.log` there records real usage per step.
- **Cost**: about 10 generations per unit at 64px (character 2, four clips 2 each).
- **Behind an HTTP proxy** (for example a Claude Code cloud session): set `NODE_USE_ENV_PROXY=1` (Node 22.21+).
- **After a unit is done**: add `<id>: { id: '<id>' }` to `ART` in `render/art.ts` and the id to `ALL` in `anim-preview.html`.

## Not yet in prototype (reference game has them)
Rank III–V classes (21 sub-classes / 91 roles), enchanting, combat styles, followers' unique
styles, Exploration Post, shop/auction, taskbar "desktop companion" window, Idle/Immersive toggle.

## Deploy

- `ci.yml`: tests + typecheck/build on every pull request and non-`main` branch push.
- `pages.yml`: tests, builds and deploys to GitHub Pages on every push to `main` (i.e. every merged PR)
(`GITHUB_PAGES=true` sets the Vite base to `/idler-game/`). URL: https://omygod9138.github.io/idler-game/
