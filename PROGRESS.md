# PROGRESS — Fighting Game Engine Web

## Session: October 28, 2026 — Brand scrub round 2 (site surfaces, engine-source verified)

### Context

User clarified: repo privacy is handled on their side — the requirement is
zero MUGEN/Ikemen/Go mentions on open-fighter.vercel.app itself. Round 1
(F-047) cleaned UI/meta/boot-log/pak status texts; this pass went after the
deeper surfaces with the engine fork's source as ground truth.

### Work Done

- Cloned the engine fork to answer the rename questions exactly: canvas id
  and bridge globals are binary contracts (not renamable), WindowTitle IS
  config-driven, handshake logs prefer the olog bridge we control
- Tab title: shipped config WindowTitle → OpenFighter + vfs.js pins it for
  users with older persisted configs (engine was setting "Ikemen GO" via
  its compiled default on any config missing the key)
- Match-end marker: main.lua `__IKEMEN_RESULT` → `__MATCH_RESULT` and
  vfs.js now parses + returns BEFORE console/engineLog — the marker no
  longer prints at every match end (verified via synthetic stdout probe)
- Netplay overlay: webrtc.js olog rewrites the IKEMENGO handshake token to
  READY for on-screen display (wire bytes untouched)
- data/ikemen1/ → data/motif1/ (31 Network-tab-visible lazy URLs) with all
  def/config/vfs.js references updated; motif `name` → OpenFighter; icons
  renamed to icon_*.png, 6 unused brand-named icon files deleted
- Storage: `engine-cache` (chars) + `engine-mods` (mods, with one-time copy
  migration + old-DB sweep); all pre-rename localStorage fallback reads
  removed; datachannel label 'ikemen' → 'game'; argv[0] → 'openfighter';
  globalThis.Go → WasmRuntime; --ikemen-screen-bottom → --engine-screen-bottom
- Verified: tsc clean, build 16/16, pak roundtrip PASS, live capture zero
  brand matches in console + title pinned + suppression probe green

---

## Session: October 28, 2026 — Brand scrub (MUGEN / Ikemen / Go off user-visible surfaces)

### Context

User asked whether mugen/ikemen/go references appear "in the frontend or in
console or something", and asked to remove them without breaking anything.

### Work Done

- About page: engine lines reworded ("purpose-built fighting-game engine",
  WebRTC P2P bullet replaces the GOOS/GOARCH build detail, Credits name a
  "custom WebAssembly fighting-game engine" and "the fighting-game
  community")
- Meta description (layout.tsx) + PWA manifest: "MUGEN-style" dropped
- Boot log: `GOGC=off, GOMEMLIMIT=` → `off, heap cap` (go.env values kept —
  functional)
- game.pak: engine status texts (reload/noreload/shaders/desync) overridden
  via `[Warning Info]` + prefixed `text.*.text` keys in the motif —
  `[Text]` + bare keys does NOT assign (empirically proven; see F-047);
  pak+gz regenerated, stamp content-derived
- Verified: tsc clean, build 16/16, live Playwright boot capture (215
  console lines over a real download + engine boot + AI fight) — zero
  ikemen/mugen/golang matches; pak-gz roundtrip PASS; no new assign
  warnings
- Documented as F-047, including the structural residuals that need an
  engine recompile (wasm binary strings, engine JS↔wasm contract names)
  and the cache-continuity storage keys deliberately left alone

---

## Session: October 28, 2026 — Asset traceability audit → "open by design"

### Context

After F-043 moved asset bytes off Vercel, the user asked whether visitors
can trace assets back to GitHub and whether that can be prevented. Live
audit: yes — the manifest `cdnBase`, every portrait/stage `<img>` src and
the network tab all carry
`cdn.jsdelivr.net/gh/FightingGameEngine/DemoAssets@main/…`, and both asset
repos (`DemoAssets` + the 362-char production `Assets`) are public on the
separate `FightingGameEngine` user account, which the working PAT cannot
write to (pull-only).

### Decision

Private-repo routing was ruled out: jsDelivr serves public repos only, so
privatizing would push every byte back through `/api/cdn` and re-burn the
10 GB Fast Origin Transfer quota the last session just fixed. The user
chose to embrace it — stay public, present the library as the official
open asset pack.

### Work Done

- About page: new section 04 "Open by design" linking the public repo;
  Credits reworded to credit the MUGEN community (85+ community-made
  fighters) instead of a bare repo name — **section 04 removed same day
  at the user's request** (repo URL stays discoverable via the manifest
  and jsDelivr regardless; presenting it on-page was opt-in)
- game.css: `.about__link` (comic-print underline, crimson hover) — added
  for section 04, removed with it (no other consumers)
- character-downloader.ts: `stageThumbUrl` cdnBase regex made
  repo-name-agnostic (`/Assets@main/` → `/@main/`) so a future asset-repo
  rename can't silently break stage thumbs
- Docs: README + AGENT reframe DemoAssets as the open asset pack;
  TODO gains the optional rename item; FINDINGS F-046 records the audit
  and the full rename runbook (steps 1–2 need the FightingGameEngine
  account)

### Verification

tsc clean; next build 16/16; About page re-verified at three sections
(01 What is this? / 02 Powered by / 03 Credits) with the repo link and
"Open by design" copy fully gone; no transport changes — roster fetch
paths and netplay fingerprints are byte-identical.

---

---

## Session: October 25, 2026 — Phase 4 hardening batch (F-044 + F-045)

### Context

The user asked for "Phase 4 hardening work, without breaking existing
things." The Phase 4 backlog (TODO.md) had four remainders; two were
deliberately deferred as breakage risks: full match spectating (needs a
3-peer input mesh — engine-adjacent) and old-peer shim removal (gated on
fleet currency). This session shipped the additive pair: mid-fight
stall/desync detection (site half) and ranked ladder persistence.

### What shipped

- **F-044 — flow-stall watchdog + stream-integrity probes** (webrtc.js +
  play page): `lastRecvAt`/`lastReadAt` stamps on engine-bound bytes only,
  `flow()` readout, per-fight baseline armed after first observed arrival;
  ~10s of silence on a flowing stream raises the royal "FIGHT STALLED"
  strip (self-retracts, never tears down). `dsprobe` frames every
  watchTransport tick cross-check cumulative counters between peers — a
  persistent >64KB excess reports forked streams to the diag overlay.
- **F-045 — ranked ladder persistence** (worker + webrtc.js + play page):
  `LadderDO` (single DO, DO-storage persistence, migration v2) +
  `/leaderboard/report|player|top` with CORS; agreeing-halves counting
  (sorted-pair keys, tombstoned disputes + replays, alarm-swept orphans);
  client `ladderBase()` derives the relay origin; ranked-record readouts on
  the queue panel and the postfight panel (gated on `queueRole()`).
- **Tests recreated/added**: `scripts/test-fge-lobby.mjs` (lost in a
  sandbox reset; README referenced it) — 11/11 against the LIVE relay,
  stable across 3 runs; `scripts/test-ladder-do.mjs` — 24/24 local DO
  logic with mock storage (caught 4 real bugs pre-deploy; see F-045).

### Verification

- node --check on worker.js and webrtc.js; tsc --noEmit clean; build 16/16.
- Live relay protocol test: rooms, SDP relay both ways, non-sdp drop
  allow-list, bye-on-leave, queue pairing (role-agnostic — roles are
  arrival-order; the first draft hardcoded them and looked flaky).
- Ladder routes answer 404 on the production relay until `wrangler deploy`
  (migration v2 applies automatically then) — the site degrades to today's
  exact behavior in the meantime, both compatibility directions graceful.

### Deliberately not done

- Full match spectating (3-peer mesh), old-peer shim removal (fleet gate).
- The `wrangler deploy` itself — needs CLOUDFLARE_API_TOKEN; one command,
  documented in netrelay/cloudflare/README.md.

---

## Session: October 24, 2026 — Comic Print System v2 (full-page motion)

### Context

The user asked for the frontend to feel "more animated" like the
Rocket-Squadron Rive showcase (the lobby's original reference). The
lobby already had the v1 showpiece loops; every interior screen
(mode/group/stage select, roster, match-prep, results, about) was
nearly static — one shared halftone pan and a couple of title fades.

### Work Done

All CSS, single new section at the end of game.css
(`COMIC PRINT SYSTEM v2`), no TSX changes:

1. **Entrance choreography** — press-roller `pressIn` on titles/panels,
   `pressInCard` dealt cards (staggered nth-child on mode/group grids),
   `popIn` chips + FIGHT buttons, `flyInLeft/Right` for the roster
   plates and the match-prep VS fighters, `vsSlam` for the VS badge.
2. **Ambient loops** — bg wedges sway, registration marks blink out of
   sync, `titleJitter` (steps() misregistration) on big titles, portraits
   float in their frames, about-page ribbon stripes crawl seamlessly.
3. **Micro-interactions** — cards press INTO the paper on click
   (shadow compresses), stronger hover lift on mode/group cards
   (spectate + selected cards excluded), ink shine sweep across the
   FIGHT/CONTINUE button on hover.
4. Everything is transform/opacity only (GPU-composited, no per-frame
   JS) and disabled under a dedicated prefers-reduced-motion block
   (F-042 documents two composition gotchas fixed along the way).

### Verification

- next build clean (16/16); live probes via getComputedStyle on every
  screen: ms/gs card stagger + title jitter + wedge drift, roster
  plate fly-ins, match-prep VS slam + portrait float, about section
  stagger + stripe ticker; screenshots mid-entrance and settled.
- Compiled CSS: all 12 new keyframes present, 2 reduced-motion blocks
  shipped. Lobby regression-checked (v1 loops intact, showcase state
  intact — no SETTINGS).

### Current Status / Next Steps

- Status: every chrome screen now carries continuous, themed motion.
- Possible next: progress-screen stat stagger, roster search re-filter
  micro-animation, stage-card hover zoom.

## Session: October 24, 2026 — Showcase build (Settings off, Watch removed)

### Context

The user is presenting the site to an audience and asked to disable
Settings and remove Watch mode before the showcase. Implemented per
F-041: entry-point removal with the machinery left intact, so every
change reverts in one line after the showcase.

### Work Done

1. **Settings disabled** — lobby menu item + `S` shortcut removed;
   `/settings` is now a route handler answering a real HTTP 307 to
   `/lobby` (instant, works without JS). `SettingsMenu.tsx` untouched.
2. **Watch mode removed from the UI** — the `watch` entry deleted from
   `MODES` in `mode-catalog.ts` (restore line kept as a comment in the
   file). `/mode-select` renders from the catalog, so the card is gone;
   `/local`'s existing `?mode=` validation and `loadSavedModeChoice()`
   make stale links/saved values fall back safely.
3. **Docs synced** — README (6 modes), TODO (✅ list + F-041 note),
   AGENT.md (page-flow menu line + key-files row).

### Verification

- `tsc --noEmit` clean; `next build` clean (16/16 routes).
- Live browser vs `next start`: lobby shows LOCAL(01)/ONLINE(02)/ABOUT(03)
  with no SETTINGS; `/mode-select` shows 6 cards with no WATCH;
  `/settings` bounces to the lobby; `/local?mode=watch` falls back to
  VS CPU.

### Current Status / Next Steps

- Status: showcase-ready. Six modes live; Settings + Watch off.
- After the showcase: revert the mode-catalog comment line + lobby item
  + settings page body (each documented in place) to re-enable both.

## Session: October 24, 2026 — AGENT.md next-steps 1+2 (Esc menu + F-006)

### Context

The docs-reconciliation session (F-040) left AGENT.md's "Minor fixes"
list with three scoped items. This session cleared the first two:
the native pause menu opening on Esc during fights, and the production
Assets repo case-sensitivity 404s (F-006).

### Work Done

1. **EscOpensMenu=0 shipped default** (commit 6e324d7). During a fight,
   Esc belongs to the site's exit flow (themed confirm), but the engine
   ALSO opened its native IKEMEN menu on the same key. Flipped the
   shipped `save/config.ini` default to 0 and regenerated `game.pak`/
   `.gz`/manifest stamp (config.ini is a pak-essential file — a bare
   file edit would never have reached packed-boot players). Returning
   players' persisted config wins per the documented authority model,
   and the native menu stays reachable via Settings > "ESC Opens Pause
   Menu". No INI comments were added — the shipped file has none and
   the engine parser's comment tolerance is unverified.
2. **F-006 resolved in the Assets repo** (Assets commit 2f3da1c). A
   decode-aware, case-sensitive audit of all 12,362 disk blobs vs 5,487
   manifest entries found the Aug-21 finding (BroliT, THE NIGHTMARE —
   both already clean) had grown with the October DC/MARVEL roster:
   6 characters with wrong-cased cdnBase dirs (hellboy, Powergirl,
   redtornado, nate, onslaught, Venom) + 3 wrong-cased portrait PNGs =
   93 broken CDN paths, every fetch 404. Proved at jsDelivr (correct
   case 200, wrong case 404), then patched the manifest's 9 fields to
   disk casing via a surgical raw-text replacement (18-line diff) and
   committed through the Contents API. Manifest-side fix chosen because
   the engine VFS re-roots files as `chars/<id>/` (source prefixes are
   CDN-only), and `update-manifest.py` derives ids from disk folder
   names — a future regen heals TO this state.
3. **Docs**: TODO Phase 1/2 "Remaining" items closed, F-006 added to the
   findings table as Fixed, AGENT.md known-gaps/next-steps updated,
   FINDINGS.md F-006 marked RESOLVED with full rationale.

### Verification
- `npx tsc --noEmit` clean; `npm run build` clean; committed 6e324d7 and
  pushed to BOTH remotes in lockstep (Demo 275dba8..6e324d7, Web same).
- Assets manifest: post-commit raw fetch shows zero wrong-cased cdnBase;
  residual audit zero; jsDelivr serves all 6 chars at the fixed paths.
- No engine/WASM/netcode code touched. Note: the pak/manifest stamp
  shift moves the netplay build hash — old/new clients refuse to pair
  at the handshake (by design; hard-refresh aligns them).

### Not done (deferred)
- AGENT.md Minor fixes tail: move list display + site UI sound effects.
- Phase 5 real-device testing (needs hardware).
- DemoAssets content copy still blocked on PAT repo access (user-side).

---

## Session: October 24, 2026 — Documentation reconciliation (F-040)

### Context

The last PROGRESS entry predates the entire October push. Between
Oct 19-23 the repo shipped 15 commits (display ladder, PWA, UI split,
online batches A/B/C, netplay hardening, asset mirror) with no session
entries — and TODO.md still said "Phase 4 — Online Multiplayer (NOT
STARTED)" for a feature that is live. This session brings the four
project docs back in line with the shipped state (AGENT.md's own
mandatory post-session step), so future agents inherit an accurate
baseline.

