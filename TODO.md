# TODO — Fighting Game Engine Web

## PRIMARY GOAL

**Browser-based fighting game platform: IKEMEN GO v2 WASM engine + React UI that handles ALL menus, with the roster streamed from a CDN assets repo and online play over WebRTC P2P.**

## CURRENT STATE (October 28, 2026) — ONLINE PLAY SHIPPED, DOCS REALIGNED

- ✅ Esc is reserved for the site's fight-exit flow (shipped
  `EscOpensMenu=0`; Settings toggle restores the native menu) and the
  Assets manifest casing is aligned with disk (F-006 closed — 6
  characters' CDN downloads no longer 404).
- ✅ Online multiplayer live (Phase 4): WebRTC P2P lockstep over
  `public/game/webrtc.js`, Cloudflare Workers signaling relay + ranked
  queue (`netrelay/cloudflare/`), room codes + QR, build-hash + roster
  fingerprint handshake (mismatched clients are REFUSED, not desynced),
  rematch-in-place, pre-fight RTT pill, mid-fight DC report, weak-link
  strip for slow links, guest stage prefetch, screen Wake Lock.
- ✅ Display ladder complete: TALL 4:3 / FITTED / 3:2 WIDE / 14:9 / 5:3 /
  EXPANDED (classic 4:3) + stage zoom on close action + portrait
  "Game Boy" mode (no landscape locks).
- ✅ Separated UI flow: /lobby → /mode-select (ISSUE 01) → /group-select
  (ISSUE 02) → /local roster (ISSUE 03) → stage select (ISSUE 04) →
  /match-prep → /play. Online rides the same select screens with live
  spectate cursors synced over the bridge (host's pick is flagged).
- ✅ PWA install (address-bar + menu entry), Squadron Comic skin with
  unique ISSUE numbers per screen (05 NETWORK on the netplay overlays),
  transparent character portraits.
- ✅ Demo asset mirror: the demo deployment reads
  `FightingGameEngine/DemoAssets` via the `ASSETS_GH_REPO` env pin in
  `vercel.json` — now a **Marvel-only roster with the full production
  stage set** (87 charsMARVEL characters + portraits; the 71-char DBZ
  `chars/` was removed; all 9 Assets stages + thumbs copied in and
  Masjid_Al_Mustafa removed; manifest at **v5** — `sources`, portrait
  fields, and the per-character `source` field the UI groups by).
  `scripts/sync-demo-assets.py` must NOT be run against it anymore
  without an include-list update — it would re-add the removed DBZ
  `chars/`.
- ✅ Frontend 2.1 complete (spec §56 DoD); 100% 60fps for ALL characters
  incl. heavy DBZ with specials (F-038 spatial grid broad-phase); no
  mid-round GC pauses (F-033); IndexedDB caching (F-037); .pak fast load
  (F-029); 87 characters + 9 stages on the production CDN.
- ✅ Comic Print System v2 (F-042): full-page motion on every chrome
  screen — staggered entrances, ambient print-shop loops, hover/press
  micro-interactions; transform/opacity only, reduced-motion honored.
- ✅ Motion completion pass (F-049): reduced-motion coverage closed
  (wipe sweep, spinner pulse, entrances/pulses), every transform hover
  gated behind (hover: hover) — no sticky lifts on touch — plus motion
  tokens, roster press feedback, settings entrance (dormant until the
  F-041 restore). Audit + 3-context verifier kept in /scripts.
- ✅ Phase 4 hardening batch (Oct 25): mid-fight flow-stall watchdog +
  stream-integrity probes (F-044) and ranked ladder persistence on the
  relay (F-045) — both purely additive; the ladder goes live with one
  `wrangler deploy` and degrades to today's silence until then.
- ✅ 6 game modes all working (VS CPU, VS Player, Training, Arcade,
  Survival, Time Attack). Watch is disabled for the public showcase
  (F-041) — machinery intact; restore = re-add the MODES catalog entry.
- ✅ **This repo (`FightingGameEngine-Demo`) and
  `FightingGameEngine-Web` mirror each other's code byte-for-byte**, with
  ONE deliberate exception: `vercel.json` `env.ASSETS_GH_REPO` — Demo
  pins `FightingGameEngine/DemoAssets`, Web pins `FightingGameEngine/
  Assets` (production). Histories diverge at those commits; never mirror
  that env line between the repos (see AGENT.md).
- ✅ Asset origin is public and now presented as a feature (F-046): the
  manifest `cdnBase`, portrait/stage `<img>` srcs and the network tab all
  carry `cdn.jsdelivr.net/gh/FightingGameEngine/DemoAssets@main/…`, and
  both asset repos are public — audited live; user chose "stay public".
  About gained section 04 "Open by design" linking the repo; Credits
  credit the MUGEN community; `stageThumbUrl` regex made
  repo-name-agnostic.
- ✅ Offline bad-character deep links fail loudly (F-052): P1/P2 manifest
  misses only threw in net mode; offline modes booted the engine at a
  nonexistent path and stranded the player silently. Both throw now —
  BOOT ERROR overlay in every mode. Full deployment stress pass green:
  stale-state matrix, legacy IDB migration, mid-boot reload, 6-way
  concurrent boots, asset sweep, API guards (scripts/stress-deployment.mjs).
- ✅ Returning-player boot crash fixed (F-051): pre-scrub saved configs
  (localStorage `engine-vfs12:save/config.ini`) still name the F-048-deleted
  mascot icons and the engine panics at boot when a WindowIcon open fails.
  vfs.js now aliases any unresolvable `external/icons/*` path to the neutral
  `icon_{256,96,48}.png`; seeded-stale boot verified + control + F-050 9/9.
  Engine-side fix (skip icon on js, neutralize embedded default) deferred to
  the engine rebuild.
- ✅ "Suddenly laggy" investigated + instrumented (F-053): baseline proof
  shows NO regression from the brand-scrub commits (pre-scrub 69f008c
  profiles identically — see FINDINGS). Fight-time is engine-inherent CPU
  (wasm decode/compositing ~65%, Go GC ~10% under GOGC=off). Shipped:
  `?fps=1` fight-perf HUD (5s-FPS pill, p90/gaps/longtask/heap + COPY for
  chat reports), warmup retimed to canvas+8s @ 2 workers (was +2s @ 4 —
  was streaming ~15MB against round-1 fight fetches), stale kfm fixture in
  the boot-death suite fixed. Next diagnostic step: reporter runs ?fps=1.
- ✅ "FPS is low from the start" — fight-time network stalls eliminated
  (F-054): root cause found in the fetch waterfall — the F-053 +8s warmup
  landed INSIDE round 1, and every lazy open BLOCKS the wasm game loop, so
  ~19MB of menu/UI assets + the round-start fight.snd open competed with
  fight-critical fetches for bandwidth/connections on every cold-cache
  visit (stamp bump at F-050, 7-day jsDelivr max-age, new device; the
  1-day Vercel lazy-file cache even made aged returning sessions pay 52
  revalidation roundtrips mid-fight). Shipped: vfs.js engine-vs-background
  fetch priority gate (bg workers yield to engine opens), fight-critical
  fight.snd warmed at vfs-init time (boot's network-idle phase) and exempt
  from the memory cap (retained on the on-demand path anyway), warmup
  queue smallest-first with warmup start retimed +8s → +1s, lazy-file
  cache-control immutable (stamped URLs), [perf] COPY report now carries
  res=/dpr= (settles the "1080p render mode?" question from the paste),
  1080p Settings option labeled "~2.25x heavier per frame". Sandbox floor
  (wasm decode/composite ~36s/45s) unchanged — engine-rebuild item.
  verify-prefetch-gate.mjs added (fight.snd warmed at t≈0.4s, engine opens
  <25ms, warmup progress ≥25 files/40s); fps-hud suite updated.
- ✅ "Game not loading" — legacy motif path boot death (F-055): the F-048
  rename deleted data/ikemen1/* but shipped no mapping, so pre-scrub
  persisted configs / theme picks / the engine's embedded defaultConfig.ini
  still name it and the Go loadMotif panics on the failed open ("Can't load
  motif ... No such file or directory"). F-051 fixed the icon branch of this
  crash family; the motif branch was missed. Shipped: resolveDataAlias
  ikemen1→motif1 mapping (rooted + bare, + data/system.def|sff, + zero-length
  blob no longer satisfies exists), one-time persisted-config heal re-persisted
  to localStorage, theme pick canonicalized through the alias table, and
  /game/engine-fs/file/save/* exempted from the F-054 immutable catch-all
  (unstamped paths must not pin a year-old shipped config). Verified:
  verify-legacy-motif.mjs 3/3 (incl. heal persisted to localStorage) +
  icon-alias + prefetch-gate + fps-hud + boot-death all PASS. The reporter's
  jsDelivr 403s were transient roster-path refusals (both repos probe 200
  now; proxy fallback covers them — not on the boot path). NARROWED by F-056:
  only the stage 403s were transient; the char-side 403s are two PERMANENT
  classes (>20 MB file limit, .cmd extension block).
- ✅ "Are there more issues like this?" audit (F-056): every network-fetched
  surface probed. The incident log's 403s split into TWO PERMANENT jsDelivr
  classes — files >20 MB ("File size exceeded the configured limit of
  20 MB": 13/87 roster chars carry one, biggest SPRITES/Venom.sff 55.5 MB)
  and every .cmd file (bare "Forbidden", extension refusal — 87/87 chars) —
  plus the genuinely transient stage 403s F-055 described. The /api/cdn
  proxy rescue covers all of them (verified: Cyclops.sff 26.2 MB → 200 in
  2.6 s; DareDevil.cmd → 200). Cost note: permanent classes leak 20-55 MB
  per download through the quota-paid proxy (raw upstream, no-store).
  Audited clean: sw.js never touches /game/* or /api/*; prewarm stamped +
  best-effort; only unstamped engine-fs/file fetch is save/config.ini (now
  no-cache by rule + call site); assets-manifest edge-cached 60s+SWR300.
  Residual hardening candidate: exists() still satisfies a zero-length
  contents entry on plain (non-legacy) paths — config covered by the boot
  heal, generic guard not shipped. Follow-up candidates (none blocks a
  user today): chunk/second-CDN for >20 MB files, bounded s-maxage for
  buffered raw-sourced text assets, generic zero-length exists() guard.
- ✅ F-057 block partitioning for >20 MB files — SHIPPED through phase 3
  (the cutover). Phase 1 (scheme + docs + tools, DemoAssets 51e4a6d) and
  phase 2 (the parts consumer: parallel block fetch on the same transport,
  per-block retry, per-block + whole-file md5 via src/lib/md5.ts; files ∪
  parts presence checks; engine/VFS unchanged; /api/cdn stays the per-block
  fallback; 24-check battery + tsc + build 16/16; sync-demo-assets.py
  docstring overclaim fixed + require_push preflight) landed earlier today;
  phase 3 landed 2026-12-12 as DemoAssets commit 07620c4 — ONE atomic
  commit with 39 .partNNN blocks + splits.json + manifest.json: 14
  characters gained `parts`, the 15 oversized names left every `files`
  list, Ironfistend.sff covered as an orphan via the parts contract,
  venom/onslaught casing matched case-insensitively; a deep-compare proved
  the other 73 characters and all other fields byte-identical.
  Verified: 39/39 parts md5-identical from jsDelivr at the commit pin AND
  @main; manifest contract served (14 parts entries / 39 blocks); raw
  serves the commit instantly (proxy fallback source); production-grade
  boot (next start with the deployed ASSETS_GH_REPO) captured the DIRECT
  block fetches on the wire — scripts/verify-parts-production.mjs 3/3.
  New discovery recorded in SPLITTING.md + F-057 addendum: a TRANSIENT
  jsDelivr 403 ("Package size exceeded the configured limit of 50 MB") on
  one part mid-burst — self-healed, covered by per-block retry + proxy.
  Remaining: (a) DemoAssets cleanup commit git-rms the 15 oversized
  originals (deliberately deferred as a raw-fallback grace period; zero
  pack cost) after a real phone session confirms a split character;
  (b) the web twin's deployment consumes FightingGameEngine/Assets
  (vercel.json ASSETS_GH_REPO) — apply the same scheme there before that
  deployment serves players; open-fighter.vercel.app is the ORIGIN tree
  (ASSETS_GH_REPO=DemoAssets per vercel.json + the F-058 audit) so the
  cutover already serves the game people play; (c) verify --enforce into
  the upload habit; (d) rotate both PATs that appeared in chat plaintext.
- ✅ Phone-kill restore closed the last /play hard-fail (F-058): a renderer
  killed mid-fight whose tab returns as a FRESH navigation (PWA relaunch,
  tab-recents restore — Navigation Timing 'navigate', not 'reload') used to
  hit "Missing match parameters" because the clean-URL backup was only
  consulted for reload-shaped returns. The engine-boot-live marker (the
  abrupt-death signal the banner already used) is now a restore leg too:
  any param-less boot on a tab whose previous boot died abruptly re-boots
  the backed-up match; hand-typed /play in a fresh tab still gets the
  guidance error. `scripts/verify-crash-restore.mjs` gates it 11/11.
- [ ] F-056 follow-up candidates: >20 MB sff/snd chunking (now F-057 —
  SHIPPED through phase 3, DemoAssets cutover 07620c4 live and verified;
  Assets-repo twin pending before the web deployment serves players) or a
  second CDN
  for oversized files (removes the 20-55 MB-per-download proxy leak); edge-
  cacheable s-maxage for raw-sourced text assets (.cmd/.cns — deliberate
  decision, poisoning tradeoff documented in the cdn route); generic
  zero-length exists() guard in vfs.js.
- [ ] Engine-rebuild perf items (F-053/F-054 deferred): GOGC/GOMEMLIMIT
  tuning review (GC-thrash near the 800/400MiB cap is the leading suspect
  for late-session degradation the sandbox cannot observe), sprite decode
  off the frame hot loop / async file loading (first-visit system.sff open
  at canvas+0.3s still blocks once per session — only an engine-side async
  loader or smaller screenpack moves it), skip WindowIcon on GOOS=js
  (F-051), neutralize embedded defaultConfig.ini icon paths.
- ✅ Engine error popups eliminated (F-050): the wasm panic handler's
  native `alert("I.K.E.M.E.N Error …")` dialog is intercepted on /play
  (module-scope shim) — crashes surface only through the app's own error
  overlay, brand scrubbed. Last branded motif texts ([Infobox Text]
  welcome + def comments + embedded footer-title fallback) neutralized;
  pak stamp now covers lazy bytes so text scrubs actually reach
  returning visitors.
- [ ] Optional brand polish: rename `FightingGameEngine/DemoAssets` →
  `openfighter-assets`. Steps 1–2 of the runbook (FINDINGS F-046) need
  the FightingGameEngine account; the demo-side follow-ups (vercel.json
  env, sync script default, About/README/AGENT names) are one commit
  here.

---

## Phase 0 — Foundation (COMPLETE)

- [x] Build IKEMEN GO v2 WASM from source (energyjp/ikemen-go-web, Go 1.21 + GOEXPERIMENT=arenas)
- [x] Extract engine JS files from WebMUGEN modding kit v1.7
- [x] Copy engine data files from energyjp source
- [x] Set up Next.js project with App Router + TypeScript + Tailwind CSS 4
- [x] Create VFS manifest generator + .pak bundler
- [x] Build `/play` page with WASM loader
- [x] Configure `vercel.json` with WASM MIME type + immutable cache headers
- [x] Deploy to Vercel

---

## Phase 1 — Core Playable (COMPLETE)

- [x] Engine boots via f_quickMatch (bypasses laggy menu)
- [x] Fights run at smooth 60fps using optimized game() path
- [x] React character select (mode, P1/P2, stage, AI level, resolution)
- [x] Player input (WASD/UIO/JKL for P1, arrows/numpad for P2)
- [x] AI opponent (level 1-8)
- [x] .pak bundling + parallel loading
- [x] Immutable caching
- [x] Auto-redirect after fight
- [x] Touch controls for mobile (reads key bindings from config.ini)
- [x] Escape/touch exit to quit fight back to the site

---

## Phase 2 — Asset Pipeline (COMPLETE)

- [x] CDN proxy route (/api/cdn/) — fetches from GitHub raw, serves with CORS
- [x] Character download from CDN (parallel, batched, with progress)
- [x] VFS injection API (ikemenInjectFile / ikemenHasFile)
- [x] Full roster from the Assets manifest on the select screen
- [x] Lenient state controller parsing (F-032 — empty [State] blocks skipped)
- [x] Browser caching of CDN files (force-cache)
- [x] IndexedDB caching of downloaded characters/stages (F-037, transactional)
- [x] Demo asset mirror (`ASSETS_GH_REPO` switch + `scripts/sync-demo-assets.py`)
- [x] Assets manifest casing aligned with disk (F-006 closed — 6 characters
  + 3 portraits were 404ing on case-sensitive CDNs)

---

## Phase 3 — UI Polish (COMPLETE)

- [x] Title/lobby screen (Squadron Comic poster v2)
- [x] Wipe transition between screens
- [x] Character portraits on select screen (transparent PNGs from CDN)
- [x] Settings/options screen — 9-tab React settings menu at /settings,
  all IKEMEN GO config options, keyboard remapping with capture flow
- [x] Mobile responsive UI (tap-to-lock select, touch controls, rotate overlay)
- [x] Keyboard remapping (KEYS tab, capture flow, conflict detection)
- [x] Match-prep screen with real asset readiness (spec §17/§48)
- [x] Progress/results screens with real names + mode rules (spec §21/§22)
- [x] Error/retry affordances on every fetch failure (spec §16/§33)

### Remaining (minor)
- [ ] Move list display (per-character command list)
- [ ] Sound effects for the site UI (engine sounds work; site chrome is silent)

Note: Fight HUD (lifebars/timer/rounds) is rendered natively by the
engine — no site-side overlay is planned.

---

## Phase 4 — Online Multiplayer (SHIPPED — hardening continues)

- [x] WebRTC netplay (`public/game/webrtc.js` — P2P data channels,
  lockstep input stream, STUN + optional TURN via `turn-creds.json`)
- [x] Room/lobby system — signaling relay deployed on Cloudflare Workers
  free tier (`netrelay/cloudflare/worker.js`), short room codes + QR
  scan, in-memory rooms (max 500, 30-min expiry)
- [x] Ranked queue — `?queue=1&build=...` matchmaking bucketed by Build
  ID + netcode so only byte-identical clients pair
- [x] Build ID verification — bridge build-check hash covers shipped
  pack + browser mods + theme + roster manifest fingerprint
  (`engineRosterHash`, cyrb64); mismatched clients are refused at the
  handshake with a hard-refresh message instead of desyncing mid-fight
- [x] Online flow over the site's own select screens — host picks the
  universe, BOTH players pick fighters + stage with live spectate
  cursors ('gcursor'/'scursor' IKWS frames); zero engine-side menus
- [x] Rematch in place (fresh Go runtime + WASM instance from the
  compiled module; REMATCH / CHANGE FIGHTERS / LOBBY panel)
- [x] BACK guard (history guard + themed LEAVE-SESSION confirm +
  beforeunload) and courtesy 'leave' frames on every exit path
- [x] Disconnect handling — pre-fight transport self-heal (pong
  disproof of stale failure latches), guest stage prefetch before 'go',
  Wake Lock across the net flow, weak-link strip vs full DC report
  (flagged-but-alive never walls the fight), mid-fight DC overlay
- [x] Pre-fight RTT pill (netping/netpong every 4s; green ≤70ms /
  royal ≤130 / crimson)

### Remaining (online)
- [x] Desync DETECTION beyond prevention (F-044, site-side half): the
  handshake still refuses mismatched builds up front; mid-fight, a
  flow-stall watchdog now surfaces a previously-flowing input stream
  going silent (~10s) as a non-destructive "FIGHT STALLED" strip, and
  stream-integrity probes cross-check cumulative byte counters between
  peers (a persistent >64KB excess = forked streams, reported to the
  diag overlay, never fatal). A true mid-fight engine STATE-hash compare
  still needs engine-side work — none happened here (no WASM rebuild).
- [x] Ranked ladder persistence (F-045): the relay worker now serves
  `LadderDO` + `/leaderboard/report|player|top` — both peers post
  mirror halves, the match counts only on agreement, disputes and
  replays are refused, orphan halves expire via the DO alarm. Client
  wired via `ladderBase()` (relay origin), with ranked-record readouts
  on the queue and postfight panels. NEEDS `wrangler deploy` (migration
  v2 registers the class); until then the site behaves exactly as
  before — silent skip, both compatibility directions graceful.
- [ ] Full match spectating (IKEMEN rollback supports spectators; today
  only the SELECT screens are spectated live)
- [ ] Remove the old-peer compatibility shims once the fleet is current
  (no-id frames degrade gracefully today)

---

## Phase 5 — Compatibility & Testing (NOT STARTED — needs real hardware)

- [ ] Test all characters from the production Assets repo
  - Categorize: works perfectly / minor glitches / major issues / crashes
  - Document findings in FINDINGS.md
- [ ] Test all stages
- [ ] Test across browsers (Chrome primary; Firefox, Safari, Edge)
- [ ] Test on mobile (Android Chrome, iOS Safari)
- [ ] Performance profiling on mid-range hardware
  - GC pause patterns with `?gctrace=1`
  - Heap profile with `?profile=1` for large rosters

---

## Potential Future Optimizations (researched)

### Tier 1: Safe, build-flag only
- [ ] **PGO (Profile-Guided Optimization)**: capture CPU profile during
  fight, rebuild with `-pgo=profile.pprof`. Go 1.21+ supports this for
  GOOS=js. Expected 5-15% faster hot paths.
- [ ] **`-gcflags="-B"` (disable bounds checks)**: 3-8% in array-heavy
  code. One build flag, no code changes. Low-medium risk.

### Tier 2: Medium effort, medium risk
- [x] ~~Spatial grid broad-phase collision~~ — DONE (F-038, 164ms spikes
  eliminated; the engine WASM already ships it)
- [ ] **sync.Pool for hot allocations**: pool frequently allocated
  structs (helpers, projectiles, explods). Requires a WASM rebuild.

### Tier 3: Confirmed dead ends (don't try)
- [x] ~~WASM SIMD~~: Go compiler doesn't autovectorize. No stable path.
- [x] ~~True multithreading~~: Go GOOS=js is single-threaded. No change as of Go 1.24.
- [x] ~~Web Worker~~: isolates from main thread but doesn't speed up engine.

### Build command with all optimizations (for future rebuilds)
```bash
GOEXPERIMENT=arenas GOWASM=satconv,signext GOOS=js GOARCH=wasm CGO_ENABLED=0 \
  go build -trimpath -pgo=profile.pprof -gcflags="-B" -o bin/ikemen-v2.wasm ./src
```

---

## Key Findings Summary

| ID | Status | Summary |
|----|--------|---------|
| F-006 | ✅ Fixed | Assets manifest casing vs disk — 6 chars' CDN fetches 404'd |
| F-017 | ✅ Breakthrough | IKEMEN GO CLI quick match — no WASM changes to skip menus |
| F-023 | ✅ Fixed | vfs.js Promise cache storm |
| F-025 | ✅ Applied | WASM rebuilt with yield fixes |
| F-028 | ✅ Breakthrough | f_quickMatch works — fights playable |
| F-029 | ✅ Breakthrough | .pak bundling — 1 HTTP request instead of 48 |
| F-032 | ✅ Breakthrough | Lenient state parsing — all chars load |
| F-033 | ✅ Breakthrough | GOGC=off — no mid-round GC pauses |
| F-035 | ✅ Breakthrough | Audio buffer + safety-net GC + GOWASM flags |
| F-037 | ✅ Feature | IndexedDB caching — download-on-select, instant fights |
| F-038 | ✅ Breakthrough | Spatial grid — 164ms spikes eliminated, 100% 60fps |
| F-039 | ✅ Fixed | Dead FILL/16:9 toggle removed (display always fits) |
| F-040 | ✅ Documented | Docs drift — 9 days of shipped work missing from docs |

Full list: FINDINGS.md (F-001 → F-058).

---

## Risks & Unknowns

| Risk | Impact | Mitigation |
|------|--------|------------|
| Go WASM GC pauses on large characters | Frame drops | Tuned (GOGC=off + safety-net GC); F-038 spatial grid |
| jsDelivr rate limiting / caching issues | Download failures | Fallback to raw GitHub; cache-buster bump `.r2` (see character-downloader.ts) |
| Vercel WASM MIME type misconfiguration | Black screen | vercel.json pins `application/wasm`; tested |
| Mobile WebGL2 performance | Sub-60fps | Display ladder + fitted modes; Game Boy portrait mode |
| Some characters incompatible with IKEMEN GO | Crashes | Far more compatible than Dolmexica; log in FINDINGS.md |
| Relay free-tier limits (Cloudflare WS wall-clock) | Queue/room 503s | Rooms expire 30min; ranked queue is bucketed; can move to paid tier |
| Arena stub + rollback memory management | Online desync under pressure | Watch Phase 4 field reports; revisit if reproducible |