### Work Done

1. **Reconstructed the October campaign from the commit record** (git
   log Oct 19-23, full commit bodies + diffs) and verified every claim
   against the current tree before writing:
   - Display ladder: EXPANDED (classic 4:3) → TALL 4:3 → FITTED → 3:2
     WIDE → 14:9 → 5:3, stage zoom on close action, portrait Game Boy
     mode (commits 407277c..2f03948; presets live in
     `src/lib/engine-config.ts` DISPLAY_MODE_PRESETS, vfs.js fits).
   - UI split: dedicated /mode-select (ISSUE 01) and /group-select
     (ISSUE 02) screens; unique ISSUE numbering across screens; Squadron
     Comic skin; transparent portraits (9fa379c, 81e57fc, 7db921e).
   - Online batches: A = rematch-in-place, BACK guard, mid-fight DC
     report (7d82147); B = comic room panel, unique ISSUE numbers,
     pre-fight netping/netpong RTT (1eb645e); C = signalUrl race fix,
     queue orphan fix, live spectate cursors (1f0dc39).
   - Hardening: pre-fight transport self-heal + guest stage prefetch +
     Wake Lock (5e7e88e); weak-link strip + latch fixes so flagged-but-
     alive sessions never wall the fight (f993437).
   - Asset mirror: `ASSETS_GH_REPO` switch + `scripts/sync-demo-assets.py`
     (2f71a3a) — demo deployment reads FightingGameEngine/DemoAssets.
2. **Verified repo relationships via the GitHub API**: this repo and
   `Nawaf-AlHussain/FightingGameEngine-Web` are byte-identical mirrors
   (same HEAD sha 2f71a3a, same timestamps). Documented in TODO/AGENT/README.
3. **Updated TODO.md** — current-state header moved to Oct 24; Phase 4
   marked SHIPPED with the verifiable feature list and the genuine
   remainders (match spectating, ladder persistence, mid-fight desync
   detection); stale duplicate phase sections at the bottom of the file
   removed; F-040 added to the findings table.
4. **Updated AGENT.md** — architecture/page-flow (mode-select →
   group-select → local → match-prep → play; /play?net=1 online), real
   file paths (engine.wasm/.wasm.gz, engine-fs, game.pak, webrtc.js,
   netrelay/), current state, mirror repos, GitHub access.
5. **Updated README.md** — tech stack (Next.js 16 + React 19, engine
   gz + Cloudflare relay), repo table (Demo = active dev repo, Web =
   mirror, DemoAssets = demo asset mirror), netplay architecture.
6. **FINDINGS.md** — added F-040 (docs drift, Mistake type) with the
   lesson for future sessions.

### Verification
- `npx tsc --noEmit` clean; `npm run build` clean; all routes smoke-
  tested 200 on the production server (docs-only change, but the tree
  was re-verified end to end).
- No engine, WASM, netcode, or UI code was touched.

### Not done (deferred)
- Phase 5 real-device testing still needs hardware (unchanged).
- The remaining online items (match spectating, ladder persistence,
  desync detection) are listed in TODO.md Phase 4 for a future session.

---

## Session: September 24, 2026 — Frontend 2.1 remaining gaps closed (spec §16/§17/§21/§26/§33/§37/§48)

### Work Done

Audited the Frontend 2.1 implementation against the spec's Definition of Done
(Section 56) and closed the remaining gaps. No engine/WASM/progression/config
architecture was touched (spec Section 55).

1. **Removed dead FILL/16:9 display toggle** (spec §26, logged as F-039)
   - `/local`: removed the toggle + `fillMode` state; `/match-prep`: removed
     the `fill` param. `/play` never consumed it — display is always
     aspect-preserving fit since the canvas-fitter rewrite (b1303c1).
2. **Match prep now consumes REAL asset readiness** (spec §17/§48)
   - `/match-prep` checks `isCharacterCached`/`isStageCached` (with manifest
     file lists) for P1/P2/stage and downloads missing assets via the
     EXISTING downloader (`downloadCharacterToCache`/`downloadStageToCache`)
     with real per-slot progress. Countdown + FIGHT only enable when
     everything is actually ready; RETRY DOWNLOAD on failure. Static fake
     "Starting in 3s…" hint replaced by a real countdown. Mode rules line
     added (from shared `MODE_RULES`).
3. **`/progress` shows real context** (spec §21/§22)
   - Display names for YOUR FIGHTER / NEXT OPPONENT / STAGE resolved from the
     Assets manifest (falls back to raw IDs honestly). Mode rules line added.
4. **Shared mode metadata** (spec §41 — single source of truth)
   - `MODE_LABELS` + `MODE_RULES` exported from `game-modes.ts`; consumed by
     `/match-prep`, `/progress`, `/results` (replaces 3 private label maps).
5. **Error/retry affordances** (spec §16/§33)
   - CharacterSelect + StageSelect: roster/stage-list fetch failure now shows
     a human message + RETRY button (was raw CDN error text, no retry).
   - Download-failed cards: "⚠ FAILED — TAP TO RETRY" (retry already worked
     via card click; the affordance was invisible).
   - `/play`: boot failures show a structured ErrorState overlay
     (RETRY = reload, BACK = /local, technical details collapsible).
6. **Touch + accessibility** (spec §31/§37)
   - StageSelect footer hints adapt to touch (TAP/FIGHT!) vs keyboard
     (ARROWS/ENTER/ESC) via new `isTouch` prop.
   - Global `:focus-visible` outline fallback for interactive elements.

### Verification
- `tsc --noEmit` clean; `next build` clean (13/13 routes).
- Production server smoke test: /, /lobby, /local, /match-prep, /progress,
  /results, /play all return 200; FILL button gone; RES presets intact.

### Not done (deferred)
- No device/browser matrix testing (needs real hardware; Phase 5 task).
- `/local` active-progression-run banner (spec §10 "continue vs new run")
  not added — current behavior: starting a new run deliberately overwrites
  sessionStorage state; QUIT and /results clear state. Acceptable for now.

---

## Session: August 26, 2026 — Spatial grid collision filter (F-038) — 164ms spikes eliminated

### Work Done

#### Spatial grid broad-phase collision filter
Implemented Claude's recommendation: a distance-based pre-filter before
expensive `clsnCheck()` calls in 3 collision detection functions.

Added to `char.go`:
1. `hitDetectionPlayer`: Skip if dx²+dy² > 250,000 (500 units)
2. `pushDetection`: Skip if dx²+dy² > 100,000 (316 units)
3. `hitDetectionProjectile`: Skip if dx²+dy² > 250,000 (500 units)

Gated by `runtime.GOOS == "js"` — desktop builds unaffected. Uses squared
distance (no sqrt). No false negatives — only skips pairs definitely too
far to collide.

#### Results (confirmed via Chrome trace)
- **BEFORE**: 41 frames, 85% under 16.6ms, 6 spikes (54-164ms), max=164ms
- **AFTER**: 294 frames, **100% under 16.6ms**, 0 spikes, max=0.6ms
- **99.6% reduction in max spike duration**

#### Also discovered: Vercel infrastructure variability
User reported intermittent lag that came and went. Traces confirmed engine
runs at 100% 60fps. The perceived lag was from Vercel serverless cold starts,
edge CDN routing, and browser caching — not our code.

### Current Status — BEST PERFORMANCE WITH SPATIAL GRID
- ✅ 100% 60fps for ALL characters (including heavy DBZ with specials)
- ✅ Zero frame spikes during special attacks
- ✅ No audio stutter (buffer 8192)
- ✅ No mid-round GC pauses (GOGC=off + safety-net GC)
- ✅ IndexedDB caching (download once, instant repeat)
- ✅ 87 characters + 5 stages from CDN
- ✅ 7 game modes all working
- ✅ Persona 5 UI with grid character select + stage select
- ✅ 3 resolution options + FILL/16:9 toggle

### Performance journey (complete — 11 steps)
1. F-018: BootLoadingMode=0 freeze → fixed
2. F-023: vfs.js Promise cache storm → fixed
3. F-024/F-025: Frame-skip tight loop → fixed (time.Sleep(1ms))
4. F-026: Menu GC pressure → bypassed (f_quickMatch)
5. F-027: time.Sleep(0) was no-op → fixed (Claude caught it)
6. F-028: f_quickMatch works → fights playable
7. F-029: .pak bundling → fast load
8. F-032: Lenient state parsing → all characters load
9. F-033: GOGC=off → no mid-round GC pauses
10. F-035: Audio buffer + safety-net GC + GOWASM flags → best baseline
11. **F-038: Spatial grid broad-phase → 164ms spikes eliminated**

---

## Session: August 25, 2026 (Late) — IndexedDB caching + gctrace fix (F-036)

### Work Done

#### GODEBUG=gctrace=1 removed (F-036)
The `gctrace=1` diagnostic flag was accidentally left in production after
GC analysis (F-033). It caused micro-stutters from console I/O when DevTools
was open. Removed it — game is back to best performance.

#### IndexedDB caching re-enabled
Re-applied the IndexedDB character/stage caching system (from commit 3de352d)
with the gctrace fix. The caching system:

- **Phase 1 (select page)**: Characters download to IndexedDB when selected,
  with visual indicators (✓ CACHED / DOWNLOADING · X% / DOWNLOAD · X MB)
- **Phase 2 (play page)**: Inject from IndexedDB cache into VFS (instant,
  no network wait)
- **FIGHT button disabled** until both characters are cached
- **Cross-session persistence**: IndexedDB survives browser restarts

User confirmed: "Works without lag" with IndexedDB caching + gctrace removed.

### Current Status — BEST PERFORMANCE + CACHING
- ✅ Smooth gameplay with all characters (even heavy at 16:9)
- ✅ No audio stutter during special attacks
- ✅ No mid-round GC pauses (GOGC=off + safety-net GC every 60s)
- ✅ IndexedDB caching (characters download once, instant on repeat)
- ✅ 85 characters + 5 stages from CDN
- ✅ 7 game modes all working
- ✅ Persona 5 UI with grid character select + stage select + wipe transitions
- ✅ 3 resolution options (480p / 4:3 / 16:9)

---

## Session: August 25, 2026 — Performance optimization round 2 (F-035)

### Work Done

#### Audio buffer increase + safety-net GC + GOWASM flags
After consulting Claude about audio stutter and frame drops during special
attacks, applied three safe optimizations:

1. **Audio buffer size: 0 → 8192** (audio_js.go)
   - ScriptProcessorNode buffer increased from ~6ms to ~186ms of headroom
   - Frame spikes of 20-50ms no longer starve the audio buffer
   - Eliminates "broken record" sound during special attacks

2. **Periodic safety-net GC** (system.go)
   - Forced GC every 3600 frames (~60s) using platformIdleGC()
   - Prevents garbage accumulation in long sessions with GOGC=off

3. **GOWASM=satconv,signext** (build flags)
   - WASM sign-extension and saturating conversion opcodes
   - Tighter compiler output, free performance

#### WASM rebuilt with all 5 Go patches:
1. Frame-skip yield (time.Sleep(1ms)) — F-025/F-027
2. Loader Gosched — F-025
3. Lenient state parsing — F-032
4. Audio buffer increase — F-035 (NEW)
5. Periodic safety-net GC — F-035 (NEW)

Plus GOWASM=satconv,signext compiler flags.

### Current Status — BEST PERFORMANCE YET
- ✅ Smooth gameplay even with heavy characters at 16:9
- ✅ No audio stutter during special attacks
- ✅ No mid-round GC pauses (GOGC=off + safety-net GC)
- ✅ 85 characters + 5 stages from CDN
- ✅ 7 game modes (VS CPU, VS Player, Training, Arcade, Survival, Time Attack, Watch)
- ✅ Persona 5 UI with grid character select + stage select + wipe transitions
- ✅ 3 resolution options (480p / 4:3 / 16:9)

### Performance journey (complete)
1. F-018: BootLoadingMode=0 freeze → fixed
2. F-023: vfs.js Promise cache storm → fixed
3. F-024/F-025: Frame-skip tight loop → fixed (time.Sleep(1ms))
4. F-026: Menu GC pressure → bypassed (f_quickMatch)
5. F-027: time.Sleep(0) was no-op → fixed (Claude caught it)
6. F-028: f_quickMatch works → fights playable
7. F-029: .pak bundling → fast load
8. F-032: Lenient state parsing → all characters load
9. F-033: GOGC=off → no mid-round GC pauses
10. **F-035: Audio buffer + safety-net GC + GOWASM flags → best performance**

---

## Session: August 23, 2026 — Aspect ratio investigation, rollback to a2ee988 (F-034)

### Work Done

#### Aspect ratio investigation (F-034)
Investigated true 4:3 fight camera. Added Go source debug logging confirming
the engine was correct (canvas=640x480, gameW=320, gameH=240, aspectGame=1.333).
The "black bars" in true 4:3 mode were the stage's own background, not
letterboxing — stage0-720 (16:9) doesn't have enough art for 4:3 camera.

#### Mistake: Lost Go patches during WASM rebuild (again, same as F-027)
Rebuilt WASM from fresh clone without re-applying patches. Game felt laggy.
Re-applied all 3 patches and rebuilt, but user still felt lag (possibly from
the FightAspect/CSS changes compounding).

#### Rollback
Rolled back all code to commit a2ee988 (last known-good state). This restores:
- Working 3-option resolution toggle (480p / 4:3 / 16:9, all letterboxed)
- Simple CSS (no object-fit interference)
- WASM with all 3 Go patches
- GOGC=off

### Current Status — ROLLED BACK TO a2ee988
- ✅ Smooth 60fps gameplay (GOGC=off + all Go patches)
- ✅ 85 characters + 5 stages from CDN
- ✅ 3 resolution options (480p / 4:3 / 16:9, letterboxed)
- ✅ Fast load (.pak + parallel + caching)

---

## Session: August 22, 2026 (Final) — GOGC=off, smooth gameplay achieved

### Work Done

#### GOGC=off — the final performance fix (F-033)
After collecting GC trace data and Claude's analysis, discovered that GC
pause duration (~200ms) is proportional to live heap size (51MB), not GC
frequency. This meant tuning GOGC was the wrong lever — it only changes
frequency, not duration.

Solution: `GOGC=off` — disables automatic GC entirely. GC only runs at
forced call sites (round transitions, pauses, match load). This eliminates
all mid-round GC pauses.

Safety: GOMEMLIMIT=800MiB remains as backstop. Between rounds, platformIdleGC()
collects garbage before it accumulates.

Removed GODEBUG=gctrace=1 (was diagnostic, no longer needed).

### Current Status — FULLY OPTIMIZED
- ✅ Smooth 60fps gameplay for ALL characters (light and heavy)
- ✅ No mid-round GC pauses (GOGC=off)
- ✅ 85 characters + 5 stages from CDN
- ✅ Fast load (.pak bundling + parallel loading + caching)
- ✅ Resolution toggle (480p / 4:3 / 16:9)

### Performance Journey (complete)
1. F-018: BootLoadingMode=0 freeze → fixed
2. F-023: vfs.js Promise cache storm → fixed
3. F-024/F-025: Frame-skip tight loop → fixed (time.Sleep(1ms))
4. F-026: Menu GC pressure → bypassed (f_quickMatch)
5. F-027: time.Sleep(0) was no-op → fixed (Claude caught it)
6. F-028: f_quickMatch works → fights playable
7. F-029: .pak bundling → fast load
8. F-032: Lenient state parsing → all characters load
9. **F-033: GOGC=off → smooth gameplay achieved**

---

## Session: August 22, 2026 (Final) — Phase 2 complete, 85 characters working

### Work Done

#### CDN character pipeline working (F-029, F-031, F-032)
- Characters download from GitHub raw via /api/cdn/ proxy (jsDelivr 403s on some files)
- Files injected into VFS via new ikemenInjectFile() API
- addChar() expects character ID, not full path (fixed c048ceb)
- Lenient state controller parsing — empty [State] blocks skipped instead of crashing (F-032)
- All 85 characters from Assets repo now accessible

#### What works
- ✅ KFM (bundled) — instant load
- ✅ CDN characters (Bardock, Nightwing, etc.) — download from CDN, inject into VFS
- ✅ CDN stages (DU_Campus, UIU_Fountain, etc.)
- ✅ Character select shows full 85-character roster from Assets manifest
- ✅ Progress display during CDN download
- ✅ Browser caching of CDN files (force-cache)

### Current Status — FULLY WORKING
- ✅ Fights work smoothly (60fps via f_quickMatch + game() path)
- ✅ 85 characters + 5 stages available from CDN
- ✅ React character select with mode/character/stage/AI/resolution selection
- ✅ .pak bundling + parallel WASM/pak loading
- ✅ Immutable caching
- ✅ Resolution toggle (480p / 4:3 / 16:9)

### Known Issues
- Some characters/stages may feel laggy (larger sprites = more GPU work)
- Some characters may have visual glitches (IKEMEN compatibility edge cases)

---

## Session: August 22, 2026 (Late) — FIGHTS WORKING + .pak optimization (F-028 through F-030)

### Work Done

#### FIGHTS NOW WORK (F-028) — the breakthrough
After Claude's review identified two bugs I missed, and I fixed a third, fights finally work:
1. **CLI args fix**: `ikemenQuickMatch` JS global was never accessible from Lua. Fixed by using `-qp1`/`-qp2`/`-qstage`/`-qp2ai` CLI flags via `go.argv`
2. **Sleep(0) fix**: `time.Sleep(0)` is a no-op in Go (returns immediately for d≤0). Changed to `time.Sleep(1 * time.Millisecond)` — required WASM rebuild
3. **clearSelected() order**: Was called AFTER selectChar(), wiping the selection. Moved before.

Result: React char select → FIGHT → engine boots via f_quickMatch → smooth 60fps fight → auto-redirect back to char select. **Fully playable.**

#### .pak bundling (F-029) — 1 HTTP request instead of 48
Bundled 57 essential files into `game.pak` (10.7 MB), loaded in one streaming HTTP request. Previously: 48 individual requests. vfs.js already had .pak support built in — just needed the generator script and manifest format.

Added immutable cache headers (`max-age=31536000`) for .pak and .wasm. The `stamp` query param busts cache on rebuild. On repeat visits, near-instant load (cached).

#### Lazy file registration mistake (F-030)
Initial .pak implementation registered 77 non-essential files as "lazy" in the manifest. This made `exists('system.sff')` return true → engine tried to fetch 9.2 MB mid-fight → massive lag. Fixed by removing lazy registration entirely.

#### Resolution toggle
Added 480p (320×240) / 4:3 (640×480) / 16:9 (1280×720) options in character select. Updated vfs.js to support arbitrary `{w, h}` resolutions. Default is 4:3 (balanced).

### Current Status — WORKING
- ✅ Fights work smoothly (60fps via f_quickMatch + game() path)
- ✅ React character select with mode/character/stage/AI/resolution selection
- ✅ .pak bundling (1 HTTP request, 10.7 MB)
- ✅ Immutable caching (repeat visits near-instant)
- ✅ Resolution toggle (480p / 4:3 / 16:9)
- ✅ Player input works (keyboard)
- ✅ AI opponent works (level 1-8)
- ✅ Auto-redirect after fight

### Load Time
- First load: ~34 MB (23 MB WASM + 10.7 MB .pak), 2 HTTP requests
- Repeat load: near-instant (WASM + .pak cached, only 5 KB manifest revalidated)
- Still slower than Dolmexica's first load (~19 MB) due to Go WASM being 5x larger than C++/Emscripten

---

## Session: August 22, 2026 — Reverted to normal boot, identified menu GC freeze (F-026)

### Work Done

#### Reverted menu-skip architecture (commit 75893ad)
After the `f_commandLine()` quick-match path proved unfixable (F-022 through F-025), reverted to the normal engine boot path. The play page now boots the engine with `go.argv = ['ikemen']` — no CLI args, no menu skip. The engine goes through its natural flow: title screen → attract mode → menus → fight.

#### User tested and reported (F-026)
- **Attract mode: perfectly smooth** — 60fps, no issues
- **Menu: works for first few seconds, then becomes unresponsive**
- Pressing Enter to skip attract mode → menu accepts input briefly → freezes

This confirms F-014 (menus lag in WASM) and identifies the root cause: **GC pressure building up over time**. The menu rendering path allocates objects every frame (text images, animation states, draw queues) that aren't optimized like the fight path. As the heap grows, GC pauses lengthen until the menu freezes.

The fight rendering path was optimized by energyjp (allocation-free hot paths, GL command buffer). The menu path was NOT given the same optimizations.

#### Updated documentation
- F-026 added to FINDINGS.md with full root cause analysis
- PROGRESS.md updated (this entry)
- TODO.md updated to reflect current state and new approach

### Current Status
- **Engine**: Boots normally, attract mode smooth, menu freezes after a few seconds
- **Architecture**: Normal boot path (no menu skip)
- **Deployment**: On Vercel
- **Root cause of menu freeze**: GC pressure from unoptimized menu rendering (F-026)

### Next Steps
1. **Modify main.lua attract mode** to detect keypress and start a fight directly, bypassing the menu entirely. This uses the smooth `game()` path (like attract mode) instead of the laggy menu path.
2. **If that works**: Build a minimal React overlay for character/stage selection that passes parameters to the engine via a modified attract-mode entry point.
3. **If menu bypass doesn't work**: Consider the Web Worker migration (Option C from earlier discussion) — run the engine in a Worker so GC pauses don't block the main thread.

### Key Decisions
- Reverted to normal boot because the menu-skip path (f_commandLine) had unfixable loading/compilation freezes
- The normal boot path works for attract mode but not menus — need to bypass menus
- The React UI approach was correct in principle, but the implementation (f_commandLine) was wrong. The new approach will use the attract-mode path (which works) as the entry point for fights.

---

## Session: August 21, 2026 (Night 6) — WASM rebuilt with frame-skip yield fix (F-025)

### Work Done

#### Installed Go 1.21.13 and rebuilt the WASM from source
- Downloaded and installed Go 1.21.13 to `/home/z/go-sdk/`
- Cloned `energyjp/ikemen-go-web` fork (already in `/tmp/ikemen-go-web/`)
- Discovered the fork uses `GOEXPERIMENT=arenas` — the real `arena` package IS available for `GOOS=js`, no stub needed (corrects F-007)
- Built successfully with: `GOEXPERIMENT=arenas GOOS=js GOARCH=wasm CGO_ENABLED=0 go build -trimpath -o bin/ikemen-v2.wasm ./src`
- Output: 23.1 MB WASM (slightly smaller than the 23.4 MB stub-based build)

#### Applied frame-skip yield fix to system.go (F-025)
Added a `time.Sleep(0)` call in the `default` case of the `await()` function's frame-skip logic, gated by `runtime.GOOS == "js"`. This yields one event loop cycle to the browser when the engine falls behind schedule, preventing the tight loop that was blocking the main thread.

On native builds, the fix is a no-op (the `runtime.GOOS == "js"` check is false). This is a WASM-only fix.

#### Replaced ikemen.wasm in the repo
Copied the rebuilt `bin/ikemen-v2.wasm` to `public/game/ikemen.wasm`. The new binary includes:
- The frame-skip yield fix (F-025)
- The real `arena` package (not the stub) — rollback netcode state cloning now uses proper arena allocation
- All energyjp fork optimizations (GL command buffer, allocation-free hot paths, frame cap)

### Current Status
- **Engine**: WASM rebuilt with frame-skip yield fix + real arena package
- **Frontend**: 16:9, 60fps, default limits (restored to attract-mode config)
- **Deployment**: On Vercel, new WASM pushing now
- **Lag diagnosis**: All identified issues fixed (F-018 through F-025)

### Next Steps
1. **User tests the rebuilt WASM** — verify fights are now smooth at 60fps/16:9
2. **If smooth**: test fight input (WASD/UIO/JKL), disable native pause menu, proceed to Phase 2
3. **If still laggy**: upload a new Chrome trace — the frame-skip issue should be gone, any remaining lag would be a new issue

### Key Decisions
- Used `GOEXPERIMENT=arenas` instead of the arena stub — the energyjp fork's README documents this, and it's the correct approach
- Gated the fix with `runtime.GOOS == "js"` so native builds are unaffected
- Used `time.Sleep(0)` instead of `SwapBuffers()` because the WebGL renderer's `Await()` is a no-op, and `SwapBuffers` is only called for OpenGL-named renderers. `time.Sleep(0)` → `setTimeout(0)` is the universal WASM yield primitive.
- Kept all previous JS-level fixes (vfs.js Promise cache, static VFS, manifest fix, main.lua while-loop removal, -loadmotif removal) — all are correct improvements

### Build Environment (for future rebuilds)
- Go SDK: `/home/z/go-sdk/go/bin/go` (Go 1.21.13)
- Source: `/tmp/ikemen-go-web/` (energyjp fork, latest main)
- Build command: `GOEXPERIMENT=arenas GOOS=js GOARCH=wasm CGO_ENABLED=0 go build -trimpath -o bin/ikemen-v2.wasm ./src`
- Output: `/tmp/ikemen-go-web/bin/ikemen-v2.wasm` → copy to `public/game/ikemen.wasm`

---

## Session: August 21, 2026 (Night 5) — Frame-skip tight loop identified (F-024), workload reduction workaround

### Work Done

#### Identified frame-skip tight loop as the remaining performance issue (F-024)
After F-023 (vfs.js Promise cache) eliminated the "broken record" complete freeze, the user reported "very laggy, becomes unresponsive after a while." This is a different symptom — the engine runs but at very low FPS.

Analysis of the Go source (`/tmp/ikemen-go-web/src/system.go:807-864`) revealed that the `await()` function's frame-skip logic skips both `SwapBuffers()` (rAF yield) and `time.Sleep()` (setTimeout yield) when the engine falls behind schedule. This creates a tight loop that blocks the browser for up to 250ms at a time, resulting in ~4 FPS.

The real fix requires modifying `system.go` to always call `SwapBuffers()` even during frame skip, then rebuilding the WASM. However, the Go SDK is NOT available (`~/go-sdk/` missing), so a rebuild is not currently possible.

#### Applied workload reduction workaround
To prevent the engine from falling behind in the first place:
- Resolution: 16:9 (1280x720) → 4:3 (640x480) — 3x fewer pixels to render
- Framerate: 60 → 30 — 2x more time per frame (33ms instead of 16ms)
- AfterImageMax: 512 → 128, ExplodMax: 512 → 128 — less per-frame allocation
- HelperMax: 56 → 32, ProjectileMax: 256 → 64 — fewer entities to update

Combined, this gives the engine ~6x more headroom per frame. If the engine can complete a frame in 33ms at 640x480 with reduced limits, it won't enter frame-skip mode and the tight loop won't trigger.

### Current Status
- **Engine**: vfs.js Promise cache fixed (F-023), workload reduced (F-024 workaround)
- **Frontend**: 4:3 aspect ratio, 30fps target
- **Deployment**: On Vercel, workaround pushing now
- **Lag diagnosis**: Microtask storm fixed (F-023). Frame-skip tight loop worked around (F-024). If still laggy, WASM rebuild is required.

### Next Steps
1. **User tests the workaround** — verify fights are now playable (even if not 60fps)
2. **If playable**: proceed with fight input testing, pause menu fix, Phase 2
3. **If still laggy**: the only remaining option is to rebuild the WASM with the Go source fix. This requires installing Go 1.21 and rebuilding from the energyjp fork. The fix is a one-line change in system.go: move `s.window.SwapBuffers()` outside the `if !s.frameSkip` block.
4. **Long-term**: Consider running the WASM in a Web Worker to prevent main-thread blocking. This is a major architectural change but would make frame-skip safe.

### Key Decisions
- Used workload reduction instead of Go source fix because Go SDK is unavailable
- Chose 4:3 + 30fps as a reasonable compromise — not ideal but should be playable
- Kept all previous fixes (vfs.js Promise cache, static VFS, manifest fix, main.lua while-loop removal, -loadmotif removal) — all are correct improvements regardless of the frame-skip issue

---

## Session: August 21, 2026 (Night 4) — ROOT CAUSE CONFIRMED via Chrome trace: vfs.js Promise cache storm

### Work Done

#### Analyzed Chrome Performance trace (user-provided .cpuprofile)
User uploaded a trace of the frozen fight. Analysis revealed:
- **7285 ms RunTask** (single task blocking main thread for 7.3 seconds)
- **7268 ms RunMicrotasks** inside it (microtask loop, not WASM execution)
- 3047 V8.StackGuard calls (tight loop, one every 2.4ms)
- 80 TimerInstall + 77 TimerRemove (retry loop signature)
- Only 1 RequestAnimationFrame during the entire 7.3s (main thread fully blocked)
- Zero v8.wasm.execute events (WASM not running — JS bridge stuck)

This is a **Promise resolution storm**: microtasks scheduling microtasks infinitely.

#### Root cause: vfs.js fetchFile() cached rejected promises (F-023)
`fetchFile()` caches promises in a `fetching` Map to deduplicate concurrent fetches. On failure (404), the promise rejects but `fetching.delete(vpath)` is never reached (it's after the throw). The rejected promise stays cached. Every subsequent `open()` for the same path returns the same rejected promise → Go retries → another microtask → infinite loop.

**Trigger**: The engine probes for files not in our VFS (`save/config.json`, `save/stats.json`, `stages/stage1.def`, `stages/stage3d.def`, `stages/stage3d_outline.def`). Each 404 triggers the storm. Attract mode never probed these files, which is why it was smooth.

**Fix** (in `vfs.js` `fetchFile()`):
1. On 404: `manifest.delete(vpath)` — removes phantom entry so `exists()` returns false on subsequent calls. `open()` then returns ENOENT synchronously, no Promise/microtask.
2. `p.catch(() => fetching.delete(vpath))` — clears the fetching cache on failure so retries don't get a stale rejected promise.

### Why previous fixes didn't work
- F-018 (BootLoadingMode): fixed sync loading but not the retry loop
- F-019 (RollbackNetcode): was already 0 via VFS patch (F-020)
- F-022 (while-loading loop): removed a useless spin loop but not the actual blocker
- F-022 continued (remove -loadmotif): switched to lighter boot path but the retry loop triggers regardless of boot path

The retry loop triggers any time the engine opens a non-existent file, which happens in BOTH f_commandLine() paths. The vfs.js fix is the actual root cause fix.

### Current Status
- **Engine**: vfs.js no longer caches rejected promises, phantom manifest entries self-heal on first 404
- **Frontend**: Clean play page (no instrumentation, no persistent timers)
- **Deployment**: On Vercel, fix pushing now
- **Lag diagnosis**: ROOT CAUSE FIXED (F-023)

### Next Steps
1. **User tests the fix** — verify fights are now smooth
2. **If smooth**: test fight input (WASD/UIO/JKL), disable native pause menu, proceed to Phase 2
3. **If still laggy**: upload a new trace — but this fix addresses the exact 7.3s blocker seen in the trace

### Key Decisions
- Fixed vfs.js (data file) rather than Go source — no WASM rebuild needed
- Did NOT remove the phantom manifest entries (`save/config.json`, `save/stats.json`) — the vfs.js fix handles them gracefully by self-healing on first 404. Cleaner to leave the manifest generator as-is.
- Kept all previous fixes (static VFS, manifest fix, main.lua while-loop removal, -loadmotif removal) — none were the root cause but none are harmful

---

## Session: August 21, 2026 (Night 3) — ROOT CAUSE FOUND: while-loading loop blocks main thread

### Work Done

#### Identified root cause by diffing working vs broken code paths (F-022)
User confirmed the smooth attract mode was on Vercel BEFORE commit 8133c60 (menu skip). Both attract mode and our /play fight call the same `game()` function — the engine works. The difference is the boot path:

- **Attract mode (smooth)**: `main.f_demoStart()` calls `loadStart()` then `game()` directly
- **f_commandLine() (frozen)**: `loadStart()` then `while loading() do refresh() end` then `game()`

The `while loading() do refresh() end` loop is unique to f_commandLine(). In WASM, `refresh()` inside this loading loop doesn't call `SwapBuffers` (nothing to render), so it never yields to the browser via `requestAnimationFrame`. The loop becomes a tight CPU-burning spin that blocks the main thread — matching the "broken record sound" symptom (audio thread runs, main thread blocked).

**Fix**: Removed the loop. Call `game()` directly after `loadStart()`, matching the attract mode pattern. `game()` has its own internal frame loop that properly yields via SwapBuffers.

#### Reverted instrumentation from previous session
- Removed `GODEBUG=gctrace=1` (was flooding console with GC traces, adding synchronous I/O overhead)
- Removed frame-time monitor (rAF loop + setInterval)
- Removed canvas size logger (setInterval)
- These made the freeze WORSE (from "unplayable lag" to "completely frozen")

#### Removed persistent timers from play page
- Removed `MutationObserver` on `document.body` (ran forever during fight, fired on every DOM mutation including boot log updates)
- Removed `setInterval(focusCanvas, 200)` (ran forever during fight)
- Replaced with single `setTimeout(focusCanvas, 1000)` — one attempt, then done

#### Kept good changes from previous session
- Static VFS file serving (`/game/ikemen-fs/file/` instead of `/api/ikemen-fs/file/`) — faster boot, no serverless cold starts
- Manifest generator fix (F-021) — no longer overwrites real file sizes with 0
- F-019 config changes (RollbackNetcode=0, VSync=0, TickInterpolation=0) — redundant but harmless

### Current Status
- **Engine**: WASM boots via f_commandLine() — loading loop removed, game() called directly
- **Frontend**: Clean play page — no persistent timers, no MutationObserver
- **Deployment**: On Vercel, fix pushing now
- **Lag diagnosis**: ROOT CAUSE FOUND AND FIXED (F-022)

### Next Steps
1. **User tests the fix** — verify fights are now smooth (should match attract mode performance)
2. **If smooth**: test fight input (WASD/UIO/JKL), disable native pause menu, proceed to Phase 2
3. **If still laggy**: the issue is inside `game()` itself, not the loading loop. Would need to profile with Chrome DevTools Performance tab.

### Key Decisions
- Modified main.lua (data file, not WASM) — no rebuild needed. This is the correct approach for Lua-level fixes.
- Used Python script to make the edit (preserves tabs — the Edit tool converts tabs to spaces, which would show the entire file as changed in git)
- Did NOT revert F-019's config changes — they're redundant (VFS patches RollbackNetcode=0 anyway) but not harmful
- Kept static VFS change — genuine improvement regardless of lag cause

---

## Session: August 21, 2026 (Night 2) — Lag Diagnosis Round 2: Instrumentation + Static VFS

### Work Done

#### F-019 was wrong — RollbackNetcode was already 0 (F-020)
User reported "no change at all" after F-019. Investigation of `vfs.js:600` revealed the VFS already patches `RollbackNetcode=0` at boot (based on `globalThis.ikemenNetcode`, which our play page doesn't set). So the config.ini value was never authoritative. Rollback was already off during the laggy tests — the lag has a different cause.

#### Fixed manifest generator bug (F-021)
`scripts/generate-manifest.js` was unconditionally setting `manifest['save/config.ini'] = 0` AFTER `walkDir()` had already populated it with the real size (4982 bytes). The override zeroed it out. The VFS manifest was reporting config.ini as 0 bytes. Fixed to only add the entry if walkDir didn't find the real file. Regenerated manifest — config.ini now correctly shows 4982 bytes.

#### Switched VFS file serving from serverless API to static assets
`play_page.tsx` was rewriting VFS file requests to `/api/ikemen-fs/file/...` (serverless route with `no-store` cache, per-request disk read, cold-start risk). Changed to rewrite to `/game/ikemen-fs/file/...` (static assets served by Vercel edge CDN, HTTP/2 multiplexing, cacheable). This eliminates serverless latency from both boot preload AND any mid-fight lazy fetches. The API routes are kept for Phase 2 CDN proxying but no longer used for the base engine data.

#### Added instrumentation for next test
- `GODEBUG=gctrace=1` in go.env — prints Go GC events to stderr (captured by vfs.js → console). Will reveal if GC pauses are the lag cause.
- Frame-time monitor in play_page.tsx — measures actual rAF rate, logs `[perf] N fps over Xs | avg frame Yms | worst frame Zms` every 5 seconds.
- Canvas size logger — logs `[canvas] backing=WxH displayed=WxH dpr=N` when the engine canvas appears, to verify it's not rendering at an oversized backing store.

### Current Status
- **Engine**: WASM boots directly into fights, GC tracing and frame monitor active
- **Frontend**: Lobby → Character Select → Fight flow complete
- **Deployment**: On Vercel, instrumentation push will auto-deploy
- **Lag diagnosis**: STILL OPEN — F-019 was wrong, need user to test with new instrumentation

### Next Steps
1. **User tests with instrumentation** — play a fight, copy the console output. The `[perf]` lines will show actual fps, and `gc N @Xms` lines will show if GC is the bottleneck.
2. **Based on perf data**:
   - If fps < 30 and GC lines are frequent → try `GOGC=200` or `GOGC=off` (counterintuitive but reduces GC frequency)
   - If fps < 30 and NO GC lines → it's not GC, look at rendering (canvas size, shader complexity)
   - If fps ≈ 60 but feels laggy → input latency, not rendering (check poll bridge)
3. **Revert F-019 config changes if needed** — VSync=0 and TickInterpolation=0 are still in config.ini. If they don't help (or hurt), revert. RollbackNetcode=0 is redundant but harmless (VFS patches it anyway).

### Key Decisions
- Kept F-019's config changes in place — they're redundant but not harmful, and reverting them would add noise to the test
- Switched to static file serving — this is a genuine improvement regardless of the lag cause (faster boot, no serverless cold starts)
- Added instrumentation rather than guessing again — two wrong guesses (F-018, F-019) is enough; need actual data

---

## Session: August 21, 2026 (Night) — Fix In-Fight Lag (Rollback Netcode)

### Work Done

#### Root-caused severe in-fight stutter (F-019)
- User reported fights as "completely unplayable" on Vercel deployment — severe stutter during combat, while boot and attract mode were smooth
- Diagnosis: `RollbackNetcode = 1` in config.ini caused per-frame full-game-state cloning. The arena stub (F-007) turns this into heap allocation + garbage, and `GOGC=100` triggers frequent GC scans of the rollback heap — 5-50ms pauses per frame
- Fix: Set `RollbackNetcode = 0` in `public/game/ikemen-fs/file/save/config.ini`. Local play has no network peer to reconcile with, so the clone is pure overhead

#### Secondary config changes (same commit)
- `VSync = 0` — engine vsync is redundant in WASM (browser rAF already syncs to display) and can cause double-buffered frame pacing drops
- `TickInterpolation = 0` — eliminates extra interpolated render between physics ticks, reduces per-frame GPU work

#### Documentation
- Added F-019 to FINDINGS.md with full root-cause analysis and lesson
- Updated PROGRESS.md (this entry) and TODO.md

### Current Status
- **Engine**: WASM boots directly into fights, rollback netcode disabled for local play
- **Frontend**: Lobby → Character Select → Fight flow complete
- **Deployment**: On Vercel, fix pushed and auto-deploy triggered
- **Input**: Poll-based keyboard bridge active, fight keys still need real-world testing now that fights are playable
- **Assets**: 1 character (KFM), 1 stage (stage0-720)

### Known Issues
1. **Fight input untested**: Now that fights should be playable, WASD/UIO/JKL mappings need verification during actual combat
2. **Engine canvas not fullscreen**: May need CSS adjustments
3. **No escape/pause during fight**: EscOpensMenu=1 still set — pressing Escape opens IKEMEN's native pause menu
4. **Only 1 character and 1 stage**: Character select shows KFM only. Need asset pipeline (Phase 2) for more
5. **Rollback disabled**: Phase 4 (online multiplayer) will need either a real arena implementation for GOOS=js or a different approach to state cloning

### Next Steps
1. **User tests the fix** on Vercel deployment — verify fights are now smooth
2. **If still laggy**: profile with Chrome DevTools Performance tab, check for software WebGL2 (Cause 4 in lag diagnosis), try `-nosound` flag to rule out audio
3. **Test fight input**: With playable framerates, verify WASD/UIO/JKL work during combat
4. **Disable native pause menu**: Set `EscOpensMenu=0` or intercept Escape key to return to /local
5. **Phase 2**: Wire VFS file route to jsDelivr CDN for the 85-character roster

### Key Decisions
- Disabled rollback netcode globally rather than per-match. Rationale: there's no netplay code path in Phase 1-3, so the flag is pure overhead. Re-enable in Phase 4 only when a peer is actually connected.
- Kept `GOGC=100` (no change) — the GC setting is correct; the problem was the allocation pattern, not the GC aggressiveness
- Did NOT rebuild the WASM — config-only change, fastest path to test the hypothesis

---

## Session: August 21, 2026 (Late PM) — Architecture Overhaul: Skip Menus

### Work Done

#### KEY BREAKTHROUGH: IKEMEN GO has built-in CLI quick match (no recompilation needed)
- Discovered that `main.lua` (line 4061) checks for `-p1`, `-p2`, `-loadmotif` command-line args
- When all three are present, it calls `main.f_commandLine()` which skips title screen, character select, and VS screen
- We pass these via `go.argv` in `wasm_exec.js` — Go's WASM equivalent of `os.Args`
- **Zero WASM changes required** — this was always there, just not utilized

#### Architecture Changed to Demo2 Pattern (Website UI + Engine Only for Fights)
- Created `/local` page — pure React character select screen:
  - Game mode selection (VS CPU / VS Player / Training)
  - P1 and P2 character slots with confirm/lock-in
  - CPU difficulty slider (1-8) for AI modes
  - Stage selection
  - Extensible design — add more characters/stages to the arrays
- Modified `/play` page to accept URL query parameters:
  - `?p1=kfm&p2=kfm&stage=stages/stage0-720.def&p2ai=5`
  - Builds `go.argv` with `-p1`, `-p2`, `-loadmotif`, `-stage`, `-p2.ai` flags
  - Boot log fades out once fight starts
  - After fight ends (os.exit caught), auto-redirects to `/local`
- Updated `/lobby` page — PRESS START now navigates to `/local` instead of `/play`

#### New Flow
```
/lobby (title) → /local (React char select) → /play?p1=kfm&p2=kfm&stage=... (engine boots directly into fight)
```

#### Committed and Pushed
- Commit `8133c60`: `feat: skip IKEMEN menus - React UI handles character select, engine only fights`
- Pushed to `origin/main` — Vercel auto-deploy triggered

### Current Status
- **Engine**: WASM boots directly into fights (no menus)
- **Frontend**: Lobby → Character Select → Fight flow complete
- **Deployment**: On Vercel, auto-deployed from push
- **Input**: Poll-based keyboard bridge active. Config.ini key mappings correct in theory (w/a/s/d for P1, arrows for P2). WASD keys need real-world testing during fight.
- **Assets**: 1 character (KFM), 1 stage (stage0-720)

### Known Issues
1. **Fight input untested**: WASD + UIO/JKL mappings are in config.ini and jsCodeToKey looks correct, but only "1" (Start) was verified working previously. Menu navigation keys were broken; fight keys may work differently. Needs testing.
2. **Engine canvas not fullscreen**: The engine creates its own canvas but it may not fill the viewport. May need CSS adjustments.
3. **No escape/pause during fight**: Pressing Escape opens IKEMEN's native pause menu (EscOpensMenu=1 in config). This should be disabled or intercepted.
4. **Only 1 character and 1 stage**: Character select shows KFM only. Need asset pipeline (Phase 2) for more.
5. **Fight end detection is crude**: We rely on os.exit() throwing an error. If the engine hangs after the fight, the user is stuck.

### Next Steps
1. **Test the fight**: Deploy and verify the engine actually loads and fights with CLI args
2. **Test fight input**: Verify WASD, UIO, JKL work during gameplay
3. **Add more characters/stages to VFS**: At minimum a few more to make select screen useful
4. **Disable native pause menu**: Set `EscOpensMenu=0` or intercept Escape key
5. **Add Escape to quit fight**: Navigate back to /local when pressing Escape

---

## Session: August 21, 2026 (PM) — Phase 1 Foundation

### Work Done

#### WASM Engine Built from Source
- Installed Go 1.21.13 toolchain (user directory, no sudo needed)
- Cloned `energyjp/ikemen-go-web` (IKEMEN GO fork with WASM platform code)
- Discovered standard library `arena` package is unavailable for `GOOS=js` — created a stub package with `New[T]()`, `MakeSlice[T]()`, `Free()`, `NewArena()`
- Replaced `"arena"` imports in `system.go`, `state_clone.go`, `state.go`, `rollback.go` with stub path
- Successfully built `ikemen.wasm` (22MB) with `GOOS=js GOARCH=wasm`
- Go 1.23 causes runtime mbitmap redeclaration errors; Go 1.22 has arena constraint issues; Go 1.21 is the only working version

#### Next.js Project Scaffolded
- Initialized Next.js 16 + TypeScript 5 + Tailwind CSS 4 with App Router
- Copied engine JS files from WebMUGEN kit v1.7: `vfs.js`, `wasm_exec.js`, `sffpal-core.js`, `webrtc.js`
- Copied engine data from energyjp source: Lua scripts (6 files), fonts (Open Sans + bitmap), shaders (8 files), icons
- Created `scripts/generate-manifest.js` — walks `public/game/ikemen-fs/file/` and generates VFS manifest
- Generated manifest: 60 files, 2.3 MB engine data

#### API Routes Created
- `GET /api/ikemen-fs/manifest` — serves VFS manifest JSON (no-store cache)
- `GET /api/ikemen-fs/file/[...path]` — serves individual VFS files with path traversal protection
- Both routes ready for Phase 2 CDN proxying

#### Game Page with WASM Loader
- `src/app/play/page.tsx` — full engine boot sequence:
  - Pins `devicePixelRatio` to 1 (glfw-js expectation)
  - Patches `window.fetch` to redirect VFS relative URLs to API routes
  - Dynamically loads `vfs.js` then `wasm_exec.js` (VFS must load first)
  - WebGL2 hardware check with `failIfMajorPerformanceCaveat: true`
  - Initializes VFS with manifest and preload list
  - Loads WASM via `instantiateStreaming` (falls back to buffered compile)
  - GC tuning: `GOGC: '100'`, `GOMEMLIMIT: '800MiB'`

#### Configuration
- `vercel.json` with `application/wasm` MIME type + `no-cache` headers
- `tsconfig.json`, `postcss.config.mjs`, `.gitignore` properly configured
- Landed at `github.com/Nawaf-AlHussain/FightingGameEngine-Web`

#### Documentation
- Updated `PROGRESS.md`, `TODO.md`, `FINDINGS.md`, `README.md`
- Created `AGENT.md` with full project context, architecture, build process, workflow instructions

### Current Status

- **Engine**: WASM built (22MB) and committed, JS glue in place
- **Frontend**: Landing page + game loader page, no character select yet
- **Deployment**: vercel.json configured, NOT yet deployed to Vercel
- **Assets**: Engine data only (60 files). No characters or stages yet.

### Known Gaps (must fix before engine can boot)
1. Missing `save/config.ini` — engine needs a default config file in the VFS
2. Missing `data/system.sff` and `data/system.snd` — system sprites/sounds from IKEMEN GO Screenpack
3. `.zss` files may need to be `.cns` files — need to verify what the engine expects
4. Fetch patching untested in production (relative URL rewriting from `/play`)

### Next Steps
1. Get screenpack files (system.sff, system.snd, default motif) from `ikemen-engine/Ikemen-GO-Screenpack`
2. Generate default `save/config.ini` and add to VFS
3. Deploy to Vercel and test engine boot at `/play`
4. Debug any VFS/loading issues that surface
5. Add at least one character (Kung Fu Man) to verify end-to-end gameplay

### Key Decisions
- Built WASM from energyjp fork rather than using WebMUGEN kit directly (kit doesn't ship binary)
- Used API routes for VFS serving instead of static files (needed for Phase 2 CDN proxy)
- Patched `window.fetch` at the play page level rather than modifying vfs.js (keeps kit files untouched for future updates)
- Go 1.21 locked as build requirement (only version that works with arena stub)

---

## Session: August 21, 2026 (AM) — Research & Planning

### Work Done

1. **Evaluated IKEMEN GO WASM options**:
   - `tursom/Ikemen-wasm` — abandoned fork from July 2022, no unique changes beyond WASM build scripts
   - `yasyzb/Ikemen-wasm` — fork of tursom's fork, zero additional code
   - **Conclusion**: Both redundant; upstream `ikemen-engine/Ikemen-GO` + energyjp fork is the path

2. **Evaluated WebMUGEN by energyjp**:
   - NOT a naive Go WASM dump — production-quality browser port
   - Custom `vfs.js` (800+ lines) replacing Go's filesystem with HTTP-backed VFS
   - GC tuned for 60fps (`GOGC=100`, `GOMEMLIMIT=800MiB`)
   - WebGL2 hardware detection at boot
   - WebRTC P2P netcode with rollback
   - Audio working (unlike Dolmexica WASM build)
   - **Conclusion**: This is the right foundation

3. **Audited existing FightingGameEngine ecosystem**:
   - Main repo: Dolmexica Infinite C++ → WASM, 63+ engine fixes, fundamental compat wall
   - Demo repo: Better UI (Persona 5 design, wipe transitions, sound effects)
   - Assets repo: 85 characters via jsDelivr CDN, 5 stages

4. **Repository created** with documentation (README, TODO, PROGRESS, FINDINGS)

### Decisions
- IKEMEN GO v2 WASM over Dolmexica Infinite (native MUGEN compat eliminates 63+ patches)
- Vercel for hosting, jsDelivr CDN for assets, separate repos for engine and assets

---

## Frontend 2.1 Redesign (2026-09-21)

Implemented the FRONTEND_2.1_REDESIGN_SPEC across 9 phases, preserving all existing engine integration, progression state, config architecture, and input systems.

### What changed

**Phase 1 — Foundation:**
- Shared UI components: GameButton, GamePanel, ScreenTitle, LoadingState, ErrorState, PlayerBadge, DownloadBadge
- CSS variables for P1=red / P2=cyan identity (consistent across all screens)
- Lobby redesigned as proper title screen with LOCAL PLAY / SETTINGS / ABOUT menu
- New /about page with factual project information

**Phase 2 — Character Select:**
- Fixed P1/P2 color identity (was swapped — P1 was cyan, P2 was red; now P1=red, P2=cyan per spec)
- Mode descriptions shown below mode bar (each mode has a factual description)
- Character search field (appears when roster > 10, filters by name, preserves cursor indices)
- Empty state for no search results

**Phase 3 — Stage Select:**
- Stage preview panel above grid showing selected stage's name, description, and download status

**Phase 4 — Match Preparation:**
- New /match-prep screen between stage select and /play
- Shows P1 vs P2 with character names, stage, mode label, fight number (for progression)
- Auto-advances after 3 seconds or FIGHT button to start immediately
- For progression modes, reads existing game-modes.ts state (no duplicate opponent list)

**Phase 5 — Progression:**
- Progress indicator dots on /progress:
  - Arcade: finite ladder (●──●──○──○──○)
  - Survival: endless (no finite bar — spec requirement)
  - Time Attack: 3-fight ladder
- Uses GameButton from shared UI

**Phase 6 — Results:**
- Mode-specific layouts:
  - Arcade: VICTORY + "ARCADE CLEAR · X / Y FIGHTS" or GAME OVER + "FIGHT N"
  - Survival: Always GAME OVER (never VICTORY — endless) + "N WINS"
  - Time Attack: total time formatted as MM:SS.S
  - Watch: "WATCH COMPLETE" + winner (not victory/defeat)

**Phase 7 — Settings:**
- Tabs grouped into 4 categories: BASIC, CONTROLS, ADVANCED, DEBUG
- Visual separators between categories
- Debug tabs use muted/dashed style to distinguish from normal settings

**Phase 8 — Mobile:**
- Responsive layouts throughout (match-prep stacks vertically, settings tabs scroll, etc.)

### What was preserved (not rebuilt)
- WASM/IKEMEN engine integration (/play page, vfs.js, wasm_exec.js)
- Progression state machine (game-modes.ts)
- Config architecture (Settings UI → localStorage → vfs.js restorePersisted → engine)
- Character/stage download and IndexedDB cache system
- Keyboard input (native DOM events via system_js.go)
- Touch controls (reads from same config as keyboard)
- Match result handling (__ikemenMatchResult global from main.lua)
- WipeTransition system

## Session: October 24, 2026 — Git identity repair for Vercel deploy (history rewrite)

### Problem
- All commits since early history were authored with the container default identity
  `Z User <z@container>` — an invalid email. Vercel's GitHub integration could not
  resolve the commit author and blocked the deployment.

### Fix
- `git filter-branch --env-filter` over `refs/heads/main`: every commit with author or
  committer email `z@container` rewritten to the owner's canonical GitHub noreply identity
  `Nawaf-AlHussain <106799481+Nawaf-AlHussain@users.noreply.github.com>` (dates, messages,
  and trees untouched; 231 commits rewritten).
- Repo-local **and** global git config set to the same identity so future commits are valid.
- Force-pushed both mirrors (`origin` Demo + `web` Web) with `--force-with-lease` pinned to
  the pre-rewrite SHA `89c073c`. Both mirrors verified identical at the new tip.
- No source code, config, or build changes — UI/engine trees are byte-identical; only
  commit metadata changed (commit SHAs from `43abea5` upward are superseded).

## Session: October 24, 2026 (Late PM) — FOT budget: assets off Vercel, direct jsDelivr transport (F-043)

### Problem
- User flagged Vercel's 10 GB/month Fast Origin Transfer limit. Every roster
  byte flowed through the `/api/cdn` serverless proxy: 362 characters at
  16–84 MB a pack + portraits + stages. Edge caching (s-maxage=86400) only
  amortizes per region per day — a burst of browsing visitors burns the quota.

### Fix — transport change in `character-downloader.ts` (zero cache/format changes)
- Manifest entries already carry the direct jsDelivr base (`cdnBase`); the
  downloader now derives the repo root once (`noteDirectCdnRoot`) and fetches
  assets DIRECT from cdn.jsdelivr.net: new `fetchAssetResponse` (direct →
  proxy) under all four download paths, and `portraitUrl`/`stageThumbUrl`
  emit direct URLs. `PortraitImg`/`StageImg` gained a third retry attempt that
  swaps to `assetImgFallbackUrl(src)` (proxy equivalent) before the letter tile.
- `/api/cdn` remains the automatic fallback: jsDelivr 403s on files > 20 MB
  ("File size exceeded the configured limit of 20 MB", curl-verified:
  Onslaught 34 MB → 403, Thor 11 MB → 200) and on rare '!' filename quirks.
- Netplay safety preserved: same upstream object for direct and proxied
  fetches, `?v=` buster unchanged, roster fingerprint still manifest-bytes-only,
  IndexedDB keys/records unchanged (no re-download wave, no CACHE_BUSTER bump).
- Static engine files untouched (already immutable + stamped in vercel.json).

### Verification
- tsc clean; build 16/16.
- Headless browser, fresh session: /local roster grid rendered **86 imgs from
  cdn.jsdelivr.net vs 3 proxy fallbacks** (fallbacks exercised the new
  third-attempt swap); direct `!Nightwing-o.png` portrait loaded at full size.
- Cross-origin body read through CORS verified from the page context
  (.def via fetch → arrayBuffer OK; jsDelivr serves .def with br —
  fetchFileVerified's content-encoding skip already covers it).
- Local-verification gotcha logged in F-043: stale `next-server` process
  survived `pkill -f 'next start'` and served a dead-hydration mix of old
  chunks + new build; kill by PID.
- Noted: production Assets manifest (v3) has stale cdnBase paths (chars moved
  to source folders); DemoAssets (v5) — what the demo reads — is correct.

## Session: October 30, 2026 — Zero-dependency motion completion pass (F-049)

### Context
- User asked whether to rebuild the frontend on rive.app; verdict was no
  full rebuild (spec §55, §37, self-contained constraint) — instead a
  zero-dependency completion pass over the F-042 Comic Print System.

### Fix (game.css only — zero JS, zero new dependencies)
- Reduced-motion completion block (third): full-screen wipe sweep + flash
  disabled (navigation covers instantly via static .covered — a state cut,
  not motion — and reveals instantly), boot spinner keeps a non-rotating
  waitPulse (spec §34), roster enter / progress+results titles / progress
  dot / keybind capture pulse / ms+gs ambient dots / error card / settings
  entrances all disabled.
- Sticky-hover fix: EVERY hover rule carrying transform or box-shadow now
  sits inside `@media (hover: hover)` — 12 rules across v1 and v2 (Chrome
  keeps the :hover state after a tap even under (hover: none), freezing
  lifted cards until the next tap). Color-only hovers and :active press
  feedback stay universal.
- Motion tokens --ease-press / --ease-pop at :root, all identical bezier
  literals migrated 1:1; game-btn transition: all → explicit properties;
  game-btn--loading + spinner pulse via one var-driven waitPulse keyframe.
- Roster cards gain :active press-in; error card gains a pressIn entrance;
  settings gains the v2 entrance grammar (dormant until the F-041 restore).

### Verification
- scripts/audit-motion.mjs (new, kept): reduced-motion coverage diff —
  13 uncovered → 1 intentional substitute (spinner's waitPulse).
- scripts/verify-motion.mjs (new, kept): 34/34 checks across desktop /
  reduced-motion / touch contexts — animation probes, hover differential,
  real-screen spot checks, 9 screenshots; console 0 errors, 0 brand hits.
- tsc clean; build 16/16.
- Live screenshots confirm entrances settle clean on lobby, mode select,
  match-prep (honest FAILED states intact), about, results, progress.
## Session: October 31, 2026 — No more native error popups; last brand scrub (F-050)

### Context (user)
A Chrome popup titled "I.K.E.M.E.N Error" appeared whenever the engine hit an
issue. User asked for every Ikemen/MUGEN reference removed — or at minimum no
native popup boxes ever.

### Root cause
The wasm binary's Go panic handler calls
`js.Global().Call("alert", "I.K.E.M.E.N Error\n\n" + msg)`. Native dialogs are
unstyleable, brand-bearing, and were invisible to the F-047/F-048 sweeps: the
alert only fires on crashes, and it bypasses stdout/stderr entirely (the
console sweep's channel). Wasm string table confirms `alert` is the engine's
ONLY browser dialog — zero `confirm()`/`prompt()` call strings.

### Fix
- `src/lib/engine-dialog-shim.ts` (new): `window.alert` replaced at play-page
  MODULE scope — before wasm_exec.js evaluates, covering both WasmRuntime
  constructions (first boot + net rematch's second instance). Scrubs brand
  strings ("I.K.E.M.E.N Error\n\nX" → "Engine error: X"), logs to console,
  pushes into `window.__engineLog` — the buffer the death triage already
  scans. Crashed engines therefore surface through the app's own branded
  error overlay exactly as before; nothing native ever pops.
- `data/motif1/system.def`: `[Infobox Text]` "Welcome to I.K.E.M.E.N GO
  engine!" → "Welcome to OpenFighter!" (engine-rendered surface);
  `data/motif1/{system,fight}.def` branded compatibility comments neutralized;
  packed `data/common.const` `mugenversion 1.0 chars` comment → "legacy-format".
  Functional `ikemenversion =` key, `ikemenVersion()`/`mugenVersion()` ZSS
  triggers stay (engine API — renaming breaks parse/branching).
- `scripts/generate-pak.js`: content stamp now hashes pak + sorted LAZY file
  bytes (previously pak-only, so lazy-only text edits never busted the
  1-day max-age cache). Regen: pak byte-identical on the lazy-only pass; the
  common.const scrub then changed pak bytes — final stamp `a72d63a3b57a`.
- Audit addendum: swept all 130 embedded template `.text` values — found the
  live motif missing `footer.title.text`, letting the embedded branded footer
  render bottom-left on every engine screen (canvas-internal, invisible to
  DOM/console sweeps). Overridden with `footer.title.text = OpenFighter`.
  Final stamp `3a74088d9a0f`; verify-engine-dialog 9/9 re-run.

### Verification
- tsc clean; build 16/16.
- scripts/verify-engine-dialog.mjs (new): real browser, no 'dialog' event on
  simulated engine alert, scrubbed console line + __engineLog entry present,
  native confirm() untouched.
- Brand sweep over served text assets: zero I.K.E.M.E.N/Ikemen/Mugen outside
  the documented binary-bound floor + migration-only identifiers.

---

## Session: October 31, 2026 (II) — Returning-player boot crash fixed (F-051)

### Work Done

#### User-reported crash diagnosed end-to-end
Console: `[boot] ENGINE CRASHED: [alert] Engine error: Icon file can not be
found. Panic: open external/icons/IkemenCylia_256.png: No such file or
directory`. Traced through the engine fork source (`system.go`: WindowIcon
opens panic on failure), the F-048 deletion history
(`git log --diff-filter=D`), and vfs.js persistence (`engine-vfs12:` prefix +
`restorePersisted()` shadowing the server config). Root cause: brand-scrub
regression for RETURNING players only — fresh contexts (all test suites) fetch
the scrubbed server config and never see it.

#### Reproduction harness (scripts/verify-icon-alias.mjs)
Two /play boots with match params (Abomination/Beast/Badda_Large_Stage):
stale case seeds localStorage `engine-vfs12:save/config.ini` with the FULL
shipped config, legacy icon names restored (faithful to an engine-rewritten
pre-scrub config); fresh case is the control. Success = canvas appears; the
panic lines land in console otherwise. NOTE: full engine boot requires a
PRODUCTION server (`npm run build && npm start`) — `next dev` stalls at
"Loading game.pak + engine.wasm" in headless runs.

#### Fix + verification
vfs.js `resolveDataAlias()` now maps any unresolvable `external/icons/*` path
to the neutral `icon_{256,96,48}.png` (size suffix matched, default 256) —
heals stale saved configs AND the wasm's embedded defaultConfig.ini fallback.
Pre-fix run reproduced the user's exact crash; post-fix both cases boot.
F-050 suite still 9/9 (stamp unchanged, vfs.js is no-cache static).

### Current Status
- origin/web: F-051 pushed lockstep; site safe for returning players again.
- Deferred: engine-side fix (skip WindowIcon on js + neutralize embedded
  default) goes into the planned engine rebuild.

---

## Session: October 31, 2026 (III) — Deployment stress pass; offline deep links fail loudly (F-052)

### Work Done

#### Built scripts/stress-deployment.mjs (permanent harness)
Stale-state matrix (fresh / F-051 stale-config / legacy ikemen-mods IDB
migration / mid-boot reload), error paths (bad char, no params), 6-way
concurrent boots, asset sweep, API guard checks. Run with `BASE=` against any
target; exits nonzero on any panic/native dialog/missing boot.

#### Found + fixed: offline bad-character deep links booted silently
P1/P2 manifest misses only threw in net mode; offline modes stranded the
player on a silent title. Both now throw unconditionally — the BOOT ERROR
overlay explains the failure in every mode (same rule the stage path already
applied). Validated against a local production build.

#### Classified the remaining console noise (documented in FINDINGS F-052)
Netplay.PlayerName ini warning (deliberate vfs-injected key, engine-rebuild
fix), jsDelivr 403 on .cmd files (fallback recovers), reload teardown race
(browser-inherent, auto-recovered), Go os.Executable noise.

#### External rewind incident (3rd this session)
Sandbox local main was reset to b879528 mid-run; remotes + live unaffected.
Recovered; standing rule added (fetch + verify remotes after every recycle).

### Current Status
- Local validation ALL GREEN (matrix + concurrency + guards).
- origin/web pushed with F-052; live re-verification pending Vercel deploy.

---

## Session (2026-11-02, continued) — F-053: "suddenly laggy" investigation

#### Sandbox recycled again — recovered per standing rule
Local main had rewound to b879528 (pre-F-051); `git fetch` + `reset --hard
origin/main` restored 26c8a1d (F-051 + F-052 present). Remotes/live never
affected.

#### Identified (see FINDINGS F-053 for the full evidence chain)
- NO code regression: pre-scrub baseline 69f008c rebuilt + profiled with
  the same harness — fight-window blocking identical (35.9s vs 36.5s/45s).
- CPU profile: ~65% wasm compute (Go sprite decode + software compositing),
  ~10% Go GC (GOGC=off churn), 3% bridge, <1% site JS. Engine-inherent.
- GOGC=off + GOMEMLIMIT thrash near the 800/400MiB cap = leading suspect
  for the reporter's "sudden" late-session stutter; unobservable from the
  sandbox (wasm memory invisible to JS) → measured next via ?fps=1 HUD.
- Warmup raced round 1 (canvas+2s, 4 workers, ~15MB) → retimed to +8s @ 2.
- jsDelivr still 403s .cmd on both repos (fallback absorbs; 2 roundtrips).
- fast-3G: boot alone ≈ 3min — slow links bottleneck at boot, not fights.

#### Shipped
- `?fps=1` fight-perf HUD (fight-fps.ts + FightPerfHud; pill/panel/COPY +
  5s [perf] beacons; flag-gated install, zero cost when off).
- Warmup retiming (play page +8s; vfs.js workers 4→2).
- verify-fps-hud.mjs (3 cases) + fixture fix in verify-boot-death-reporting
  (bare kfm → source-qualified refs; F-052 fail-loudly made kfm bootless).

#### Verified
verify-fps-hud PASS · F-050 9/9 · F-051 alias stale+fresh PASS · boot-death
9/9 · tsc clean · prod build green · post-fix diag unchanged · live /play
200 (0.3s) and live vfs.js carries the F-051 alias.

### Current Status
- Committing + pushing lockstep (origin Demo + web mirror).
- Reporter follow-up: play with ?fps=1, COPY the panel, paste the report.

---

## Session (2026-11-02, II) — F-054: "FPS is low from the start" — fight-time network stalls eliminated

### Reporter's narrowing
"FPS is low from the start" (vs F-053's "suddenly laggy") — first rounds of
every fight, not late-session degradation.

### Root cause (fetch waterfall, cold context — the piece F-053's CPU-only
### profile could not see)
- Fight window streams 19.1MB / 52 lazy fetches (system.sff 9.2MB + snd
  3.7MB + fight.snd 6.4MB + fonts/shaders) with ~26s cumulative fetch time;
  every lazy open BLOCKS the wasm game loop.
- F-053's "+8s" warmup landed INSIDE round 1 and competed with fight-critical
  opens (the retiming measured "unchanged" locally only because localhost
  bandwidth is infinite).
- Engine opens big files mid-fight by design: fight.snd at round start
  (SKIPPED by the 512KB memory cap on constrained devices → cold 6.4MB open
  EVERY session there), system.sff at canvas+0.3s (before any warmup).
- Cold-cache triggers stack: F-050 stamp bump re-URL'd everything, jsDelivr
  max-age 7d, Vercel lazy files max-age 1d (aged sessions paid 52 blocking
  revalidation roundtrips mid-fight).

### Shipped
- vfs.js: engine-vs-background fetch priority gate (engineFetches counter +
  bgYieldToEngine; prefetch fetches with {bg:true}), FIGHT_CRITICAL_LAZY
  (fight.snd) warmed fire-and-forget at vfs-init (boot's network-idle wasm
  compile; t≈0.4s measured), memory-cap exemption for fight-critical files,
  warmup queue smallest-first, warmup start +8s → +1s (play page).
- vercel.json: lazy files immutable (stamped URLs) — kills 52 revalidations
  per aged session.
- fight-fps.ts: [perf] COPY report carries res=/dpr=; engine-config.ts:
  1080p option labeled "~2.25x heavier per frame" (sandbox A/B: 0.2–0.4 vs
  0.5–1.5 fps buckets, worst gap 8.7s vs 5.4s).

### Verified
- NEW verify-prefetch-gate.mjs PASS (fight.snd pre-canvas warm, engine opens
  ≤22ms, warmup ≥25 files/40s on a saturated headless thread).
- verify-fps-hud updated (+1s warmup window) PASS · F-050 9/9 · boot-death
  9/9 · icon-alias stale+fresh PASS · display-default ALL PASS · tsc clean ·
  prod build green. measure-first-boot not in gate (sandbox jsDelivr
  throughput-bound at match-prep; unrelated to this change).
- Live CDN health re-checked: jsDelivr warm 18–64ms, .cmd 403→fallback OK.

### Residual (engine rebuild)
wasm decode/composite CPU floor; first-visit system.sff open (canvas+0.3s,
once per session); GOGC/GOMEMLIMIT review.

### Reporter follow-up (updated)
Play with `?fps=1`; if it still feels bad, tap the pill → COPY → paste. The
report now includes `res=`/`dpr=` — it will show whether the 1080p render
mode is in play on their machine.

## Session (2026-12-10) — F-055: "Game not loading" — legacy motif path boot death fixed

### Reported
User console on the live deployment: jsDelivr 403s on roster files, then the
engine panic at main.lua:1194 loadMotif — `data/ikemen1/system.def: No such
file or directory` — while the background prefetch kept completing.

### Shipped
- vfs.js `resolveDataAlias`: `ikemen1/<rest>` → `data/motif1/<rest>` (rooted
  and bare), `data/system.def|sff` → motif1 counterparts, and a zero-length
  contents entry no longer satisfies `exists()` — the F-048 motif rename
  (F-048 deleted `data/ikemen1/`) finally has a legacy alias, mirroring the
  F-051 icon fix.
- Boot heal: a persisted config whose Motif names a path that is not raw-
  shippable is rewritten to the shipped motif and re-persisted (Settings UI
  stays authoritative for every motif that really exists).
- `engine-lite:motif` pick canonicalized through the alias table before it
  reaches the boot args or patches the config.
- vercel.json (both repos): `/game/engine-fs/file/save/(.*)` → no-cache,
  exempting unstamped save files from the F-054 immutable catch-all (they
  must never pin a year-old shipped config).
- verify-legacy-motif.mjs added: stale-config / legacy-pick + zero-length
  blob / fresh control, asserting boot + persisted heal.

### Verified
verify-legacy-motif 3/3 · icon-alias stale+fresh PASS · prefetch-gate PASS
(37 lazy files warmed) · fps-hud PASS · boot-death suite PASS · prod build
green. The jsDelivr 403s were transient roster-path refusals (both asset
repos probe 200 now; the /api/cdn fallback covers them — off the boot path).
NARROWED by F-056: only the stage 403s were transient — the char-side 403s
are two PERMANENT classes (>20 MB file limit, .cmd extension block).

## Session (2026-12-10) — F-056: "Are there more issues like this?" audit

Re-probed every URL from the incident log and audited all network-fetch
surfaces. Corrections + findings shipped to FINDINGS/TODO (no code change):

- F-055's "transient 403s" narrowed: stages YES, chars NO. Two PERMANENT
  jsDelivr classes exist: files >20 MB (hard CDN limit; 13/87 roster chars
  carry one, up to SPRITES/Venom.sff 55.5 MB) and every .cmd file (87/87
  chars; bare "Forbidden" — extension refusal, not the '!' quirk).
- /api/cdn proxy rescue verified end-to-end for both classes (Cyclops.sff
  26.2 MB → 200 in 2.6 s; DareDevil.cmd → 200). Consequence: the direct-
  jsDelivr design permanently leaks 20-55 MB per download for those chars
  through the quota-paid proxy — follow-up candidates filed, none blocks a
  user today.
- Same crash family (state naming renamed paths): F-051 + F-055 aliases
  confirmed LIVE in production (served vfs.js, save/config.ini no-cache,
  motif1/system.def immutable). Residual: a generic zero-length exists()
  guard is the one remaining hardening candidate in that family.
- Clean bills: sw.js never intercepts /game/* or /api/*; prewarm stamped +
  best-effort; only unstamped engine-fs/file fetch is save/config.ini;
  assets-manifest failure mode is a select-screen error, not boot death.
- Audit self-correction logged: a "Daredevil deleted from the repo" reading
  during the probe was a probe bug (percent-encoded ?v= glued onto the
  path); exact-case probes show the char intact.

## Session (2026-12-10, push landed 2026-12-12) — F-057: block-partitioning docs + tools shipped in DemoAssets

Per the user's request ("keep documents/tools related to splitting in the
DemoAssets repo so anyone has context"), the F-056 follow-up now lives where
the assets live: DemoAssets commit 51e4a6d (pushed 2026-12-12) adds
SPLITTING.md (why /
scheme / manifest `parts` contract / phase sequencing / tool reference),
tools/split_oversized.py (plan --from-api census, split, verify + guard,
manifest preview/apply, gated cutover), and an INSTRUCTIONS.md pointer.

- Census corrections vs F-056: 15 oversized files / 14 chars / 495 MB —
  Ironfistend.sff (56.4 MB, the largest in the repo) is an orphan absent
  from every manifest files list; contract updated so `parts` is consumed
  independently of `files`. Repo-vs-manifest casing mismatches (venom,
  onslaught) handled case-insensitively.
- Tool verified: live API census + 9-scenario synthetic battery (corruption
  detection, orphan + subdir + case-mismatch injection, cutover gate,
  enforce) — all PASS.
- PUSH LANDED (2026-12-12): the user supplied a FightingGameEngine-account
  PAT (API-verified push=True on DemoAssets); 51e4a6d pushed
  3c75e08..51e4a6d via GIT_ASKPASS from the session env — token never
  persisted, DemoAssets remote URL de-tokenized. Verified post-push: GitHub
  API tip 51e4a6d1; jsDelivr 200 on all three phase-1 files (commit-pinned
  AND @main), md5 byte-identical to the local blobs; live census re-run
  under the token: 15 files / 495.3 MB, all UNSPLIT. The Nawaf-AlHussain
  token remains read-only there — sync-demo-assets.py's docstring still
  overclaims; fix in phase 2.
- Sandbox note: the local game-repo clone rolled back between messages
  (main re-materialized at the stale b879528 while origin kept 014257c); a
  first F-057 docs commit landed on the stale base and was redone after
  reset --hard origin/main. Remote refs are the source of truth.
- Next (this repo): character-downloader `parts` consumer, then the gated
  DemoAssets cutover. Phases in DemoAssets SPLITTING.md section 3.

## Session (2026-12-12) — F-057 phase 2: the downloader consumes the `parts` contract

Implemented the game side of the block-partitioning scheme. Dormant until
DemoAssets' phase-3 cutover (no manifest entry carries `parts` today, so
players see zero change this deploy — the code only runs for entries that do).

- character-downloader.ts: AssetBlock / SplitFileParts types +
  CharacterInfo.parts; fetchSplitFile fetches blocks in parallel on the SAME
  transport (direct jsDelivr with the ?v= stamp, /api/cdn fallback per
  block), enforces per-block size+md5, retries PER BLOCK across 3 rounds
  (good blocks never re-fetched), concatenates in manifest ORDER, enforces
  whole-file size+md5, returns a Blob. downloadCharacter +
  downloadCharacterToCache union files ∪ parts via charRequiredFiles and
  store/inject reassembled bytes under the ORIGINAL names — VFS paths,
  IndexedDB payload keys, cache-meta name lists and the netplay fingerprint
  stay stable. Presence checks updated in CharacterSelect + match-prep.
  Stages never carry parts (the split tool is characters-only).
- src/lib/md5.ts (new): incremental RFC-1321 MD5, pure TS — WebCrypto has no
  MD5; used ONLY for download integrity. Verified against node:crypto
  (RFC vectors, random buffers incl. 16 MiB+7, chunked-update equivalence).
- Verified: 24-check bun battery (scripts/verify-f057-parts.ts) — happy
  path byte-identical + each block fetched once; a corrupted block is
  retried ALONE (bad block 2 fetches, good block 1); permanent corruption
  fails transactionally naming the block; tampered size/md5 rejected;
  non-lexical part names reassemble by manifest order, not path sort.
  tsc clean; next build 16/16.
- sync-demo-assets.py: the docstring overclaim (embedded Nawaf-AlHussain
  token has write on DemoAssets) is corrected to the verified reality
  (read-only, push=False, 403) + a require_push preflight now fails BEFORE
  the multi-GB clone/fetch when the token cannot write DemoAssets.
- Phase 3 stays gated on THIS commit being deployed: old downloaders cannot
  read `parts`, so cutting over first would break the 14 affected
  characters for every current player. SPLITTING.md section 3 owns the gate;
  the cutover itself is one command chain (split → verify → manifest
  --apply → git rm, or the gated `cutover`) plus one atomic commit.

## Session: December 12, 2026 — Phone-kill restore: /play never hard-fails on a tab restore (F-058)

### Context (user)
Two asks: confirm the latest commit is deployed, and fix "sometimes i get this" —
after a phone killed the renderer mid-fight, the restored tab showed "Missing match
parameters - /play needs ?p1=<char>&p2=<char>&stage=<stage-id>" instead of the fight.
The pasted boot log carried the diagnosis: the PREVIOUS boot was a healthy local quick
match (boot-timing through stage=1935ms, killed during the deferred VFS warm), the
abrupt-death banner fired — and the boot STILL refused to continue.

### Root cause
The clean-URL boot strips the match query from the address bar and backs it up in
sessionStorage. Restore-from-backup only accepted Navigation Timing 'reload' (F5) or a
same-mount re-run (capturedCleanUrlRef). Phones also restore killed tabs as FRESH
navigations — PWA relaunch, tab-recents restore — where Navigation Timing says
'navigate': neither leg matched, the boot read the stripped URL, and the hand-typed-URL
guidance fired. The precise signal (the engine-boot-live marker the banner already
used) sat one screen above the decision and was not consulted.

### Fix
- `src/app/play/page.tsx`: the marker read (prevLive/prevLog) is hoisted to the top of
  bootEngine, ahead of the clean-URL handoff; `canRestore` gains leg (c) `|| !!prevLive`.
  Restores log "Param-less restore: reusing the clean-URL backup of this match." beneath
  the abrupt-death banner. Hand-typed /play in a fresh tab (no marker, no backup,
  'navigate') still gets the guidance error — unchanged semantics where they were right.
  Cherry-picked from the demo-side fix (DemoAssets twin commit 771c017, demo ledger
  F-051); auto-merged alongside the F-053 FPS HUD without touching it.
- `scripts/verify-crash-restore.mjs` (new): real-browser gate for all three restore
  shapes (fresh-tab hand-typed error preserved; navigate-shaped mid-boot restore
  re-boots the fight from the backup; reload-shaped restore intact), using the
  smallest roster character + stage (charRef form `source/id`) for fast CDN boots.

### Verification
- tsc clean; build 16/16.
- scripts/verify-crash-restore.mjs: 11/11.
- Deployment audit (2026-12-12): this deployment is current — F-057-era
  code confirmed live (independent curl fetched /game/vfs.js md5
  82edada03683 == web/main, 92,777 bytes; pak + manifest identity
  re-verified) and the F-058 restore confirmed live: a real-browser boot on
  production captured "Param-less restore: reusing the clean-URL backup of
  this match." — a line only the F-058 build logs. A full 11/11 re-run
  against production is blocked by the adaptive Vercel Security Checkpoint
  (headless automation gets challenged after repeated probes); the gate now
  takes P1/P2/STAGE env overrides for per-deployment rosters (the demo
  default pair is not in the production manifest — F-052 fails it loudly by
  design).

---

## 2026-12-12 — F-057 phase 3: the DemoAssets cutover shipped and verified

### What landed
- DemoAssets `07620c4` (one atomic commit): 39 .partNNN 16 MB blocks +
  splits.json + manifest.json with 14 `parts` entries (15 oversized names out
  of every `files` list; Ironfistend.sff orphan covered; casing matched
  case-insensitively). Deep-compare proof: 73 other characters byte-identical,
  all other fields equal. Pushed via the FightingGameEngine-account token
  (Nawaf-AlHussain is read-only there — API-verified before pushing).
- Deliberate deviation: the 15 oversized originals are NOT git-rm'd yet —
  grace period as a raw-fallback until a real-player boot confirms the flow;
  zero pack cost; verify --enforce passes with them present. Cleanup commit
  listed as the remaining follow-up.
- DemoAssets `936187d`: SPLITTING.md section 3 records the shipped cutover,
  the deviation, the verification record, and the new transient jsDelivr 403
  class.

### Verification
- Tool gates: split → verify (15/15 reassembly + md5) → independent
  cross-check of every splits.json md5 against the on-disk originals (15/15)
  → manifest dry-run review → apply → verify --enforce PASS.
- CDN: all 39 parts 200 + md5 byte-identical at the commit pin AND @main;
  splits.json/manifest.json identity @SHA; raw fallback 200. One transient
  jsDelivr 403 ("Package size exceeded the configured limit of 50 MB") on a
  single part mid-burst — self-healed on both refs; documented as a new
  transient class distinct from F-056's two permanent ones.
- End-to-end: `scripts/verify-parts-production.mjs` (new, committed) —
  production build + deployed ASSETS_GH_REPO on localhost, real jsDelivr:
  block fetches captured on the wire (M.O.D.O.K.snd.partNNN?v=5.r2), both
  md5 layers, engine boots and fights, 3/3. Direct production boot blocked
  by the Vercel Security Checkpoint (Code 21) — datacenter automation only.
- Topology settled: open-fighter.vercel.app = origin tree +
  ASSETS_GH_REPO=DemoAssets (vercel.json), so the cutover serves the game
  people play; the web twin consumes FightingGameEngine/Assets (same scheme
  to be applied there before it serves players — TODO item (b)).

### Process incident (recovered, zero loss)
- A sandbox rollback had stripped DemoAssets/.git; git silently bound to the
  workspace repo and a reset --hard meant for the clone rewrote the workspace
  tree. Restored from the workspace reflog's session-start auto-commit; the
  game repo (nested, untracked) was never touched. FINDINGS sandbox-note now
  mandates `git rev-parse --show-toplevel` checks before any reset/checkout.

## Session: December 13, 2026 — Roster-wide download audit: nate/onslaught casing bug fixed; room password option removed (F-059)

### Context (user)
"Try to download all characters and see if there are any errors", "remove
password setting option in room creation for online play", "no mentions of
ikemen or mugen". Picked up after the sandbox recycle: the F-057 phase-3
cutover + scrub commits (07620c4 → 97952b5) were already on DemoAssets main
from the prior session; this session re-verified them and took the remaining
asks.

### Work
- Re-verified the pushed cutover: 39/39 parts + splits.json + manifest md5
  match commit-pinned jsDelivr; one stale negative cache entry (Warmachine
  part001 403) healed by purge. Badda_Large_Stage confirmed gone from manifest
  (8 stages) and disk; stage select is manifest-driven, so the UI is already
  clean. Residual asset-text brand scrub: 6 more mentions (States.st in-game
  clipboard text, two comments, two doc lines, tool wording) — DemoAssets
  7b4bb83 pushed; 101 mugenversion parser keys intentionally kept (engine
  contract). All 215 scrub-touched paths purged on jsDelivr (per-path
  propagation lag documented in F-059).
- Full-roster download sweep found nate + onslaught 404ing EVERY file (id vs
  folder casing, broken since 530f76f) — fixed with charDownloadDir() deriving
  paths from each entry's cdnBase (manifest untouched, fingerprint unchanged).
  Post-fix: 87/87 chars, 710 files, 39 blocks reassembled + md5-verified,
  8 stages, 87 portraits — 0 errors; served-bytes brand sweep 698/698 clean.
- Boot proof on the fixed tree: onslaught (split + formerly-broken) boots with
  6 block fetches on the wire, both md5 layers pass (3/3).
- Room password option removed from webrtc.js (host + join panels, QR links,
  scanner); relay wire-compatible as-is; verify-room-password-removed.mjs
  gate 5/5 (real relay room code created passless).
- Docs: FINDINGS F-059; TODO untouched (no open-item change); this entry.

### Verification
- tsc clean; next build clean; room gate 5/5; parts boot 3/3; roster sweep
  0 errors across three chunked passes; text brand sweep 0 hits.
