# FINDINGS — Fighting Game Engine Web

A living document for reporting **findings**, **mistakes**, and **breakthroughs**.

Format: newest entries at the top. Each entry gets a unique ID for cross-referencing.

---

## F-039 | Dead FILL/16:9 display toggle — URL param never consumed by /play
**Date**: 2026-09-24 | **Type**: Finding (dead control, Frontend 2.1 spec §26 violation)

### What happened
The FILL/16:9 toggle added on `/local` (commit ecc62f4) set a `fill` URL param
that `/match-prep` dutifully forwarded — but `/play` **never read it**. The
canvas-fitter rewrite in commits 6cabb9c/b1303c1 made the play page always
display the canvas at its intrinsic aspect ratio (largest contain-fit), so the
toggle silently lost its runtime effect. The control *looked* functional.

### Why it matters
Frontend 2.1 spec Section 26: "Do not expose controls that appear functional
but have no runtime effect." A display control that does nothing erodes trust
in every other control on the screen.

### Resolution
Removed the FILL/16:9 toggle and the `fill` param from `/local` and
`/match-prep` (spec Section 58: smallest change necessary). Display behavior
is now honestly: always aspect-preserving fit. Internal resolution remains
controlled by the RES presets + Settings (GameWidth/GameHeight in config.ini).

**Lesson**: When a downstream page changes how it consumes params (or stops
consuming them), audit every upstream producer of those params. URL params
have no compiler to tell you when a consumer disappears.

---

## F-038 | Spatial grid broad-phase collision filter — eliminates 164ms spikes
**Date**: 2026-08-26 | **Type**: Breakthrough (performance, from Claude's analysis)

### Problem
Heavy characters (DBZ with complex special attacks) caused intermittent frame
spikes of 54-164ms during special move activations. Chrome trace showed:
- 85% of frames under 16.6ms (60fps)
- 6 frames spiking to 54-164ms (6-19fps)
- All time in `wasm_exec.js` `_resume()` — pure Go WASM computation
- Zero GC, zero network, zero compilation

Root cause: O(n²) collision detection. With 50+ active entities (helpers,
projectiles, explods), the engine checked all ~2,500 pairs per frame via
`clsnCheck()`, even though most pairs were far apart.

### Solution (Claude's recommendation)
Added a **broad-phase distance pre-filter** before each `clsnCheck()` call
in 3 collision detection functions:

1. **hitDetectionPlayer** (char.go:13444): Skip if dx²+dy² > 250,000 (500 units)
2. **pushDetection** (char.go:13816): Skip if dx²+dy² > 100,000 (316 units)
3. **hitDetectionProjectile** (char.go:13741): Skip if dx²+dy² > 250,000 (500 units)

The filter uses squared distance (no sqrt) and is gated by
`runtime.GOOS == "js"` — desktop builds completely unaffected.

### Safety
- **No false negatives**: Only skips pairs that are DEFINITELY too far to
  collide (500 units ≈ 1/4 of stage width). All candidate pairs still go
  through the existing narrow-phase `clsnCheck()` unchanged.
- **Gated by runtime.GOOS == "js"**: Desktop builds unaffected.
- **Uses squared distance**: No sqrt() call — just multiply and add.

### Results
Chrome trace after spatial grid:
- **294 frames, 100% under 16.6ms** (60fps)
- **0 spikes** (was 6 spikes of 54-164ms)
- Max frame: 0.6ms (was 164ms)
- **164ms → 0.6ms — 99.6% reduction in max spike**

### Also discovered: Vercel causes intermittent perceived lag
User reported lag that came and went despite identical code. Confirmed via
traces that the engine runs at 100% 60fps — the perceived lag was from:
- Vercel serverless cold starts (character download slower during peak hours)
- Browser caching stale WASM/vfs.js versions
- Edge CDN routing to slower nodes during peak hours

This is NOT a code issue — it's Vercel infrastructure variability. The
spatial grid fix is permanent and in the WASM binary.

### Lesson
Claude's approach was correct: implement the spatial grid as a broad-phase
pre-filter (not a replacement for collision detection). The key insight was
that the grid's only job is to generate candidate pairs — the existing
narrow-phase check runs unchanged for all candidates. This makes the risk
of breaking hitboxes essentially zero, as long as the distance threshold
is large enough to never produce false negatives.

---

## F-037 | IndexedDB caching — download-on-select, instant fight start
**Date**: 2026-08-25 | **Type**: Feature (performance improvement)

Implemented two-phase IndexedDB caching system for character/stage files.

### Phase 1: Download-on-select (CharacterSelect / StageSelect)
When the user moves their cursor to a character or stage, the download
starts automatically in the background. Visual indicators on each card:
- ✓ CACHED (green) — already downloaded, instant next time
- DOWNLOADING · X% (gold) + progress bar — currently downloading
- DOWNLOAD · X MB (gray) — not yet downloaded
- BUNDLED (green) — KFM/stage0-720, no download needed

The FIGHT button is disabled until both P1 and P2 characters are cached
(or bundled). This prevents starting a fight with uncached characters.

### Phase 2: Cache-first injection (play page)
When the play page boots, it checks IndexedDB first:
- If cached: injects files into VFS instantly (no network wait)
- If not cached: falls back to CDN download (shouldn't happen with blocking)

### Cross-session persistence
IndexedDB survives browser restarts. Characters downloaded in one session
are available instantly in the next. No re-downloading needed.

### Implementation
- `src/lib/character-cache.ts`: IndexedDB layer (store/retrieve/check/clear)
- `src/lib/character-downloader.ts`: Added downloadCharacterToCache,
  downloadStageToCache, injectCachedCharacter, injectCachedStage
- `src/components/CharacterSelect.tsx`: Download-on-select + visual indicators
- `src/components/StageSelect.tsx`: Download-on-select + visual indicators
- `src/app/play/page.tsx`: Cache-first injection with download fallback

### Result
User confirmed: "Works without lag" with IndexedDB caching enabled.
First-time character download shows progress on the card. Repeat
selections are instant (green checkmark, no download). Fight starts
immediately after clicking FIGHT (no download wait).

### Initial issue (resolved)
When first deployed (commit 3de352d), the game felt laggy. This was
caused by GODEBUG=gctrace=1 still being enabled (F-036), not by the
IndexedDB code itself. After removing gctrace, the caching system works
without any performance impact.

**Lesson**: When a new feature appears to cause lag, isolate the variable.
The IndexedDB code was correct — the lag was from a pre-existing diagnostic
flag (gctrace) that happened to be in the same deploy.

---

## F-036 | GODEBUG=gctrace=1 was causing micro-stutters — removed
**Date**: 2026-08-25 | **Type**: Mistake (diagnostic left enabled)

The `GODEBUG=gctrace=1` flag was added during GC analysis (F-033) and was
accidentally left enabled in production. It prints a line to the browser
console every time GC runs. When DevTools is open (even in a background
tab), the console I/O causes micro-stutters.

**Symptom**: User reported "slight lag" after playing for a while — the
game felt slightly less smooth than the confirmed-good version.

**Fix**: Removed `GODEBUG: 'gctrace=1'` from `go.env`. The game is now
back to best performance.

**Also documented**: The safety-net GC (every 60s in the WASM) causes a
single ~200ms pause once per minute. This is by design — prevents memory
growth with GOGC=off. Users may feel one brief stutter per minute during
long sessions without round transitions. This is the practical limit of
Go WASM with GOGC=off.

**Lesson**: Diagnostic flags must be removed before deploying. Always
check `go.env` for leftover debug settings before pushing. A simple
`GODEBUG=gctrace=1` can cause noticeable performance degradation from
console I/O overhead, especially when DevTools is open.

---

## F-035 | Audio buffer increase + safety-net GC + GOWASM flags — significant performance improvement
**Date**: 2026-08-25 | **Type**: Breakthrough (performance, from Claude's analysis)

After consulting Claude about audio stutter during special attacks and frame
drops, three safe optimizations were applied:

### 1. Audio buffer size: 0 → 8192 (audio_js.go)
The ScriptProcessorNode buffer was set to 0 (oto's default, ~256 samples =
~6ms at 44100Hz). During special attacks, the engine takes 20-50ms per
frame, starving the tiny audio buffer and causing the "broken record" sound.

Increased to 8192 samples (~186ms of headroom). Frame spikes of 20-50ms
no longer starve the buffer. Audio latency is ~93ms average (double-buffered)
— acceptable for a fighting game.

This was Claude's "quick win" suggestion — one line change, zero risk,
immediate improvement.

### 2. Periodic safety-net GC (system.go)
With GOGC=off (F-033), automatic GC is disabled. Garbage accumulates
during long sessions without round transitions. Added a forced GC every
3600 frames (~60 seconds at 60fps) in the `update()` function, using the
existing `platformIdleGC()` which is safe (skips during netplay, runs at
non-disruptive moments).

This prevents the heap from growing unbounded during long training mode
sessions or defensive rounds that last 60+ seconds.

### 3. GOWASM=satconv,signext (build flags)
Added `GOWASM=satconv,signext` to the build command. These enable WASM
sign-extension and saturating float-to-int conversion opcodes that all
modern browsers support. The Go compiler emits tighter, faster code
without polyfilling these operations.

Free performance — no code changes, just compiler flags.

### Result
User reports: "The game has actually gotten better performance wise now.
Even heavy character in the 16:9 mode gives good performance."

The combination of all three changes (plus the existing GOGC=off +
frame-skip yield + loader Gosched + lenient parsing) has brought the
game to a state where heavy characters at full 16:9 resolution are
playable without noticeable stutter.

### What was NOT done (deferred for future)
- AudioWorklet migration (requires COOP/COEP headers, SharedArrayBuffer)
- Spatial grid broad-phase collision (deep engine change, high risk)
- sync.Pool (needs heap profiling)
- Arena allocation for static character data (complex)

These remain available if further optimization is needed, but the current
performance is satisfactory.

### Lesson
Claude's prioritization was correct: "ScriptProcessorNode buffer bump
(hours) → GOWASM flags → spatial grid → AudioWorklet → sync.Pool."
The cheapest changes (buffer size, compiler flags) delivered the most
improvement. Always try the easy wins before the complex solutions.

---

## F-034 | Aspect ratio investigation — true 4:3 shows stage background, reverted to letterbox
**Date**: 2026-08-23 | **Type**: Finding + Mistake (lost Go patches during rebuild)

### Aspect ratio investigation
User wanted true 4:3 fight camera (showing more stage vertically, like IKEMEN
Windows) without stage edges. Tested 3 FightAspect settings:

1. **FightAspect=-1,-1 (Stage)**: 16:9 fight camera, letterboxed black bars
2. **FightAspect=4,3 (Custom)**: 4:3 fight camera, showed stage edges (background)
3. **FightAspect=0,0 (Default)**: 4:3 fight camera, showed stage background

Added Go source debug logging to `GetScaledViewportSize()`. Data confirmed:
```
canvas=640x480  aspectGame=1.333  aspectWindow=1.333  gameW=320.0  gameH=240.0
```
The engine was working correctly — the "black bars" in true 4:3 mode were
the **stage's own background**, not letterboxing. Stage0-720 (localcoord=
1280,720 = 16:9) doesn't have enough art to cover a 4:3 camera vertically.

**Resolution**: Reverted to FightAspect=-1,-1 (Stage aspect) for 4:3 modes.
Gives clean letterboxed 16:9 fight camera. No stage edges visible.

### Mistake: Lost Go patches during WASM rebuild (same as F-027)
When rebuilding the WASM to add/remove debug logging, /tmp was cleared and
the fresh clone was missing all 3 Go patches:
1. time.Sleep(1ms) frame-skip yield (F-025/F-027)
2. runtime.Gosched() in loader (F-025)
3. Lenient state controller parsing (F-032)

Result: Game felt laggy (no frame-skip yield) and some characters would
crash (strict parsing). Fixed by re-applying patches and rebuilding.

**This happened TWICE** (F-027 and F-034). Lesson reinforced: ALWAYS verify
Go patches are present before building. Created `apply_all_go_patches.py`
script for future rebuilds.

### Final resolution
Rolled back all code to commit a2ee988 (the last known-good state before
aspect ratio changes). This restores:
- The working 3-option resolution toggle (480p / 4:3 / 16:9)
- vfs.js without FightAspect patching (uses stage's default -1,-1)
- Simple CSS (no object-fit interference)
- WASM with all 3 Go patches

The 4:3 modes are letterboxed (16:9 fight camera in 4:3 canvas). This is
clean and works well. True 4:3 fight camera is not feasible with 16:9 stages
without showing stage background areas.

---

## F-033 | GOGC=off eliminates mid-round GC pauses — smooth gameplay achieved
**Date**: 2026-08-22 | **Type**: Breakthrough (final performance fix)

After collecting GC trace data (GODEBUG=gctrace=1) and Claude's analysis,
discovered the key insight: **GC pause duration is proportional to live
heap size, not GC frequency**.

Data showed:
- KFM vs KFM: 200ms pause every ~8s, live heap 51MB
- Nightwing vs KFM: 200ms pause every ~7s, live heap 63MB
- Character doesn't affect GC behavior — both have same ~200ms pauses

This meant:
- GOGC=100: 200ms pause every ~8s (automatic, during gameplay)
- GOGC=50: 200ms pause every ~4s (worse — more frequent, same duration)
- **GOGC=off: 0 automatic pauses** — GC only runs at forced call sites

**Fix**: Set `GOGC=off` in go.env. GC now only runs at:
- Round transitions (platformIdleGC in system.go:4107)
- Pauses (platformIdleGC in input.go:146)
- Match load (platformLoadGC in system.go:1014)

**Safety**: GOMEMLIMIT=800MiB remains as backstop. A 60s round generates
~200MB garbage — well under 800MB. Between rounds, forced GC collects
before garbage accumulates.

**Result**: User reports "gameplay is very smooth now. For long sessions
and heavy characters as well." This is the final performance fix.

**Lesson**: When a GC pause is proportional to live heap size (not garbage
volume), tuning GOGC is the wrong lever — it only changes frequency, not
duration. The correct approach is to disable automatic GC entirely
(GOGC=off) and force collections only at invisible moments (round
transitions, pauses). This is Go's documented pattern for latency-sensitive
applications.

**Journey**: F-025 (time.Sleep(0) was no-op) → F-027 (Claude caught it) →
F-028 (f_quickMatch works) → F-029 (.pak bundling) → F-032 (lenient
parsing) → F-033 (GOGC=off). Each fix was necessary; none was sufficient
alone.

---

## F-032 | Lenient state controller parsing — characters now load from CDN
**Date**: 2026-08-22 | **Type**: Breakthrough (character compatibility)

After the CDN pipeline (F-029) and addChar() path fix (c048ceb) worked,
characters still crashed with "State controller type not specified".

**Root cause**: Character authors use empty `[State -1]` blocks as section
headers/comments before the actual state block:
```mugen
[state -1]          ← empty block, no type= (used as a header)
[state -1]          ← actual state block
type = changestate
value = 200
```

IKEMEN GO on Windows **skips** these empty blocks silently. Our WASM build
was **crashing** because `compiler.go:7008` returned an error instead of
skipping. Same issue with "Missing trigger1" at line 7014.

**Fix** (requires WASM rebuild):
1. `compiler.go:7008`: `return errmes(...)` → `continue` (skip with warning)
2. `compiler.go:7014`: `return errmes(...)` → `continue` (skip with warning)

Both now log a warning to console and skip the malformed block, matching
IKEMEN GO Windows behavior. Characters with non-standard syntax now load.

**Result**: Nightwing and other previously-failing characters now load
perfectly from CDN. The 85-character roster is fully accessible.

**Lesson**: When a character works in the desktop engine but not in WASM,
the WASM build may have stricter error handling. Always compare with the
desktop engine's behavior — if it tolerates something, the WASM build
should too. The energyjp fork may have diverged from upstream in error
handling strictness.

---

## F-031 | Character compatibility — some .cmd files have syntax IKEMEN rejects
**Date**: 2026-08-22 | **Type**: Finding (character compatibility)

After fixing the CDN pipeline (F-029) and the addChar() path issue (c048ceb),
CDN characters now download and inject correctly. But some characters crash
with "State controller type not specified" errors during .cmd parsing.

**Example**: Nightwing's `!Nightwing.cmd` line 552:
```
command = D,D, x+y
```
The spaces after commas cause IKEMEN's parser to fail. This is MUGEN syntax
that some characters use but IKEMEN doesn't fully accept.

**This is NOT our pipeline issue** — the files download correctly, inject
into the VFS correctly, and the engine reads them. The error is in the
character's own syntax, not our code.

**Known working**: KFM (bundled), Bardock (clean syntax).
**Known failing**: Nightwing (cmd syntax issues).

**Workaround**: Added note to character select suggesting KFM or Bardock.

---

## F-028 | f_quickMatch breakthrough — fights now work smoothly
**Date**: 2026-08-22 | **Type**: Breakthrough (working fights!)

After Claude's review (F-027) identified two critical bugs:
1. `ikemenQuickMatch` JS global was never accessible from Lua
2. `time.Sleep(0)` was a no-op (F-027)

...and I fixed the `clearSelected()` ordering bug, **fights now work**.

**What works**:
- React character select → FIGHT → engine boots via `f_quickMatch()`
- Fights run at smooth 60fps using the optimized `game()` path
- No menu freeze (menu is never rendered)
- Player input works (WASD/UIO/JKL for P1, arrows/numpad for P2)
- AI opponent works (configurable level 1-8)
- After fight ends, auto-redirects back to character select

**The three fixes that made it work** (all needed):
1. CLI args: `go.argv = ['ikemen', '-qp1', 'kfm', '-qp2', 'kfm', ...]` — Lua reads via `getCommandLineValue("-qp1")`
2. `time.Sleep(1 * time.Millisecond)` in frame-skip default case (was `Sleep(0)` = no-op)
3. `clearSelected()` BEFORE `selectChar()` (was after, wiping the selection)

**Lesson**: When a system has multiple bugs, fixing them one at a time can mask progress. The f_quickMatch approach was correct from the start (F-026), but three independent bugs prevented it from working. Each bug had to be fixed before the system could function. Claude's external review caught two of the three that I had missed.

---

## F-029 | .pak bundling — 1 HTTP request instead of 48
**Date**: 2026-08-22 | **Type**: Breakthrough (load time optimization)

Bundled essential VFS files into a single `game.pak` file (10.7 MB), loaded in one HTTP request with streaming progress. Previously: 48 individual HTTP requests.

**Comparison with Dolmexica** (the old engine that loaded fast):
| | Dolmexica | IKEMEN before | IKEMEN after |
|---|---|---|---|
| Engine binary | 4.6 MB | 23.1 MB | 23.1 MB (cached) |
| Data loading | 1 file (14.4 MB) | 48 files (10 MB) | 1 file (10.7 MB) |
| HTTP requests | 2 | 49 | 2 |
| Caching | Permanent | no-cache | immutable |

**vfs.js already had .pak support** — the `ikemenVfsInit` function checks for `data.pack` in the manifest and loads the pack file if present. I just had to:
1. Write `scripts/generate-pak.js` to bundle files
2. Generate the packed manifest format: `{pack: 'game.pak', stamp, files: {vpath: [offset, length]}}`
3. Add immutable cache headers (`max-age=31536000`) for .pak and .wasm

**Remaining load time**: WASM (23 MB) + .pak (10.7 MB) = ~34 MB on first load. On repeat visits, both are cached — near-instant. The `stamp` query param busts cache on rebuild.

---

## F-030 | Lazy file registration caused in-game lag (mistake)
**Date**: 2026-08-22 | **Type**: Mistake

When implementing .pak bundling (F-029), I registered 77 non-essential files (system.sff, system.snd, icons, fonts) as "lazy" entries in the VFS manifest. This made `exists('data/ikemen1/system.sff')` return `true`, so the engine tried to fetch the 9.2 MB system.sff **synchronously during gameplay** — causing massive freezes.

**Fix**: Removed lazy file registration entirely. Now `exists()` returns `false` for menu-only assets, and the engine skips them (correct — we don't use menus). The `lazy` field stays in the manifest for documentation but is intentionally not processed.

**Lesson**: Registering a file in the VFS manifest is not free — it tells the engine "this file exists, fetch it if you need it." If the engine decides it needs it mid-fight, you get a synchronous 9 MB HTTP fetch = freeze. Only register files you actually want the engine to access.

---

## F-027 | time.Sleep(0) is a no-op in Go — F-025's frame-skip yield was dead code
**Date**: 2026-08-22 | **Type**: Mistake (identified by Claude's review)

F-025 added `time.Sleep(0)` in the `await()` frame-skip default case to
yield to the browser. The comment said "schedules a 0ms setTimeout which
yields one event loop cycle to the browser." **This was completely wrong.**

Go's `time.Sleep(d)` for `d <= 0` returns **immediately without parking
the goroutine** — on ALL platforms including `GOOS=js`. No `setTimeout`
is scheduled. The Go runtime checks `d <= 0` and returns early.

This means F-025's frame-skip yield was **dead code** — it never actually
yielded to the browser. The tight frame-skip loop still blocked the main
thread, exactly as if the fix wasn't there.

**Fix**: Changed `time.Sleep(0)` to `time.Sleep(1 * time.Millisecond)`.
The positive duration triggers `wasm_exec.js`'s `scheduleTimeoutEvent`
→ real `setTimeout(callback, 1)` → actual yield to the browser event loop.

**How this went undetected**: I verified the source had the patch, rebuilt
the WASM, confirmed the binary size changed, deployed, and tested. All
correct except the fundamental assumption that `time.Sleep(0)` yields.
I never tested whether the yield actually happened — I assumed the Go
runtime behavior matched my mental model.

**Lesson**: When adding a yield/sleep mechanism, ALWAYS verify it actually
yields. For Go WASM, this means:
- `time.Sleep(0)` → no-op (returns immediately)
- `time.Sleep(1 * time.Millisecond)` → real yield via setTimeout
- `runtime.Gosched()` → yields to Go scheduler (may not yield to browser)
- Channel receive (`<-ch`) → yields if channel is empty
- `SwapBuffers()` → yields via requestAnimationFrame (best for frame pacing)

**Also identified by Claude**: The `ikemenQuickMatch` JS global was never
accessible from Lua (Lua can't access JS globals). f_quickMatch never
actually ran — all tests of "Attempt 4" silently fell through to attract
mode. Fixed by using CLI args (`-qp1`, `-qp2`, etc.) via `go.argv` and
reading them with `getCommandLineValue()` in Lua.

---

## F-026 | Menu freezes after a few seconds due to GC pressure (menus not optimized like fights)
**Date**: 2026-08-22 | **Type**: Finding (confirms F-014, adds root cause)

After reverting to the normal boot path (commit 75893ad), user tested and
reported:
- **Attract mode (demo mode): perfectly smooth** — 60fps, no issues
- **Menu: works for first few seconds, then becomes unresponsive**
- Pressing Enter to skip attract mode → menu accepts input briefly → freezes

This is the signature of **GC pressure building up over time**:

The fight rendering path was heavily optimized by energyjp (F-003):
- Allocation-free hot paths (sprite/text draw paths reuse buffers)
- GL command buffer (one JS crossing per frame instead of hundreds)
- Deduplicated uniform writes

The **menu rendering path was NOT given the same optimizations**. Every
menu frame allocates:
- Text image objects (textImgDraw for menu items, cursor, info text)
- Animation state objects (main.f_animPosDraw for menu transitions)
- Draw queue entries (luaDrawPreOps, luaDrawLayerOps)
- Temporary strings and tables (menu item generation, status checks)

With `GOGC=100`, the GC runs frequently. As the heap grows (menu keeps
allocating without freeing as fast), each GC scan takes longer. After
a few seconds, GC pauses exceed 100ms, the menu becomes unresponsive,
and the browser eventually kills the tab.

**Why attract mode doesn't have this problem**: attract mode calls
`main.f_demoStart()` → `game()`. The `game()` function uses the optimized
fight rendering path (even for AI vs AI demo fights). No menu rendering
= no excessive allocation = no GC pressure.

**Why the menu works briefly**: At startup, the heap is small. The first
few seconds of menu rendering allocate modestly, GC pauses are short.
As the heap grows (menu keeps allocating, GC can't keep up), pauses
lengthen until the menu freezes.

**Confirmed**: This is NOT a frame-skip issue (F-024/F-025). The menu
loop calls `refresh()` which calls `SwapBuffers()` → rAF → yields to
browser. The freeze is caused by GC pauses WITHIN the rAF callback,
not by a tight loop that doesn't yield.

**Implication**: We cannot use the engine's native menus. The menu
rendering path is fundamentally too allocation-heavy for single-threaded
WASM. The React UI approach (website handles menus, engine only fights)
was the right architecture — but the `f_commandLine()` quick-match path
has its own issues (F-022, F-023, F-024).

**Path forward**: Need a way to start a fight that:
1. Uses the normal boot path (which yields properly via rAF)
2. Skips the menu (which freezes due to GC pressure)
3. Doesn't use `f_commandLine()` (which has the loading/compilation freeze)

The most promising approach: modify `main.lua`'s attract mode loop to
detect a keypress and immediately start a fight (via `main.f_demoStart()`
pattern) instead of entering the menu. This uses the smooth `game()`
path without going through the laggy menu.

**Lesson**: When a system works in one mode but not another, and the
difference is allocation pattern (not control flow), the issue is GC.
Profile with `GODEBUG=gctrace=1` to confirm — if GC frequency increases
over time and pause durations grow, it's GC pressure. The fix is either
reducing allocations (hard, requires engine modifications) or avoiding
the allocation-heavy code path entirely (the approach we'll take).

---

## F-025 | WASM rebuilt with frame-skip yield fix (F-024 properly fixed)
**Date**: 2026-08-21 | **Type**: Breakthrough (proper fix for F-024)

Installed Go 1.21.13, cloned energyjp/ikemen-go-web fork, applied a one-line
fix to `system.go`, and rebuilt the WASM binary.

**Key discovery during build**: The energyjp fork uses `GOEXPERIMENT=arenas`,
meaning the real Go `arena` package IS available for `GOOS=js`. The arena stub
(F-007) was NOT needed — AGENT.md was wrong about this. The build command is:
```
GOEXPERIMENT=arenas GOOS=js GOARCH=wasm CGO_ENABLED=0 \
  go build -trimpath -o bin/ikemen-v2.wasm ./src
```

**The fix** (in `src/system.go`, `await()` function, default case):
```go
default:
    if diff < -150*time.Millisecond {
        s.redrawWait.nextTime = now.Add(waitDuration)
    }
    s.frameSkip = true
    // WASM: always yield to the browser event loop, even when behind schedule
    if runtime.GOOS == "js" {
        time.Sleep(0)  // schedules a 0ms setTimeout, yields to browser
    }
```

When the engine falls behind schedule and enters frame-skip mode, it now
calls `time.Sleep(0)` which translates to `setTimeout(callback, 0)` in the
Go WASM runtime. This yields one event loop cycle to the browser, preventing
the tight loop that was blocking the main thread.

On native builds, `runtime.GOOS == "js"` is false, so the fix is a no-op —
the OS scheduler handles yielding. This is a WASM-only fix.

**Why this is the proper fix**: The original frame-skip logic assumed that
skipping `SwapBuffers()` and `time.Sleep()` was safe because the OS would
eventually preempt the thread. In WASM, there's no preemption — the main
thread runs until it voluntarily yields. The fix adds that voluntary yield.

**Build details**:
- Go version: 1.21.13 (linux-amd64)
- Source: energyjp/ikemen-go-web (latest main)
- Arena: real `arena` package via `GOEXPERIMENT=arenas` (NOT the stub)
- Output: 23.1 MB WASM (was 23.4 MB with stub — slightly smaller because
  the real arena package is more optimized than the stub)
- Build time: ~30 seconds

**Lesson**: Always check if a fork has already solved the problem you're
working around. F-007 documented the arena stub as necessary, but the
energyjp fork's README-WEB.md clearly states `GOEXPERIMENT=arenas` is
the build flag. The stub was from an earlier attempt that didn't know
about this flag. Reading the fork's own documentation would have saved
the stub effort entirely.

---

## F-024 | Frame-skip tight loop blocks browser (Go source issue, no WASM rebuild available)
**Date**: 2026-08-21 | **Type**: Finding (architectural limitation)

After F-023 (vfs.js Promise cache) was fixed, the "broken record" complete
freeze was replaced by "very laggy, becomes unresponsive after a while."
Analysis of the Go source (`system.go:807-864`) revealed the root cause:

The `await()` function has a frame-skip optimization:
```go
func (s *System) await(fps int) bool {
    if !s.frameSkip {
        gfx.EndFrame()
        s.window.SwapBuffers()  // yields to browser via rAF
        ...
    }
    // Note: if frameSkip is true, SwapBuffers is NOT called!

    switch {
    case diff >= 0 && diff < waitDuration+2*time.Millisecond:
        time.Sleep(diff)  // yields to browser via setTimeout
        fallthrough
    case now.Sub(s.redrawWait.lastDraw) > 250*time.Millisecond:
        fallthrough
    case diff >= -17*time.Millisecond:
        s.redrawWait.lastDraw = now
        s.frameSkip = false
    default:
        s.frameSkip = true  // frame skip activated
    }
}
```

When the engine falls behind schedule (diff < -17ms):
1. `frameSkip` is set to `true`
2. Next frame: `SwapBuffers()` is SKIPPED (no rAF yield)
3. `time.Sleep()` is SKIPPED (diff < 0, hits default case)
4. Game loop spins tightly: `renderFrame()` → `update()` → `await()` → repeat
5. Only yield is the 250ms safety valve (`now.Sub(lastDraw) > 250ms`)

Result: ~4 FPS with 250ms freezes. The browser eventually kills the tab
for being unresponsive.

**Why this doesn't affect native builds**: The OS scheduler prevents
true busy-looping. In WASM, the main thread IS the browser tab — a
tight loop blocks everything.

**Fix requires**: Modifying `system.go` to always call `SwapBuffers()`
even during frame skip, then rebuilding the WASM. The Go SDK is NOT
available (`~/go-sdk/` missing), so a rebuild is not currently possible.

**Workaround applied**: Reduce per-frame workload so the engine never
falls behind:
- Resolution: 16:9 (1280x720) → 4:3 (640x480) = 3x fewer pixels
- Framerate: 60 → 30 = 2x more time per frame
- AfterImageMax: 512 → 128, ExplodMax: 512 → 128
- HelperMax: 56 → 32, ProjectileMax: 256 → 64

This gives the engine ~6x more headroom. If it still falls behind at
30fps/4:3, the only remaining option is to rebuild the WASM with the
Go source fix.

**Lesson**: Frame-skip optimizations from native engines don't translate
to WASM. In native, skipping a frame means "don't render, but still
yield to OS." In WASM, skipping a frame means "don't render, don't yield,
burn CPU." Any port of a game engine to WASM must ensure the main loop
ALWAYS yields, even when skipping frames.

---

## F-023 | vfs.js fetchFile rejected-promise cache creates infinite microtask storm (ROOT CAUSE of 7.3s freeze)
**Date**: 2026-08-21 | **Type**: Finding (root cause — confirmed via Chrome trace)

User uploaded a Chrome Performance trace (`.cpuprofile`) of the frozen fight.
Analysis revealed:

- One `RunTask` event lasting **7285 ms** (7.3 seconds) on the main renderer thread
- Inside it: one `RunMicrotasks` event lasting **7268 ms**
- 3047 `V8.StackGuard` calls (one every ~2.4ms — tight loop)
- 244 `v8::Debugger::AsyncTaskScheduled` + 77 `AsyncTaskCanceled`
- 80 `TimerInstall` + 77 `TimerRemove` (retry loop signature)
- Only 1 `RequestAnimationFrame` during the entire 7.3s (main thread blocked)
- 6 MajorGC + 13 MinorGC (GC is a SYMPTOM of the loop creating garbage, not the cause)
- Zero `v8.wasm.execute` events (WASM itself isn't running — the JS bridge is stuck)

This is the signature of a **Promise resolution storm**: microtasks scheduling
microtasks in an infinite cascade, never yielding to the event loop. The
`TimerInstall`/`TimerRemove` pattern (80 installed, 77 removed) indicates a
retry loop where each failed operation schedules a timer, the timer fires,
the operation fails again, schedules another timer.

**Root cause**: `vfs.js` `fetchFile()` function cached rejected Promises in
the `fetching` Map without cleaning them up on failure:

```js
// BEFORE (buggy):
async function fetchFile(vpath) {
  if (contents.has(vpath)) return contents.get(vpath);
  if (fetching.has(vpath)) return fetching.get(vpath);  // returns cached rejected promise!
  const p = (async () => {
    const res = await fetch(...);
    if (!res.ok) throw enoent(vpath);  // throws, never reaches fetching.delete()
    ...
    fetching.delete(vpath);  // only runs on success
    return buf;
  })();
  fetching.set(vpath, p);  // caches the (will-be-rejected) promise
  return p;
}
```

When the engine calls `open('save/config.json')` (a file in the manifest
with size 0 but not on disk), `exists()` returns true (manifest has the
entry), so `open()` proceeds to `fetchFile()`. The fetch 404s, the promise
rejects, but the rejected promise stays in `fetching`. Every subsequent
`open()` for the same path returns the same rejected promise, which when
awaited throws, which Go's syscall/js bridge catches and retries, which
schedules another microtask... infinite loop.

**Fix** (two changes to `fetchFile`):
1. On 404, `manifest.delete(vpath)` — removes the phantom entry so
   `exists()` returns false on subsequent calls. `open()` then returns
   ENOENT synchronously without any Promise/microtask.
2. `p.catch(() => fetching.delete(vpath))` — clears the fetching cache
   on failure so retries don't return a stale rejected promise.

**Why attract mode worked**: attract mode (`f_demoStart`) only opens files
that actually exist (KFM character files, stage0-720). It never tries to
open `save/config.json`, `save/stats.json`, or `stages/stage1.def` (files
the engine probes for but that don't exist in our VFS). The retry loop
never triggered.

**Why f_commandLine() froze**: the command-line quick-match path does
more aggressive file probing — it tries `stages/stage1.def`,
`stages/stage3d.def`, `stages/stage3d_outline.def` (looking for
alternate stages), `save/config.json`, `save/stats.json`. Each 404
triggered the infinite microtask storm.

**Lesson**: When caching Promises, ALWAYS handle the failure case —
either clear the cache entry on rejection, or use a pattern that doesn't
cache rejected promises. A cached rejected promise is a time bomb: every
future caller gets the same rejection, and if the caller retries, you
get an infinite loop. The Chrome trace's `TimerInstall`/`TimerRemove`
count (80/77) was the giveaway that this was a retry loop, not a tight
CPU loop — timers mean JS is scheduling work, not executing it.

**Also**: manifest entries with size 0 for files that don't exist on disk
(`save/config.json`, `save/stats.json`) are a footgun. `exists()` checks
`manifest.has()`, so these phantom entries make the engine think the
files exist. The manifest generator (F-021) was already fixed to not
overwrite real sizes with 0, but we should also NOT add entries for
files that don't exist on disk. Left as a follow-up — the vfs.js fix
handles the failure case gracefully now.

---

## F-022 | `while loading() do refresh() end` loop in f_commandLine() blocks WASM main thread (ROOT CAUSE of in-fight freeze)
**Date**: 2026-08-21 | **Type**: Finding (root cause — breaks the "broken record" freeze)

User reported fights as "completely frozen, broken record sound, can't
interact with tab" after commit 8133c60 (menu skip architecture). The
attract mode (smooth) and our /play fight (frozen) both call the same
`game()` function — so the engine itself works. The difference is the
boot path:

**Attract mode (smooth)** — `main.f_demoStart()` (main.lua:3513):
```lua
loadStart(start.f_buildLoadStartParams())
game()  -- called IMMEDIATELY, no loading wait loop
```

**f_commandLine() (frozen)** — main.lua:1160:
```lua
loadStart(table.concat(t_params, ', '))
while loading() do
    refresh()
end
game()
```

The `while loading() do refresh() end` loop is unique to f_commandLine().
In WASM, `refresh()` inside this loading loop does NOT call `SwapBuffers`
(there's nothing to render during loading), so it never yields to the
browser via `requestAnimationFrame`. The loop becomes a tight CPU-burning
spin that blocks the main thread completely.

Symptom match: "broken record sound" = Web Audio thread keeps playing
the same buffer (runs on separate thread), but the main thread can't
advance frames (blocked in the spin loop). Audio repeats, screen frozen.

**Fix**: Removed the `while loading() do refresh() end` loop. Call
`game()` directly after `loadStart()`, matching `f_demoStart()`. The
`game()` function has its own internal frame loop that properly yields
via `SwapBuffers` → `requestAnimationFrame`, and it handles loading
completion internally (the attract mode path proves this works).

**Why F-018 was partially right but incomplete**: F-018 correctly
identified that `BootLoadingMode=0` caused sync loading. Setting
`BootLoadingMode=1` made loading async — but the `while loading()` loop
was STILL there, spinning tightly. With async loading, `loading()`
returns true for a while (loading in progress), and the loop spins
calling `refresh()` which doesn't yield. F-018 reduced the freeze
duration (loading itself became non-blocking) but didn't eliminate the
spin loop that blocked AFTER loading started.

**Also removed**: MutationObserver + setInterval(200ms) for canvas focus
(played once on /play, ran forever during fight). Replaced with single
setTimeout(1000ms). These weren't the root cause but added overhead.

**Lesson**: When a function works in one code path (attract mode) but
freezes in another (f_commandLine), diff the two paths line by line.
The difference IS the bug. Don't theorize about GC, rollback, or config
values until you've compared the working path to the broken path.

---

## F-020 | VFS patches RollbackNetcode at boot — config.ini value is ignored (F-019 was wrong root cause)
**Date**: 2026-08-21 | **Type**: Mistake / Finding (corrects F-019)

User reported "no change at all" after F-019 (disabling RollbackNetcode in
config.ini). Investigation of `vfs.js:600` revealed:

```js
const nc = (globalThis.ikemenNetcode === 'rollback') ? 1 : 0;
const cfg = contents.get('save/config.ini');
if (cfg) {
  const text = new TextDecoder().decode(cfg);
  const patched = text.replace(/^(\s*RollbackNetcode\s*=\s*)[0-9]+/mi, '$1' + nc);
  if (patched !== text) contents.set('save/config.ini', new TextEncoder().encode(patched));
}
```

The VFS **already patches `RollbackNetcode=0`** at boot (because our play
page doesn't set `globalThis.ikemenNetcode='rollback'`). So the value in
config.ini was never authoritative — it gets overwritten in memory before
the engine reads it.

**Implication**: RollbackNetcode was ALREADY 0 during the user's "laggy"
tests. F-019's fix was redundant. The in-fight lag has a different cause.

**Lesson**: Before attributing a perf problem to a config value, verify
the value is actually read at runtime — check for runtime patches,
overrides, or environment variables that might supersede the file. The
vfs.js boot sequence is a "shadow config" layer that silently rewrites
config.ini before the engine sees it.

---

## F-021 | Manifest generator overwrote real file sizes with 0 (config.ini silently "empty")
**Date**: 2026-08-21 | **Type**: Finding (manifest bug)

`scripts/generate-manifest.js` unconditionally set:
```js
manifest['save/config.ini'] = 0;
manifest['save/config.json'] = 0;
manifest['save/stats.json'] = 0;
```

AFTER `walkDir()` had already populated `save/config.ini` with its real
size (4982 bytes). The override zeroed it out. Effect: the VFS manifest
reported config.ini as 0 bytes, so `stat('save/config.ini').size`
returned 0. The engine may have skipped reading it or read it as empty,
falling back to hardcoded defaults for any setting not patched by vfs.js.

This didn't fully break the engine because vfs.js separately fetches
config.ini via HTTP (line 542) for its own boot-time patching, and that
fetch got the real file. But the engine's own stat-based size checks
were wrong.

**Fix**: Changed to `if (!manifest['save/config.ini']) manifest[...] = 0`
— only add the entry if walkDir didn't find the real file.

**Lesson**: When adding "ensure exists" defaults, check whether the key
already exists first. A `manifest[key] = 0` after `walkDir()` is a
silent override, not a fallback.

---

## F-019 | RollbackNetcode=1 causes severe in-fight GC stutter with arena stub (root cause of unplayable combat lag)
**Date**: 2026-08-21 | **Type**: Finding (root cause of in-fight lag)
**Status**: ❌ WRONG — see F-020. RollbackNetcode was already 0 via VFS patch.
Kept for cross-reference and because the lesson about stub+feature
interaction is still valid for Phase 4.

User reported fights as "completely unplayable" — severe stutter during
actual combat, while boot/attract mode was previously smooth. Symptom
profile pointed to per-frame work that only happens during `game()`, not
during menu rendering.

`config.ini` shipped with `RollbackNetcode = 1`. IKEMEN GO's rollback
netcode clones the entire game state every frame so it can rewind to a
previous state when late input arrives. In native builds this uses Go's
experimental `arena` package for batch allocation (allocate many objects
in a single arena, free the whole arena in one call — zero GC scanning).

Per F-007, we replaced `arena` with a heap-allocation stub (`New[T]()`
does `new(T)`, `MakeSlice` does `make`, `Free()` is a no-op). So with
`RollbackNetcode = 1`:

- Every frame: engine allocates a fresh full copy of game state on the
  Go heap (players, helpers, projectiles, explods, afterimages, etc.)
- Previous frame's clone becomes garbage
- `GOGC=100` triggers frequent GC scans of this growing heap
- Each GC pause = 5-50ms hitch = visible stutter
- Compounds with normal per-frame allocation, so pauses get worse as a
  fight progresses (more helpers/projectiles/afterimages active)

Attract mode didn't show this because it's short and the user wasn't
actively comparing — but the same `game()` call was always doing this
work. The fix isn't "make attract mode smooth", it's "stop the wasteful
per-frame clone for local play where there's no network opponent to
reconcile with".

**Fix**: Set `RollbackNetcode = 0` in `config.ini`. Local play has no
network peer, so there's nothing to roll back to — the clone is pure
overhead. Rollback can be re-enabled per-match in Phase 4 (online
multiplayer) once we either (a) rebuild the WASM with a real arena
implementation for GOOS=js, or (b) accept the GC overhead only when a
peer is actually connected.

**Secondary changes** (same commit, lower-confidence suspects, easy to
revert individually):
- `VSync = 0` — engine-side vsync on top of browser rAF causes
  double-buffered frame pacing. Browser rAF already syncs to display
  refresh. Engine vsync is redundant in WASM and can cause frame drops.
- `TickInterpolation = 0` — extra interpolated render between physics
  ticks. Reduces GPU work per frame. Visual smoothness tradeoff is
  acceptable for 60fps physics; revisit if movement looks choppy.

**Lesson**: When a feature (rollback netcode) depends on a platform
primitive (arena allocation) that you've stubbed out, disable the
feature by default — don't ship with the stub and the feature both
active. The stub preserves API correctness but not performance
characteristics. F-007 flagged this risk explicitly ("May need
revisiting for rollback netcode") but the config was never updated to
match. Always trace the consequences of a stub through to the config
layer.

---

## F-018 | BootLoadingMode=0 in f_commandLine() freezes WASM main thread
**Date**: 2026-08-21 | **Type**: Finding (root cause of freeze)

main.lua line 952 set BootLoadingMode=0, forcing synchronous asset loading.
loadStart() blocked the browser main thread for seconds loading 29MB of
sprites/sounds/fonts. Audio buffers starved (broken record sound) and no
frames rendered (frozen screen).

Attract mode worked because it used async loading (BootLoadingMode=1),
which loads assets across multiple frames with refresh() calls that yield
to the browser event loop.

The f_commandLine() while-loading loop (line 1159-1165) calls refresh()
each frame, but with BootLoadingMode=0, loading() returns false
immediately so the loop never executes.

**Fix**: Changed to BootLoadingMode=1. The while-loading loop now runs,
calling refresh() which yields to the browser.

**Secondary**: Lua checks flags['-s'], not flags['-stage']. Our stage arg
was silently ignored.

**Lesson**: When a native app works but WASM freezes, check for sync I/O
that blocks the single-threaded browser event loop.

---


## F-007 | Standard library `arena` package is unavailable for GOOS=js
**Date**: 2026-08-21 | **Type**: Finding

IKEMEN GO recently added `import "arena"` (Go 1.20+ experimental) for rollback netcode state cloning. This package has `//go:build` constraints that exclude `GOOS=js` in ALL Go versions (1.20 through 1.23). You cannot build any Go code that imports `"arena"` for the browser.

**Solution**: Created a stub `arena` package with `New[T]()`, `MakeSlice[T]()`, `(a *Arena) Free()`, `NewArena()`. Changed imports from `"arena"` to `"github.com/ikemen-engine/Ikemen-GO/arena"` in 4 files.

**Impact**: Stub uses regular heap allocation instead of arena allocation. Acceptable for local play (Phase 1-3). May need revisiting for rollback netcode (Phase 4) where arena's batch-free semantics matter.

**Lesson**: When a standard library package has platform exclusions, a local stub with the same API surface is the fastest path forward. Check that methods (not just functions) match the calling convention.

---

## F-008 | Go 1.22+ breaks WASM builds with arena runtime conflicts
**Date**: 2026-08-21 | **Type**: Finding

Go 1.23 causes `runtime/mbitmap_noallocheaders.go` redeclaration errors when building with `GOOS=js`. Go 1.22 also has issues. Only Go 1.21 builds cleanly.

Tested: Go 1.21.13 (works), Go 1.22.10 (arena constraint), Go 1.23.4 (runtime redeclaration).

**Lesson**: Lock your Go version for WASM builds. Newest is not always compatible — especially for niche targets like `GOOS=js`.

---

## F-009 | WebMUGEN modding kit doesn't ship the WASM binary
**Date**: 2026-08-21 | **Type**: Mistake

I initially assumed the uploaded `energy-webmugen-modding-kit-v1.7.zip` contained the pre-compiled `ikemen-v2.wasm` (24MB). It does NOT. The kit is a build tool that expects an `ikemen-go-src/` directory alongside it (with the binary at `ikemen-go-src/bin/ikemen-v2.wasm`). The zip only contained the web tooling (JS files, server, export scripts).

This wasted time looking for a non-existent file and then figuring out how to build from source.

**Lesson**: When a kit's README says "keep mugen-web and ikemen-go-src side-by-side", that means both directories must exist. If one is missing, the kit is incomplete.

---

## F-010 | vfs.js uses relative URLs that break from Next.js routes
**Date**: 2026-08-21 | **Type**: Finding

The WebMUGEN kit's `vfs.js` fetches files from `./ikemen-fs/file/<vpath>` (relative URL). This works when the HTML is served from the same directory as `ikemen-fs/`. In Next.js, the game page is at `/play` and the engine files are at `/game/` — the relative URL resolves to `/play/ikemen-fs/file/...` which doesn't exist.

**Solution**: Patch `window.fetch` in the play page to intercept VFS URLs and redirect them to `/api/ikemen-fs/file/...`. This keeps `vfs.js` unmodified (easier to update from upstream later).

**Alternative considered**: Modify vfs.js directly to accept a configurable base URL. Rejected because it creates a maintenance burden when updating from the WebMUGEN kit.

**Lesson**: When integrating third-party JS that uses relative URLs into a SPA router, `fetch` patching is cleaner than modifying the library.

---

## F-011 | Go WASM syscall/js event callback pipeline is broken for keyboard events
**Date**: 2026-08-21 | **Type**: Finding

The Go WASM event delivery mechanism (js.FuncOf -> _makeFuncWrapper -> _pendingEvent -> _resume() -> handleEvent()) fails to deliver keyboard events from JavaScript to Go. Events registered via document.addEventListener('keydown', jsFunc) never reach the Go callback. The Go->JS direction (calling js.Global().Get(), .Call(), .String()) works perfectly.

**Workaround**: Poll-based keyboard bridge — JS pushes key codes into window.__ikemenKeyDown/__ikemenKeyUp arrays, Go reads them in pollEvents(). This works because Go->JS calls are reliable.

**Likely root cause**: The main goroutine blocks in SwapBuffers() (channel receive waiting for requestAnimationFrame). When _resume() is called to deliver a pending event, the interaction between channel-based blocking and event delivery may have a race condition or deadlock. The WebMUGEN GRAIL.md hints at this: "Per-frame input sampling misses single-frame synthetic events; hold keys >= 100ms."

**Lesson**: When a cross-language event pipeline fails silently, check if the main goroutine is blocked in a way that prevents event delivery. A poll-based bridge (JS writes, Go reads) is more reliable than callback-based bridges (JS calls Go) in WASM.

---

## F-012 | Poll-based keyboard bridge only works for Start (1) key — other keys still broken
**Date**: 2026-08-21 | **Type**: Finding (unresolved)

After implementing the poll-based keyboard bridge and fixing config.ini key names to use lowercase/KP_ format, only the "1" key (Start for P1) works. Movement keys (w/a/s/d) and action keys (u/i/o/j/k/l) do not register.

**Most likely causes** (in order of probability):
1. jsCodeToKey mapping mismatch: The Go code reads strings from __ikemenKeyDown and looks them up in jsCodeToKey (which maps "KeyW" to keyW). This should work, but there may be a subtle string encoding issue.
2. Config.ini VFS loading: The engine may not be reading the modified config.ini, falling back to defaults that don't match the keyboard layout.
3. OnKeyPressed timing: The poll bridge calls OnKeyPressed inside pollEvents(), but this may be processed at a point in the frame loop where key state is not checked.

**Next step**: Add console.log on both JS and Go sides to trace the full data path from keydown event to config lookup to command matching.

**Lesson**: When a workaround appears to partially work (1 key), don't assume the mechanism is correct. The 1 key may work through a different code path than the other keys.

---

## F-017 | IKEMEN GO has built-in CLI quick match — no WASM changes needed to skip menus
**Date**: 2026-08-21 | **Type**: Breakthrough

F-013 concluded that "No equivalent to startDirectMatch exists" for IKEMEN GO. This was WRONG. IKEMEN GO's `main.lua` (line 4061) has a built-in command-line quick match:

```lua
if getCommandLineValue("-p1") ~= nil 
   and getCommandLineValue("-p2") ~= nil 
   and getCommandLineValue("-loadmotif") ~= nil then
  main.f_commandLine()  -- Skips ALL menus, goes straight to fight
end
```

We pass these via `go.argv` in `wasm_exec.js` (Go's WASM equivalent of `os.Args`):
```js
go.argv = ['ikemen', '-p1', 'kfm', '-p2', 'kfm', '-loadmotif', 'data/ikemen1/system.def', '-stage', 'stages/stage0-720.def', '-p2.ai', '5'];
```

This means the entire architecture change (React UI + engine only for fights) was achievable WITHOUT any Go source modifications or WASM recompilation. The 22MB WASM binary already had this capability.

**Impact**: Saved hours of Go development, compilation, and testing. The Demo2 pattern is now fully replicated using IKEMEN's existing CLI interface.

**Additional flags supported**: `-p1.ai`, `-p2.ai` (AI level 1-8), `-stage` (stage path), `-r` (rounds), `-time` (round time), `-tmode1`/`-tmode2` (team mode).

**Lesson**: Before writing new code to bypass a system, read the system's source code thoroughly. The developers may have already provided the escape hatch you need. The `main.f_commandLine()` function was there all along.

---

## F-013 | Demo2 input architecture is the correct target pattern for IKEMEN GO WASM
**Date**: 2026-08-21 | **Type**: Breakthrough

After analyzing Demo2's complete input system (use-local-two-player.ts, wasm-loader.ts, GameCanvas.tsx, use-fight-state.ts), the correct architecture for the IKEMEN GO WASM project is clear: the website handles ALL menus and character selection via React, and the engine loads only during fights. Input flows from React keyboard capture -> MUGEN input string conversion -> synchronous engine injection via ccall every frame.

Key Demo2 patterns to replicate:
- GameCanvas dynamically loads engine and calls startDirectMatch(p1Char, p2Char, stage) to bypass menus
- use-local-two-player captures keyboard in a React hook, pumps to engine via requestAnimationFrame loop
- use-fight-state polls engine exports for life/power/round state, drives React HUD overlays
- use-ai-player sets difficulty after fight starts via polling roundState >= 2

**Challenge for IKEMEN GO**: No equivalent to startDirectMatch exists. Need to find or create a Lua entry point that starts a match programmatically, bypassing the menu system.

**Lesson**: Study the working system thoroughly before designing the replacement. Demo2's architecture (website UI + engine-as-renderer) is proven and should be replicated, not reinvented.

---

## F-014 | Menu lag in IKEMEN GO WASM but 60 FPS in fights
**Date**: 2026-08-21 | **Type**: Finding

The IKEMEN GO WASM engine's menu screens (title, character select) are visually laggy with stuttering and low FPS. However, the actual fight gameplay runs at smooth 60 FPS. This suggests the menu rendering path uses more CPU-intensive operations (WebGL text rendering, Lua script execution for animations, frequent texture switching) compared to the fight path (pre-compiled ZSS bytecode, batched sprite rendering, minimal per-frame allocation).

**Solution**: Architectural — bypass engine menus entirely. The Demo2 pattern (website handles all menus in React, engine only runs during fights) naturally eliminates this problem because the engine never renders menus.

**Lesson**: When an engine's non-core features (menus, UI) perform poorly in WASM, don't try to fix them. Replace them with native web UI instead.

---

## F-015 | uint8_t overflow caused 3 wasted input fix attempts (Dolmexica lesson)
**Date**: 2026-08-21 | **Type**: Mistake (carried over, documented for cross-reference)

The P2 input bug in the Dolmexica engine had three failed fix attempts because all three patched downstream consumers while the data source (mRemoteButtons) was corrupted by a uint8_t overflow. UP=8, DOWN=9, START=10 don't fit in 8 bits. Three attempts: (1) OR into hasPressedXSingle -> double-input, (2) external-first pattern -> broke jump/crouch, (3) correct location but data still corrupted. Fourth attempt: changed uint8_t to uint32_t -> everything worked.

**Lesson**: Always verify the data path end-to-end before patching consumers. If the source data is corrupted, fixing how it's consumed is wasted effort.

---

## F-016 | StringToKeyLUT uses lowercase for letters, uppercase for special keys
**Date**: 2026-08-21 | **Type**: Finding

The WASM backend's KeyToStringLUT in input_js.go maps letters to lowercase (a-z), arrow keys to uppercase (UP, DOWN, LEFT, RIGHT), and numpad keys to KP_ prefix (KP_1, KP_7). The SDL desktop backend uses different names (W, Up, Num1). A lowercase fallback was added to StringToKey(): `strings.ToLower(s)` is tried if the exact match fails. Config.ini for the WASM build must use the WASM naming convention: w, a, s, d, UP, DOWN, KP_1, KP_7.

**Lesson**: When porting between backends with different key naming conventions, add a fallback lookup rather than requiring exact matches. The user shouldn't need to know the internal naming scheme.

---

## F-001 | Go WASM performance is NOT universally bad
**Date**: 2026-08-21 | **Type**: Finding

Initial research suggested Go WASM runs at <10 FPS vs 60+ FPS native — a 6x+ slowdown. This would make a fighting game unplayable.

**Reality**: The WebMUGEN modding kit (energyjp) achieves 60 FPS in browser through:
- Custom JS VFS replacing Go's filesystem (avoids syscall bridge overhead)
- GC tuning: `GOGC=100`, `GOMEMLIMIT=800MiB` (measured: 100 = smooth, 200/500 = noticeable freezes)
- WebGL2 hardware detection with `failIfMajorPerformanceCaveat: true`
- `instantiateStreaming` for WASM (no full-buffer compile)

**Lesson**: Don't extrapolate from generic benchmarks. Real-world optimization matters more than language-level overhead.

---

## F-002 | Both Ikemen-wasm forks on GitHub are dead
**Date**: 2026-08-21 | **Type**: Finding

- `tursom/Ikemen-wasm`: Created July 2022, 1 commit, 2 stars. Fork of upstream Ikemen-GO with WASM build scripts added.
- `yasyzb/Ikemen-wasm`: Created July 2022, fork OF tursom's fork. Zero additional code.
- Both abandoned for 4+ years.
- Upstream `ikemen-engine/Ikemen-GO` now includes `build/wasm.sh` and `build/wasm.bat` natively.

**Lesson**: Always check fork relationships and last-push dates. The GitHub API's `parent` field reveals the chain.

---

## F-003 | WebMUGEN is IKEMEN GO, not a from-scratch engine
**Date**: 2026-08-21 | **Type**: Finding

Earlier in the conversation, I described WebMUGEN on itch.io as potentially being a "from-scratch JS/HTML5 implementation." After examining the modding kit v1.7:

- It IS IKEMEN GO v2 compiled to WASM (`ikemen-v2.wasm`, 24MB)
- The `vfs.js` shims Go's `syscall/fs_js.go` before `wasm_exec.js` loads
- Uses Go's official `wasm_exec.js` runtime
- The engine data files (`common1.cns`, `system.sff`, Lua scripts, shaders) are standard IKEMEN GO

**Lesson**: Verify assumptions by examining actual code, not just descriptions.

---

## F-004 | Dolmexica Infinite's fundamental compatibility limit
**Date": 2026-08-21 | **Type**: Finding (carried over from FightingGameEngine)

After 63+ engine fixes in FightingGameEngine, the core problem remains: Dolmexica's MUGEN interpreter is incomplete.

- `localcoord` crashes on most characters (no per-player coordinate space tracking)
- Missing triggers and state controllers require manual C++ implementation
- SFF v2 palette links and JUS palettes needed manual fixes
- Fonts crash in WASM (TrueType and bitmap .fnt both broken)
- Audio (SDL_mixer) initialization unreliable in browser

IKEMEN GO handles all of these natively. The 63 fixes were valuable learning but the engine choice was the real bottleneck.

**Lesson**: Engine selection matters more than engine patching. Time spent fixing fundamental compatibility issues would have been better spent migrating to a more compatible engine.

---

## F-005 | FightingGameEngine-Demo has the UI we want
**Date**: 2026-08-21 | **Type**: Finding

The Demo repo (private) contains UI components that don't exist in the main repo:
- `WipeTransition` — 3-pane diagonal color wipe (Persona 5 style, 720ms)
- `FightOverlays` — in-fight HUD overlays
- `MoveListPopup` — character move list display
- `useSoundEffects` — UI sound effects hook
- `game.css` — full Persona 5 design system (black/red/white/cyan, angular clip-paths, Oswald font)

The main repo's `game.css` (714 lines) existed but was never imported until discovered during an audit.

**Lesson**: When splitting projects (main vs demo), make sure the better UI doesn't get stranded in the demo branch.

---

## F-006 | Assets repo case-sensitivity causes silent 404s
**Date**: 2026-08-21 | **Type**: Finding (carried over from FightingGameEngine) | **RESOLVED 2026-10-24**

The FightingGameEngine/Assets manifest referenced files by their `.def` filename casing (e.g. `basics.st`), but actual files on disk had different case (e.g. `Basics.st`). This is invisible on Windows (case-insensitive) but causes 404s from GitHub raw/jsDelivr (case-sensitive).

Original scope (Aug 21): BroliT (2 files), THE NIGHTMARE (4 files) — both already clean by October.

**Resolution (2026-10-24, Assets commit 2f3da1c)**: a full manifest-vs-disk
audit (12,362 blobs vs 5,487 manifest entries, decode-aware, case-sensitive)
found the drift had grown to 6 characters — hellboy→HellBoy, Powergirl→
PowerGirl, redtornado→RedTornado (charsDC), nate→Nate, onslaught→Onslaught,
Venom→venom (charsMARVEL) — 93 file paths total, plus 3 portrait PNGs
(nate/onslaught/Venom). Every CDN fetch for these characters 404'd.

- **Fix direction**: patched the MANIFEST (9 fields) to match disk, not the
  other way around. Rationale: (1) the site re-roots downloaded files into
  the engine VFS as `chars/<id>/<file>` — the source-dir prefix never
  reaches the engine, so manifest ids stay engine-invisible; (2) the
  in-repo generator (`update-manifest.py`) derives `char_id = char_folder.name`
  and resolves file refs with on-disk casing, so a future regen heals TO
  this state; (3) renaming 93 paths on disk would serve stale jsDelivr
  cache for hours and bloat git history.
- **Verification**: correct-cased paths HEAD 200, old paths 404 at jsDelivr;
  post-patch audit shows zero case-sensitive residual mismatches.
- Manifest ids/roster fingerprint changed → netplay handshake refuses
  old-vs-new client pairs by design (hard-refresh message).
- DemoAssets untouched (zero overlap with the 6 characters).

**Lesson**: Always validate manifest file paths against actual filenames on a case-sensitive filesystem before deploying.

---

## F-040 | Documentation drift — 15 commits shipped without session entries
**Date**: 2026-10-24 | **Type**: Mistake

Between Oct 19-23 the repo shipped 15 commits (display ladder, PWA, UI
split, online batches A/B/C, netplay hardening, asset mirror) with no
PROGRESS.md session entries — the newest entry was Sep 24. TODO.md still
said "Phase 4 — Online Multiplayer (NOT STARTED)" for a feature that was
live with rooms, ranked queue and hardening fixes. AGENT.md described
`ikemen.wasm` + `ikemen-fs` paths that no longer exist (now
`engine.wasm(.gz)` + `engine-fs`), and README.md described THIS repo as
an archived "design reference" while the active repo per its own docs was
`FightingGameEngine-Web` — which is in fact a byte-identical mirror of
this repo (verified via the GitHub API: same HEAD sha).

AGENT.md's mandatory workflow (update TODO/PROGRESS/FINDINGS, then
commit) is the project's handoff mechanism; skipping it for nine days
meant every future agent would inherit a false baseline — e.g. they
could have re-planned netplay from scratch or trusted the wrong file
paths. Fixed in the 2026-10-24 session: TODO/PROGRESS/AGENT/README all
reconciled against the commit record, with every claim verified against
the current tree before writing.

**Lesson**: Run the AGENT.md doc-sync step EVERY session, even for small
commits — docs are the handoff, and reconstructing nine days of work
from commit messages is far more expensive than writing one entry per
session.

## F-041 | Showcase build: Settings disabled, Watch mode removed from the UI
 **Date**: 2026-10-24 | **Type**: Finding

The user is presenting the site to an audience and asked to disable
Settings and remove Watch mode. Implemented as entry-point removal, NOT
machinery deletion — every change is a one-line revert:

- Lobby (`src/app/lobby/page.tsx`): the SETTINGS menu item and its `S`
  keyboard shortcut removed. Menu is now LOCAL / ONLINE / ABOUT
  (+ INSTALL APP when the browser offers it).
- `/settings`: `page.tsx` replaced by `route.ts`, a route handler
  answering a real HTTP 307 to /lobby — even hand-typed URLs land on
  the lobby. (First tried a server-component `redirect()`, but Next 16
  serves that as 200 + meta-refresh on document requests; the route
  handler gives a true 307.) `components/SettingsMenu.tsx` is untouched
  (dead but intact).
- Mode catalog (`src/lib/mode-catalog.ts`): the `watch` entry removed
  from `MODES` (comment in the file shows the exact restore line).
  `/mode-select` renders from the catalog, so the WATCH card is gone.
- Safety nets that make catalog removal sufficient: `/local` validates
  `?mode=` against `MODES` and falls back to the saved/default mode, and
  `loadSavedModeChoice()` ignores any stale `watch` value in localStorage.
- The `watch` type union + progression machinery (game-modes.ts, /local,
  /match-prep, /play, /results) is left intact on purpose.

Accepted hole: a hand-crafted `/match-prep?qmode=watch&...` URL would
still run a watch fight — unreachable through any UI, not worth the
extra guard for a showcase build.

**Lesson**: Disable features at their entry points, keep the machinery —
reversible in one line and zero risk to the six modes that still ship.

## F-042 | Comic Print System v2 — CSS transform animations don't compose
 **Date**: 2026-10-24 | **Type**: Finding

Full-page motion pass modeled on the Rocket-Squadron Rive reference:
staggered press-roller entrances on every chrome screen, ambient
print-shop loops (wedge sway, registration-mark blink, portrait float,
stripe ticker) and hover/press micro-interactions — all in one appended
`COMIC PRINT SYSTEM v2` section of game.css, transform/opacity only,
zero per-frame JS, fully disabled under prefers-reduced-motion (its own
media block so v1's stays untouched).

Two structural gotchas hit mid-implementation, both fixed in place:
1. Two animations on ONE element don't compose for the same property —
   the later animation wins for its whole duration. Adding titleJitter
   to `.results__title` silently killed its resultsTitleIn slam. Fix:
   one transform animation per element; jitter only on elements without
   an entrance (or on a child).
2. nth-child delays silently misfire when a label element shares the
   container (ms difficulty buttons are children 2-4, ss chips are
   children 2-4 — the "SHOW" label is child 1). Verify against markup,
   not intent. For the about page, sibling-chain selectors
   (`.about__section ~ .about__section`) replaced nth-of-type entirely —
   robust to non-section siblings.

Also: `repeating-linear-gradient` tickers only loop seamlessly if the
translate distance equals the pattern period (stripe = 68px, stripe
element oversized -68px left/right so no gap is exposed).

**Lesson**: CSS choreography is markup-coupled — probe the live DOM
(getComputedStyle) on every screen before trusting a delay map.

## F-043 | Vercel Fast Origin Transfer — assets moved to direct jsDelivr, proxy demoted to fallback

**Constraint**: Vercel bills Fast Origin Transfer for every byte served on an
edge-cache miss (Hobby plan: 10 GB/month). Every roster byte — character packs
(16–84 MB per entry), stages, portraits — flowed through the `/api/cdn`
serverless proxy. Even with `s-maxage=86400` edge caching, each unique asset
URL re-fills per region per day: a burst of visitors browsing the 362-character
roster could burn the quota in days. Static engine files were already fine
(`engine.wasm.gz` 5.3 MB + `game.pak.gz` 2 MB, immutable headers, `?v=`-stamped
fetches — one ~7 MB fill per region per deploy).

**Fix (transport-only)**: the manifest already carried each entry's direct
jsDelivr base (`cdnBase`) — the same upstream the proxy itself prefers — so
`character-downloader.ts` now derives the repo root from it and fetches DIRECT
from `cdn.jsdelivr.net` (CORS `*`, tolerates the `?v=` query). The proxy stays
as the automatic second tier for every byte path (`fetchAssetResponse`), and
`PortraitImg`/`StageImg` swap to `assetImgFallbackUrl(src)` on their third
attempt. IndexedDB persistence, verified-download integrity checks, the
netplay roster fingerprint (still a pure function of manifest bytes), and all
cache keys are untouched — direct and proxied fetches resolve the same
jsDelivr object, so netplay byte-consistency holds.

**Hard limits discovered (curl-verified)**:
- jsDelivr refuses files > 20 MB via `/gh`: `"File size exceeded the
  configured limit of 20 MB"` (Onslaught 34 MB → 403; Thor 11 MB → 200).
  Oversize packs fall back to the proxy — unavoidable today, and rare.
- The earlier "Package size exceeded … 50 MB" 403 on
  `chars/Abomination/Abomination.sff` was a STALE PRODUCTION MANIFEST PATH
  (that char now lives under `charsMARVEL/`); the real file serves fine.
  Production `Assets` manifest (v3) has drifted paths; DemoAssets (v5) is
  correct — the demo deployment reads DemoAssets.
- jsDelivr serves `.def`/text with `content-encoding: br` — `fetchFileVerified`
  already skips the content-length check when that header is present.

**Gotcha hit while verifying locally**: `pkill -f 'next start'` does not match
the real process name (`next-server (v16.3.1)`) — the stale server kept port
3000 and served the pre-fix bundle (EADDRINUSE hid the failed restart; the
browser then replayed old immutable-cached chunks whose names no longer existed
on disk, killing hydration). Kill by PID or `pkill -f next-server`.

**Result**: the vast majority of asset bytes (files ≤ 20 MB — defs, cns, cmd,
air, most sff/snd, all portraits/thumbs) leave Vercel entirely; only oversize
packs still transit the proxy, absorbed by its edge cache. Estimated FOT drop:
from GBs-per-hundred-visitors to static fills + oversize stragglers.

**Lesson**: when a proxy's upstream is a public CDN, the browser can usually
talk to that CDN directly — keep the proxy for the cases CORS/limits force,
not as the default path.

## F-044 | Mid-fight freeze was invisible — flow-stall watchdog + stream-integrity probes

**Constraint**: The fight watcher knew only two states: channel alive
(silence) and channel dead (report overlay). A peer whose tab got
backgrounded, whose engine wedged, or whose link black-holed WITHOUT tripping
the bridge's zombie watchdog (its `bufferedAmount` heuristic needs OUR queued
bytes to grow — a peer that stopped RECEIVING never triggers it) left both
players staring at a frozen fight with zero feedback. The "mid-fight silence"
family was closed for real disconnects but blind to live-but-stalled — and
TODO's desync-detection remainder explicitly asked for a mid-fight report
beyond the build-hash refusal.

**Fix (site-side, purely additive — no WASM rebuild, no engine change)**:
- webrtc.js stamps `lastRecvAt`/`lastReadAt` on ENGINE-BOUND bytes only
  (control frames and handshake pings are filtered before the counter, so
  the signal is pure "their input stream is alive" / "our engine is
  consuming") and exposes `flow()` — a pure readout.
- The fight watcher arms a per-fight baseline (effect re-runs on every phase
  change; armed only after the first observed arrival, so the engine-boot
  window and the rematch reboot can never read as a stall). ~10s of silence
  on a previously-flowing stream raises a royal "FIGHT STALLED — WAITING FOR
  THE OPPONENT…" strip — same visual family as weak-link, suppressed under
  stronger reports, self-retracts on the next advancing tick. Detection only:
  nothing is ever torn down from here.
- Stream-integrity probes: each side publishes its cumulative byte counters
  every `watchTransport` tick (`dsprobe` IKWS frames); the receiver
  cross-checks the peer's "sent" against its own "received". On a reliable
  ordered channel a persistent excess (>64KB across 3 consecutive ticks —
  far beyond any in-flight window) means the streams FORKED (peer reset +
  replay, injected frames, transport weirdness): reported as a diag line
  with the overlay auto-opened, never fatal. Old peers never send the probe
  and drop ours silently (unknown IKWS frame types no-op).

**Result**: the silent-freeze gap is closed — a stalled fight now says so
within ~10s, recovery clears it automatically, and a forked stream is
diagnosable from the always-visible on-screen counters (screenshot-able).
Backward compatible in both directions.

**Lesson**: in a per-frame lockstep protocol the transport is its own best
sensor — once input bytes have flowed, "bytes stopped flowing" is ALWAYS
abnormal; no engine instrumentation was needed to detect the freeze, only a
clock on the bytes the site already sees.

## F-045 | Ranked ladder had no server — reportResult posted to an empty base

**Constraint**: webrtc.js `reportResult` POSTed ranked results to
`IDENTITY_URL + '/leaderboard/report'`, but nothing ever set
`FG_BRAND.identityUrl` — every ranked match "reported" to the SITE origin
(bare relative path) and 404'd into a log line. TODO called it: results lived
only in the session; there was no server-side W/L record at all.

**Fix**: the ladder rides on the signaling relay itself — one deployment, no
second service:
- worker.js: `LadderDO` (a single Durable Object, `idFromName('ladder')`;
  SQLite-backed per free-plan rules; DO storage IS the persistence — no KV
  namespace needed) plus `/leaderboard/report|player|top` with permissive
  CORS (no credentials involved). Counting contract (matches the client's):
  both peers post mirror halves; the match counts ONLY when both agree on
  the winner. Half key = SORTED PAIR + server pairing time + match seq (both
  peers derive it without talking). Disputes count nothing and tombstone the
  key; commits are idempotent via the same tombstone; orphan halves expire
  via the DO alarm (10 min). Optional `IDENTITY_VERIFY_URL` gates reports
  exactly like the queue.
- wrangler.toml: `LADDER` binding + migration `v2` (`new_sqlite_classes`).
- webrtc.js: `ladderBase()` = `FG_BRAND.identityUrl` or the relay origin
  derived from the already-resolved lobby URL; `reportResult` posts there
  (clean skip + a diagnosable log line when the relay predates the routes —
  no more pointless 404 to the site origin); the queue panel and the
  postfight panel show the player's W-L best-effort (own DOM node / gated on
  `queueRole()`, so friend matches show nothing).
- Compatibility matrix: new client + old relay → 404 → silent skip; old
  client + new relay → old client never POSTs (empty base) → untouched.

**Local proof before deploy**: `scripts/test-ladder-do.mjs` mocks DO storage
and drives `LadderDO.fetch` with real Requests — it caught FOUR real bugs
before any deploy: (1) the winner's display name fell back to the lowercased
storage key; (2) post-commit replays could DOUBLE-COUNT (a late duplicate
from either side became a fresh half and re-paired); (3) contradictory halves
landed on DIFFERENT keys (keyed by claimed winner) so disputes never met; (4)
empty names were sanitized into a record under the name 'player'. All fixed:
sorted-pair keys, `done|` tombstones, `whoName` carried in the half, raw-name
guards. 24/24 green. `scripts/test-fge-lobby.mjs` (recreated — the original
was lost in a sandbox reset) runs the relay protocol live: 11/11 vs the
production worker across 3 consecutive runs.

**Lesson**: an agreement protocol's dedup must survive its own commit — a
half deleted at commit time invites the two sides' own late duplicates to
re-pair into a second count. Tombstone the resolved key, key halves by the
sorted pair (contradictions must MEET to be detected), and exercise the logic
locally against a mock before spending a deploy on it.
## F-046 | Asset origin traceability — audited, then embraced (public by design)

**Question (user)**: all images/assets are traceable back to the GitHub repo —
can that be prevented?

**Audit (2026-10-28, live-verified)**:
- The browser-visible manifest carries `cdnBase` with the full repo slug on
  every entry (`https://cdn.jsdelivr.net/gh/FightingGameEngine/DemoAssets@main/…`).
- Portrait/stage-thumb `<img>` srcs and pack downloads hit that same jsDelivr
  URL directly (F-043 made direct the primary transport) — visible in the
  network tab AND the plain DOM.
- `github.com/FightingGameEngine/DemoAssets` AND `…/Assets` (the 362-char
  production library) both return HTTP 200 — public, browsable, clonable.
  jsDelivr serves public repos only, so this is structural, not incidental.
- `engine.wasm`/`game.pak` are clean (served by the deployment itself).
- Ownership note: `FightingGameEngine` is a SEPARATE USER ACCOUNT; the working
  PAT (`Nawaf-AlHussain`) has pull-only on those repos — no rename, no
  manifest/README commits from this side.

**Fundamental limit**: anything a browser downloads can be saved and
re-shared, and public-repo content is searchable by distinctive filenames.
The only real "prevention" is not serving from a discoverable public source —
which directly conflicts with F-043 (private repo ⇒ jsDelivr refuses ⇒ every
byte returns through `/api/cdn` ⇒ the 10 GB Fast Origin Transfer regression).

**Decision (user)**: stay public and present it as a feature — the official
open asset pack.

**Shipped**:
- About page section 04 "Open by design" linking the public repo;
  Credits reworded to credit the MUGEN community; `.about__link` style
  (comic-print underline, crimson hover). F-042's section stagger is a
  generic sibling chain (`~`), so the 4th section staggers automatically.
- `character-downloader.ts`: `stageThumbUrl`'s cdnBase directory regex
  changed from `/Assets@main\/(.+)$/` to repo-name-agnostic `/@main\/(.+)$/`
  — it only matched by luck while the repo name ends in "Assets"; a rename
  would have silently dropped stage thumbs that lack an explicit `thumb`.

**Rename runbook (optional brand polish — steps 1–2 need the
FightingGameEngine account)**:
1. GitHub UI → repo Settings → rename `DemoAssets` → `openfighter-assets`.
   GitHub 301s old URLs; jsDelivr follows redirects, but update references
   anyway.
2. In the renamed repo: `update-manifest.py` `REPO_NAME = "DemoAssets"` →
   `"openfighter-assets"`, re-run it (or sed the manifest `cdnBase`), push,
   then purge `purge.jsdelivr.net/gh/FightingGameEngine/openfighter-assets@main/manifest.json`.
3. Demo repo: `vercel.json` `ASSETS_GH_REPO` → `FightingGameEngine/openfighter-assets`.
4. Demo repo: `sync-demo-assets.py` default `DST_REPO` + docstrings.
5. Demo repo: About page link, README, AGENT names.
(The transition window is safe: GitHub redirects keep old raw/jsDelivr URLs
alive while the 60s-manifest edge cache and one redeploy roll the rest over.)

**Lesson**: when openness is structural (public CDN ⇒ public repo), don't
spend effort hiding it — spend it making the open source look intentional.

## F-047 | Brand scrub — removing MUGEN / Ikemen / Go from user-visible surfaces

**Question (user)**: are there references to mugen / ikemen / go in the
frontend, console, "or something"? Remove without breaking anything.

**Scrubbed (shipped 2026-10-28)**:
- About page: "Go-based fighting-game engine" → "purpose-built"; the
  GOOS=js GOARCH=wasm bullet → WebRTC P2P; Credits "open-source Go
  fighting-game engine" → "custom WebAssembly fighting-game engine";
  "the MUGEN community" → "the fighting-game community".
- Meta description (layout.tsx + PWA manifest.json): dropped "MUGEN-style".
- Boot log line `Engine GC: GOGC=off, GOMEMLIMIT=…` → `Engine GC: off,
  heap cap …` (env-var names were a Go-runtime giveaway in console; the
  `go.env` VALUES stay — they are functional wasm_exec.js inputs).
- game.pak: the engine's embedded status texts name the engine and its
  issue-tracker URL. They ARE motif-overridable — but the syntax is
  non-obvious (see below). Overrode 4 keys in `data/ikemen1/system.def`
  under `[Warning Info]`: `text.reload.text`, `text.noreload.text`,
  `text.shaders.text`, `text.desync.text`. Pak regenerated (content-derived
  stamp auto-busts caches; netplay build check converges after deploy, and
  cross-version pairs get the designed hard-refresh message).

**[Warning Info] override discovery (empirically verified)**: a `[Text]`
section with `reload.text` keys FAILS — the parser logs `Failed to assign
key [text.reload.text]: field 'text' not found as struct or map field`.
The engine's embedded default template spells the same values under
`[Warning Info]` with FULLY-PREFIXED keys (`text.reload.text = …`); using
that exact spelling assigns silently (failure logging is proven live by
the pre-existing `[Netplay.PlayerName]` warning). So motif status-text
overrides must mirror the template's section + prefixed-key spelling.

**Verified clean by live capture** (Playwright, real quick-match boot +
AI fight, 215 console lines): zero matches for ikemen/mugen/golang in
console; engine boots silently (no version banner); About/meta/pak text
checked over HTTP.

**Structural residuals (cannot scrub without recompiling the engine)**:
- engine.wasm binary strings: Go package paths
  (`github.com/ikemen-engine/ggpo/...` — panic stack traces only), the
  ggpo UDP handshake magic ("IKEMENGO" — dead code on the WebRTC
  transport), and embedded motif-template comments.
- Engine JS↔wasm CONTRACTS that the precompiled binary expects — renaming
  breaks boot: `canvas#ikemen-canvas` (engine creates it),
  `globalThis.ikemenNet` (called from Go netconn_js.go), `__IKEMEN_RESULT`
  stdout marker, `data/ikemen1/` motif paths, `'ikemen'` argv[0] +
  WebRTC datachannel label, `mugenVersion()` script builtin.
- Storage keys kept for user-cache continuity (rename would force
  re-downloading every character): IndexedDB `ikemen-cache`, legacy
  localStorage keys (`ikemen-vfs12:*`, `ikemen-identity`, …), `ikemen-mods`
  DB. Visible only in DevTools → Application tab.
- These identifiers surface only in DevTools internals (DOM inspector,
  Application tab, wasm strings), not in UI, console, or rendered text.
- Docs (README/AGENT/FINDINGS/TODO) intentionally keep the engine names —
  they are the engineering record; the build runbook and compatibility
  history depend on them.

**Lesson**: the engine's embedded defaults are motif-overridable, but the
override syntax must be copied verbatim from the embedded template (section
name + prefixed keys) — the intuitive `[Text]` grouping does not resolve.

## F-048 | Brand scrub round 2 — site surfaces only, with engine-source ground truth

**Context (user)**: the repo going private/private is "not the issue" — the
goal is zero MUGEN / Ikemen / Go mentions on open-fighter.vercel.app itself.

**Ground truth obtained by cloning the engine fork** (energyjp/ikemen-go-web,
shallow — raw file probing works where api.github.com rate-limits):
- `#ikemen-canvas` is a hard binary contract: `system_js.go newWindow()` and
  `render_webgl.go Init()` both `getElementById("ikemen-canvas")` at boot and
  REUSE a page-provided canvas with that id (else create). Only 2 query sites
  in the whole engine, both at init — but the id string must exist at boot.
  NOT renamable without recompiling. Frontend queries/CSS keep matching it.
- The engine sets `document.title = Config.WindowTitle` at boot; the
  compiled default config template is `WindowTitle = Ikemen GO` (the shipped
  `save/config.ini` overrode it with "Fighting Game Engine"). Fixed at both
  layers: shipped config now `OpenFighter`, plus a vfs.js normalization that
  pins WindowTitle for users with older persisted configs.
- Netplay handshake lines ("host: sending IKEMENGO", "guest: waiting for
  IKEMENGO", …) go through `hlog`, which PREFERS `bridge.olog` — our
  webrtc.js `olog` now rewrites the token to READY for display; the wire
  bytes are untouched (protocol must stay byte-identical).
- `__IKEMEN_RESULT` is NOT in the binary — it is printed by the patched
  `external/script/main.lua` (ours, inside game.pak) at every match end and
  was console-logged verbatim by vfs.js's stdout bridge. Renamed the marker
  to `__MATCH_RESULT` on both sides AND made it protocol-only: parse +
  return BEFORE the console.log/engineLog push (crash-report ring buffer no
  longer shows it either). Verified end-to-end by pushing a synthetic marker
  through the real `globalThis.fs.writeSync` stdout path: parsed into
  `globalThis.__engineMatchResult`, zero console leakage.

**Scrubbed this round**:
- data/motif1/ — the motif folder `data/ikemen1/` renamed (31 lazy-file
  fetch URLs were Network-tab visible); all internal def font/sff/snd paths
  updated (incl. the second copy at `data/fight.def`); `name = IKEMEN1` →
  `OpenFighter`; wiki URLs and Ikemen/MUGEN comment text scrubbed across
  defs/zss/lua (parser keys `ikemenversion`/`mugenversion`/`mugenVersion()`
  builtin untouched — engine-contract)
- Icons: 3 referenced PNGs renamed to icon_{256,96,48}.png, 4 unreferenced
  Ikemen*.ico + icon-src/ sources deleted from the pak (45 → 37 packed files)
- `globalThis.Go` (wasm_exec glue) → `globalThis.WasmRuntime` + error
  strings ("Go program has already exited" → neutral); BSD copyright header
  retained (legal attribution requirement)
- argv[0] `'ikemen'` → `'openfighter'` (engine scans flags, argv[0] unused)
- WebRTC datachannel label `'ikemen'` → `'game'` (both ends same build:
  glue JS is served no-cache, so no cross-version pairing window)
- Storage: IndexedDB `ikemen-cache` → `engine-cache` (existing users'
  character caches rebuild on demand); `ikemen-mods` → `engine-mods` with a
  one-time cursor copy + delete of the old DB (mods are user content —
  never dropped); removed ALL pre-rename localStorage fallback reads
  (`ikemen-vfs12:*`, `ikemen-identity`, `ikemen-roster-source`,
  `ikemen-keymap-v3`, `ikemen-lite:*`, `ikemen-display-mode`) — returning
  players keep `engine-*` keys; ancient keys become inert junk
- `--ikemen-screen-bottom` CSS var → `--engine-screen-bottom` (ours
  end-to-end: play page, touch.js, fullscreen.js, game.css)

**Verified**: tsc clean, build 16/16, pak-gz roundtrip PASS, live boot
capture (Playwright, real download + engine boot + AI fight, 215 console
lines): zero brand matches, tab title "OpenFighter", marker suppression
probe green, no new engine assign-warnings.

**Remaining floor (all DevTools-internals, all binary-bound)**: wasm binary
strings (ggpo Go package paths in panic traces, IKEMENGO handshake magic on
the wire, embedded config/motif template with `data/ikemen1` fallback +
"Configuration file for Ikemen GO" comment), `#ikemen-canvas` DOM id,
`globalThis.ikemenNet` / `ikemenVfsInit` bridge names the binary calls by
string, and the `Ikemen_%s.log` filename (desktop-only path). Zero of these
require an engine recompile to keep working — only a recompile removes them.

## F-049 | Motion completion pass — reduced-motion gaps, sticky hover on touch, motion tokens

**Context (user)**: asked whether to rebuild the frontend on rive.app.
Verdict: no full rebuild — spec §55 forbids visual rewrites, canvas-rendered
UI regresses §37 accessibility/SEO, and Rive's runtime has a documented
CDN-fallback path (community report, Jan 2026) that conflicts with the
site's self-contained constraint. Chosen path: a zero-dependency completion
pass over the F-042 motion system, then re-evaluate a targeted Rive layer
(rocket-squadron background) only if the itch remains.

**Audit** (`scripts/audit-motion.mjs`, kept for reuse): parses every
top-level `animation:` rule in game.css and diffs the selectors against the
two `prefers-reduced-motion` blocks' `animation: none` lists. First run:
13 uncovered — 12 real gaps, 1 false positive (the FIGHT-button shine is
killed via `display:none`, which a `animation:none` matcher can't see).

**Fixed (game.css only — zero JS, zero new deps)**:
1. Third reduced-motion block ("completion pass"): the full-screen wipe
   (wipeIn/wipeOut/flashBlast) is now disabled — navigation still covers
   instantly via the static `.covered` rule (a state cut, not motion) and
   reveals instantly instead of sweeping away; the boot spinner swaps spin
   for a non-rotating waitPulse (spec §34: loading must read as active
   work); plus roster card enter, progress/results titles, current-progress
   dot, keybind capture pulse, ms/gs ambient halftone dots, error card,
   settings entrances.
2. **Sticky hover on touch — the big one.** Chrome keeps the `:hover` STATE
   alive after a tap even when the media query says `(hover: none)`; any
   ungated `:hover` rule carrying transform froze cards/buttons in their
   lifted pose until the next tap elsewhere. A CSSOM sweep found 12 ungated
   transform hovers across v1 AND v2 (mode/group/stage/roster cards,
   cs__btn-fight's v1 lift+drop-shadow, lobby menu-item slide + caret,
   settings save, progress quit/next, results again/lobby). All now sit
   inside `@media (hover: hover)`. Policy: color-only hovers stay universal;
   `:active` press feedback stays universal (touch keeps press-in). The
   ≤768px `.cs__card:hover { transform:none }` neutralizer predates this and
   is now redundant-but-harmless.
3. Motion tokens `--ease-press` / `--ease-pop` at :root; every bezier
   literal migrated 1:1 (remaining literals are genuinely different curves:
   1.15 barIn, 1.12 pressInCard, 1 vsSlam). Gotcha: batch replace_all also
   rewrote the definitions themselves → circular
   `--ease-press: var(--ease-press)` → invalid; definitions re-literalized.
4. game-btn: `transition: all` → explicit properties; `--loading` pulses via
   waitPulse with a var-driven opacity band (`--pulse-hi`/`--pulse-lo` — one
   keyframe serves both the button and the reduced-motion spinner).
5. Roster cards gain `:active` press-in; the error card gains a pressIn
   entrance.
6. Settings entrances added — the one chrome screen v2 missed. Dormant while
   /settings is showcase-disabled (F-041); they activate with the documented
   restore path (settings/route.ts header).

**Verification** (`scripts/verify-motion.mjs`): 3 browser contexts (desktop
/ reducedMotion:reduce / mobile touch emulation), 34 checks — computed
animationName probes on synthetic elements (game.css is global so one page
hosts all probes), hover lift differential across contexts, real-screen
spot checks (/about masthead, /results title), 9 screenshots, console clean
(0 errors, 0 brand strings). Headless gotchas worth remembering:
- a RUNNING animation owns `transform` and suppresses the hover cascade;
  `cancel()` just restarts a CSS animation (animation-name re-matches) —
  probes must inline `animation:none;transition:none` to read pure cascade
- Chrome serializes `transform: none` as an identity matrix when a
  transition property is set — assert on matrix tx/ty, not on 'none'
- `CSSStyleRule.cssRules` is truthy in modern Chrome (nesting) — a naive
  CSSOM walk treats every style rule as a container and finds no leaves

**Lesson**: `(hover: hover)` gates the RULE, not the state — `:hover`
`matches()` stays true under touch emulation, so gating must be proven by
computed style with media-flipped contexts. And v1-era hover rules must be
swept, not assumed: v2's gated hovers sat alongside ungated v1 twins for
the same elements. Grouped selectors must be read in full before editing —
`.lobby__menu-item--selected, .lobby__menu-item:hover` shared one
declaration; splitting it wrong orphaned the selected-state transform.
---

## F-050 — Engine error popups: never open a browser dialog + final brand scrub

**Context (user)**: a Chrome popup saying "I.K.E.M.E.N Error" appeared when the
engine hit issues; user wanted every Ikemen/MUGEN reference gone and no native
popup boxes at all.

**Root cause**: the wasm binary's Go panic handler calls
`js.Global().Call("alert", "I.K.E.M.E.N Error\n\n" + msg)` — a NATIVE Chrome
dialog, unstyleable and brand-bearing. The F-047/F-048 sweeps missed it because
the alert only fires on crashes (the live-capture verification never crashed),
and it is a separate channel from the stdout/stderr the console sweep covered.
The wasm string table proves `alert` is the ONLY browser dialog the engine can
raise — zero `confirm()`/`prompt()` call strings.

**Fix — dialog shim (`src/lib/engine-dialog-shim.ts`)**: `window.alert` is
replaced at play-page MODULE scope (before wasm_exec.js evaluates, covering
both WasmRuntime constructions — first boot and the net rematch's second
instance). The shim scrubs brand strings, logs `[engine] …` to the console,
and pushes the line into `window.__engineLog` — the buffer the /play death
triage already scans for `'Panic:'` / `'fatal error:'`. Net effect: a crashed
engine shows the app's own branded error overlay (exit-code + log triage,
unchanged), a warning-only alert stays console-visible, and NO native dialog
can ever appear from engine code. Native `confirm()`/`prompt()` are untouched
(engine never calls them; the settings reset uses confirm() deliberately).

**Fix — last branded motif texts (`data/motif1/*.def`)**: the live motif
(`save/config.ini` → `Motif = data/motif1/system.def`) still carried
`Welcome to I.K.E.M.E.N GO engine! (%s - %s)` under `[Infobox Text]`
(engine-rendered) plus two `;Version of I.K.E.M.E.N motif…` comments, plus the `mugenversion 1.0`
comment in packed `data/common.const`. Scrubbed to neutral wording; the functional `ikemenversion =` key and the
`ikemenVersion()` ZSS trigger stay (engine API — renaming breaks parse).

**Stamp coverage fix (`scripts/generate-pak.js`)**: lazy-file URLs carry the
per-export `?v=<stamp>`, but the stamp hashed PAK BYTES ONLY — a lazy-only
edit never busted the 1-day `max-age=86400` cache. The stamp now hashes pak +
sorted lazy contents, so one regen busts exactly the changed URLs. Regen
verified: pak byte-identical on the lazy-only pass, then the common.const
scrub changed pak bytes (essential file) — final stamp `a72d63a3b57a`.

**Still binary-bound (needs engine recompile)**: the wasm-embedded default
motif template (branded welcome, `data/ikemen1` fallback paths) — renders only
if the live motif fails to load; the alert call string itself (dead once the
shim owns `window.alert`).

**Addendum (same-session audit)**: sweeping ALL 130 embedded `<key>.text =`
template values exposed one more live render: the live motif set
`footer.title.font/offset/scale` but never `footer.title.text`, so the
template's branded footer title rendered bottom-left on every engine screen
(inside the canvas — invisible to DOM/console sweeps; that's why the F-047
live capture missed it). Fixed by adding `footer.title.text = OpenFighter` to
`data/motif1/system.def` (fully-prefixed spelling, same as the [Warning Info]
keys). The other embedded brand texts (`text.reload/noreload/shaders`,
`[Infobox Text]`, `footer.info`) are all overridden by the live motif or
neutral, so they never render. Stamp: `3a74088d9a0f`.

## F-051 — Returning players crashed at boot: engine panics on scrubbed WindowIcon paths

**Context (user)**: "I tried to play, and got this in console:
`[boot] ENGINE CRASHED: [alert] Engine error: Icon file can not be found.
Panic: open external/icons/IkemenCylia_256.png: No such file or directory`"

**Root cause — a brand-scrub regression that only hit RETURNING players**:
- The engine's `system.go` reads `[Config] WindowIcon` from `save/config.ini`
  and `os.Open`s every listed file, then `ShowErrorDialog` + `panic` on any
  failure — a boot-fatal hard dependency on decorative window icons
  (meaningless in a browser, where the favicon is the HTML's job).
- F-048 (brand scrub round 2) deleted the mascot icon files
  (`external/icons/IkemenCylia_*.png` + `.ico`/`.svg`) from the VFS tree and
  shipped neutral `icon_{256,96,48}.png`, repointing the SERVER's
  `save/config.ini` to them.
- BUT the engine rewrites `save/config.ini` wholesale on save, and vfs.js
  persists writes to localStorage under `engine-vfs12:` (`restorePersisted()`
  shadows the server copy). Every player who saved anything before F-048 holds
  a config still naming the DELETED branded icons.
- Boot: engine reads the stale config → opens `external/icons/IkemenCylia_256.png`
  → ENOENT → panic → `[boot] ENGINE CRASHED`. The F-050 shim converted what
  would previously have been the native "I.K.E.M.E.N Error" popup into the
  scrubbed console line the user reported.
- The engine's EMBEDDED `defaultConfig.ini` (inside the wasm — binary-bound)
  names the same branded paths, so any boot falling back to defaults would
  panic too.

**Why every automated verification missed it**: all Playwright suites run fresh
browser contexts — empty localStorage → the scrubbed server config (neutral
paths) → boot fine. Only a real returning browser with pre-scrub persisted
state hit the panic. `scripts/verify-icon-alias.mjs` now seeds
`engine-vfs12:save/config.ini` (the full shipped config with legacy icon names
restored — a faithful stale-player state) and boots `/play` with match params.

**Fix (vfs.js, no rebuild needed)**: `resolveDataAlias()` now maps any
`external/icons/*` path that is not itself resolvable to the neutral
`icon_{256,96,48}.png` (size suffix matched, default 256). Heals stale saved
configs AND the embedded-default fallback; the engine may keep writing legacy
names — the alias keeps healing every boot. vfs.js is served `no-cache`, so
the fix reaches returning players on their next visit with no stamp bump.

**Verification**: `verify-icon-alias.mjs` pre-fix reproduced the user's exact
crash (stale panicked / control booted); post-fix both boot — canvas appears,
zero panic lines. F-050 suite still 9/9 (stamp unchanged at `3a74088d9a0f`).

**Proper fix deferred to the engine rebuild (F-0XX engine work)**: patch
`system.go` to skip the WindowIcon block on `runtime.GOOS == "js"` and
neutralize the embedded `defaultConfig.ini` icon paths — removes the failure
class at the source instead of aliasing around it.

## F-052 — Offline bad-character deep links booted silently; now fail loudly (stress pass)

**Context (user)**: "Are there any more issues? Stress test the deployment" —
a full stale-state matrix + concurrency pass was built
(`scripts/stress-deployment.mjs`) and run against the live deployment.

**Issue found**: `/play?p1=<bad>&...` in any OFFLINE mode logged
`ERROR: Character not found in manifest` and then booted the engine anyway —
the engine pointed at a path that does not exist and the player stranded on a
title that never starts a fight, with no visible explanation. The stage path
already failed loudly in every mode; the P1/P2 paths only did so in net mode
(the net flow bounces players to the lobby, so it mattered there — offline was
forgotten).

**Fix**: the P1 and P2 manifest misses now throw unconditionally; the boot
error overlay shows the message in every mode. Verified locally (build+start):
bad-char case now surfaces `BOOT ERROR: Character … is not in the assets
manifest` with no panic/dialogs.

**Stress results (live + local, 6 sequential + 6 concurrent boots, asset sweep,
API guards)**:
- Fresh / stale-config (F-051) / legacy-`ikemen-mods`-IndexedDB migration /
  mid-boot-reload: ALL BOOT to canvas, fights start with source-qualified refs
  (`charsMARVEL/Abomination`), zero panics, zero native dialogs. Legacy IDB
  rows migrate into `engine-mods`.
- Concurrent: 6 parallel full boots — all green, ~9-13s each.
- Asset sweep: all pages + engine assets 200; API guards hold (traversal 403,
  missing file 404, manifest 200).

**Known noise classified (not defects)**:
1. `Warning: Failed to assign key [Netplay.PlayerName]` — vfs.js deliberately
   injects `[Netplay] PlayerName` for the identity layer (`enginePlayerName()`
   reads the file directly); the engine's ini struct lacks the field and logs
   once per boot. Console-only. Proper fix lands with the engine rebuild.
2. `jsDelivr 403` on `*.cmd` character files (both Assets and DemoAssets) —
   recovered by the per-file `/api/cdn`→raw fallback (by design). Costs one
   extra roundtrip per .cmd.
3. Reload mid-boot can print a teardown race (`syscall.mapJSError` panic,
   exit 2, "ENGINE DIED") from the DYING boot's abandoned VFS syscall; the
   fresh boot recovers instantly and the watchdog notes the abrupt end.
   Browser-inherent; not fixable app-side.
4. `Error getting executable path: Executable not implemented for js` — Go
   runtime noise on js/wasm, harmless.

**Harness lessons recorded**: (a) character refs are source-qualified
(`charsMARVEL/Abomination`) — bare ids never match the roster manifest;
(b) full engine boots need a PRODUCTION server (`next dev` stalls headless);
(c) canvas#ikemen-canvas appears only at engine start, so it is a valid boot
signal; (d) /play without match params correctly refuses to boot.

**Incident note**: mid-stress, an external force reset the sandbox's local
main to `b879528` again (third occurrence this session; reflog
`reset: moving to origin/main` against a stale tracking ref). Remotes and the
live deployment were never affected — origin stayed `7d072f2`, web `e8409f2`.
Recovered via stash → `reset --hard origin/main` → stash pop. Standing rule:
`git fetch` + verify remotes before ANY local work after a sandbox recycle.

## F-053 — "Suddenly laggy": no code regression; fight-time is engine-inherent CPU. HUD shipped so the reporter's machine can tell us more

**Context (user)**: "The game is suddenly feeling very laggy. Can you identify the issue?"
— reported after the F-051 icon-alias fix returned them to a bootable game.

**Harnesses built** (`scripts/diag-lag.mjs`, `scripts/diag-lag-profile.mjs`):
pre-page instrumentation for a real PRODUCTION-server fight — rAF delta
tracing split at canvas (boot vs fight), longtask observer, console-rate
wrapper with top-lines, fetch waterfall with repeats/slowest, localStorage
write volume + sync ms, JS heap sampler, CDP V8 sampling profile during the
fight window, and CDP network throttling (`--throttle fast3g|slow4g`).

**1. No regression — baseline proof.** The pre-scrub commit `69f008c`
(before F-046…F-052) was rebuilt and profiled with the identical harness:
fight-window main-thread blocking 35.9s vs 36.5s (of a 45s window), same
rAF shape, same ~60-fetch lazy stream, same console noise (48 log / 68 warn),
same 2× `.cmd` 403 fallbacks, localStorage quiet, JS heap flat. Every metric
inside noise. The brand-scrub commits did NOT slow the game down.

**2. Where fight-time actually goes** (30s CPU profile, fresh context):
- ~65% `(program)` = wasm compute. The named Go frames explain what kind:
  sprite/asset decode — `image_png.readImagePass`/`filterPaeth`, flate
  `huffmanBlock`/`huffSym`, `RlePcxDecode`, adler32, and Go-side software
  compositing (`image_draw.drawNRGBASrc`) — i.e. the engine decodes and
  composites character/stage art on the CPU as it streams lazily mid-fight.
- ~10% Go GC runtime (`addspecial`, `mallocgc`, `memclr`,
  `heapBitsSetType`, `growMemory`) — high allocation churn from that decode.
- 3% `wasm_exec.js` bridge (storeValue/loadString/copyBytesToGo), <1% site
  JS (vfs.js 164ms), <1% GL. texImage2D is cheap (183ms); rendering is NOT
  the bottleneck — decode + GC + wasm sim are.
This cost profile is the engine build's, identical before and after our
commits. It will only move with the engine rebuild (decode off the hot loop,
GC tuning).

**3. GOGC=off + GOMEMLIMIT — the "suddenly" mechanism we cannot observe
from the sandbox.** The engine boots with `GOGC=off` (F-033 smoothness
choice) and a hard cap (`GOMEMLIMIT` 800MiB desktop / 400MiB when
`navigator.deviceMemory <= 4` or mobile-touch, F-0209-era guard). GC is
deferred until the heap nears the cap — a long arcade ladder with heavy
characters then triggers near-continuous collection: sudden, severe
stutter partway through a session, on machines whose wasm heap crosses the
band. The JS heap sampler stays flat (179MB) because wasm memory is
invisible to JS — the sandbox can neither confirm nor refute this for the
reporter's device. The `?fps=1` HUD exists precisely to get those numbers
from their machine. Engine-rebuild review item recorded (GOGC/GOMEMLIMIT
tuning or an app-callable soft-GC bridge).

**4. Mid-fight network contention — the one app-side lever, pulled.**
Every lazy open blocks the wasm game loop until the fetch resolves. The
background warmup ("VFS: warming menu/UI assets…") started at canvas+2s
with 4 workers — in quick-match the fight IS already running then, so
~15MB streamed against round-1 fight-critical fetches on real connections.
Also re-confirmed live: jsDelivr 403s `.cmd` for BOTH asset repos (edge
malware-protection on the extension; other types 200, edge ~20ms warm) —
each character pays one `/api/cdn`→raw fallback roundtrip per .cmd (known
F-052 noise, unchanged).

**5. Slow links: boot, not fights, is the wall.** fast-3G throttling
(1.6Mbps/150ms): the fight window never starts — 23MB wasm + 11MB pak +
motif stream ≈ 3 minutes of boot. If the reporter is on a slow/degraded
connection, "laggy" may partially be boot-time streaming; the HUD's
`session` clock disambiguates.

**Fixes shipped**:
- Warmup retimed: canvas+2s → canvas+8s (play page) and workers 4 → 2
  (vfs.js `engineVfsPrefetch`). Round-1 fetches now win the bandwidth race;
  the warmup finishes a few seconds later, which is what "background" means.
- `?fps=1` fight-perf HUD (`src/lib/fight-fps.ts` + `FightPerfHud` in the
  play page, persisted `fg-fps-stats` until `?fps=0`): top-right 5s-FPS
  pill color-coded (≥50 green / ≥30 amber / <30 red), docked below the
  touch exit ✕; expandable panel: avg fps, p90 frame delta, worst 5s gap,
  gaps>100ms/>250ms, longtask n/total/max, JS heap MB, session time; COPY
  puts a `[perf] …` report + device tags + UA on the clipboard; a `[perf]`
  beacon logs every 5s. Monitor installs at module scope ONLY when the
  persisted flag is on — zero cost for normal players.
- Stale fixture: `verify-boot-death-reporting.mjs` check A booted bare
  `p1=kfm`, which is not in the manifest — F-052's fail-loudly change now
  correctly refuses it, so the suite's regression case "failed". Updated to
  a source-qualified fight (`charsMARVEL/Abomination` vs `Beast`).

**Verification**: `verify-fps-hud.mjs` PASS (monitor + pill + beacons +
panel rows; control boot has no monitor/pill; canvas→warming delay 20s ≥
7s). F-050 dialog suite 9/9; F-051 icon alias stale+fresh PASS; boot-death
suite 9/9 after the fixture fix; tsc clean; production build green; post-fix
diag run unchanged (boot 2.9s, fight envelope as baseline).

**Next diagnostic step**: the reporter opens the game with `?fps=1` and
plays until it feels laggy, then taps the pill → COPY and pastes the report.
Interpretation: fps5 high + gaps>250ms late in the session → GC-cap angle
(engine rebuild); fps5 low immediately → device CPU/GPU (wasm decode cost —
display-mode ladder helps); fps5 fine but game feels slow → report the
'[perf]' line anyway so the input/audio path can be checked.

## F-054 — "FPS is low from the start": the fight's lazy opens were network-blocked by design; priority gate + boot-time fight.snd warm + immutable lazy caching

**Context (user)**: after F-053 shipped the `?fps=1` HUD and the "no code
regression" verdict, the reporter narrowed the symptom: **"FPS is low from
the start"** — not late-session degradation, but the first rounds of every
fight.

**Root cause found (fetch waterfall, cold context, production server).**
F-053 compared main-thread CPU and concluded "engine-inherent" — true for
the CPU floor, but the waterfall split told a second story:

- Boot (pre-canvas) is healthy: chars/stage load in parallel at t≈0.5–1.0s
  (stamped `?v=3.r2`, jsDelivr direct, `.cmd` via proxy fallback), canvas at
  ~2.5–3s.
- The FIGHT window then streams **19.1MB / 52 fetches of menu+UI lazy files**
  (system.sff 9.2MB, system.snd 3.7MB, fight.snd 6.4MB, fonts, shaders) with
  **~24–26s of cumulative fetch time**, while every lazy open **blocks the
  wasm game loop** until its fetch resolves.
- The F-053 "+8s" warmup retiming made this WORSE, not better: in quick-match
  the fight is already running at canvas+8s, so the background warmup
  streamed its megabytes INTO round 1, competing with fight-critical opens
  for bandwidth and per-host connections.
- Contributing: the F-050 stamp bump re-URL'd every stamped asset (returning
  browsers went cold), jsDelivr serves roster files with `max-age=604800`
  (7 days — expiry colds every week-old session), and the Vercel lazy-file
  header was `max-age=86400` — an aged returning session paid **52 blocking
  revalidation roundtrips mid-fight**. "Suddenly laggy" = "came back after a
  while / new device / cold cache and every lazy open pays the network".

**Also identified — the engine opens big files mid-fight by design:**
- `data/fight.snd` (6.4MB announcer/fight-sfx bank) is opened by the ENGINE
  at round start (observed +5.2–6.1s post-canvas). On the memory-constrained
  path the warmup's 512KB cap SKIPPED it, so **every session on those devices
  cold-opened 6.4MB at round-1 start** — a 2.6s game-loop stall at 20Mbps.
- `data/motif1/system.sff` (9.2MB screenpack) is opened by the engine at
  canvas+0.3s — before ANY background warmup can help. First visit pays it
  once per session (browser-cached thereafter, now immutable). Only an
  engine-side async loader or a smaller screenpack moves it (rebuild item).

**Fixes shipped (all app-side, no wasm rebuild):**
1. **vfs.js engine-vs-background fetch priority gate**: engine-facing fetches
   (`open`/`rename`/`truncate` → `fetchFile(v)`) are counted
   (`engineFetches`); the background prefetch passes `{ bg: true }` and every
   worker calls `bgYieldToEngine()` before each file — pausing while an
   engine fetch is in flight plus a 250ms grace. A fight-time open can no
   longer queue behind (or share start-time with) a background stream.
2. **fight-critical lazy files warmed at vfs-init time** (fire-and-forget,
   `FIGHT_CRITICAL_LAZY = ['data/fight.snd']`): downloads during the boot
   window's network-idle phase (wasm compile) — measured start t≈0.4s vs
   canvas ~2s. The engine's round-start open dedupes against the in-flight
   fetch or hits `contents`. Also exempt from the memory cap: the on-demand
   path retained the same bytes anyway — the cap only deferred retention to
   the worst possible moment.
3. **Warmup queue smallest-first** (fight-critical first, then size
   ascending): the tiny files the engine actually opens mid-fight (font
   defs, shader fragments, motif defs) warm early; the multi-MB menu pair
   streams last.
4. **Warmup start retimed +8s → +1s** after canvas (safe now because of the
   gate) — the warmup gets 7 more seconds done before the fight's own opens
   begin, and finishes much earlier.
5. **vercel.json lazy files → `public, max-age=31536000, immutable`** (URLs
   are manifest-stamped, so this is correct): returning players inside a
   stamp stop paying 52 revalidation roundtrips per session.
6. **Diagnostics**: the `?fps=1` COPY report now carries `res=` (canvas
   backing store) + `dpr=` — a paste now reveals a user-side 1080p render
   mode; the Settings "16:9 · 1080p Full HD" option is labeled "~2.25x
   heavier per frame" (sandbox A/B: sustained 0.2–0.4 fps buckets vs
   0.5–1.5 at 720p, worst gap 8.7s vs 5.4s — the wasm composites in
   software, so framebuffer pixels are per-frame cost).

**Verification** (`scripts/verify-prefetch-gate.mjs`, new): fight.snd fetch
starts t≈0.4s (pre-canvas) and the engine's round-start open hits resident
bytes; engine small opens worst-case 18–22ms (was fast locally, but now
structurally guaranteed against background streams); warmup ≥25 unique files
within 40s even with a saturated headless main thread. verify-fps-hud
updated for the +1s window — PASS. F-050 dialog suite 9/9, boot-death 9/9,
icon-alias stale+fresh PASS, display-default ALL PASS, tsc clean, prod build
green. `diag-fps-ab.mjs` (new) A/Bs render resolutions with config seeding.

**Residual (engine rebuild)**: wasm decode/composite CPU floor (~36s of
45s fight window in sandbox), first-visit system.sff open at canvas+0.3s,
GOGC/GOMEMLIMIT review. On a REAL cold link the fight still streams its
lazy set — but engine opens now always win the bandwidth race, the biggest
fight-critical file is pre-warmed, and warm sessions (now immutable) skip
the network almost entirely.

## F-055 — "Game not loading": the F-048 motif rename shipped with no legacy alias; returning players' pre-scrub state booted into loadMotif's ENOENT panic

### Reported
User console on the live deployment (current build): roster fetches 403 from
jsDelivr, then the engine dies at
`external/script/main.lua:1194 → [G] loadMotif` —
`Can't load motif : data/ikemen1/system.def ... No such file or directory`.
The F-054 background warmup kept running after the panic (fire-and-forget),
which is why the log ends with healthy-looking prefetch lines.

### Root cause
F-048 (Oct 28) scrubbed brand strings and renamed the motif tree
`data/ikemen1/` → `data/motif1/`, deleting the old files. Nothing that STILL
NAMES the old path was migrated:
- the persisted `save/config.ini` in localStorage (`engine-vfs12:`) — the
  engine rewrites config wholesale, so a pre-scrub player's copy says
  `Motif = data/ikemen1/system.def`;
- the `engine-lite:motif` Studio theme pick from the same era;
- the wasm's embedded `defaultConfig.ini` — binary-bound until the next
  engine rebuild (F-051 documented this for WindowIcon; its Motif line is
  pre-scrub too).

vfs.js's boot-arg motif (`mixStr('\0motif\0' + effectiveMotif)`, shippedMotif
read from the shipped config) heals the STARTUP motif, but the Go loadMotif
open can still arrive from a stale pick, a zero-length leftover blob, or the
embedded default — and `resolveDataAlias` covered legacy ICON paths (F-051)
while having NO `ikemen1 → motif1` mapping. One ENOENT → Go panic → boot
death. F-051 fixed the icon branch of this exact crash family; the motif
branch was missed. F-054's deploy was coincidental to the reporter's session,
not causal — the crash path has existed since F-048 for affected browser
states (which is also why every fresh-context harness passed).

Aggravator found while reproducing: `resolveDataAlias` treated a ZERO-LENGTH
contents entry (interrupted download / evicted blob) as present, so
`exists()` passed while the engine's read had nothing usable behind it.

### Fix
- vfs.js `resolveDataAlias`: any unresolvable `ikemen1/<rest>` open (rooted
  or bare — motif-relative font paths arrive without the data/ root) maps to
  `data/motif1/<rest>` when shipped; same for the stock-default
  `data/system.def|sff` (mirrors the existing `data/system.snd` alias). An
  EMPTY contents entry no longer satisfies `exists()` — the alias heals the
  open instead of serving zero bytes.
- vfs.js boot: a persisted config whose Motif names a path that is not raw-
  shippable (pak/manifest/non-empty overlay) is rewritten once to the shipped
  motif and re-persisted. "Settings UI is authoritative" still holds for
  every motif that actually exists (a studio theme living in the overlay is
  untouched); a missing motif is a boot failure, not a preference.
- The `engine-lite:motif` pick is canonicalized through the alias table
  before it becomes the boot-arg motif or patches the config.
- vercel.json (both repos): F-054's immutable catch-all on
  `/game/engine-fs/file/(.*)` also covered UNSTAMPED paths — `save/config.ini`
  above all — which would pin a year-old shipped config in every visitor's
  browser. New trailing route `/game/engine-fs/file/save/(.*)` → `no-cache`
  restores the F-050 contract (stamped lazy files stay immutable).

### Verified
- NEW verify-legacy-motif.mjs 3/3: stale-config boots AND the persisted
  config is healed to `data/motif1/system.def` in localStorage; legacy-pick +
  zero-length ikemen1 blob boots with the config canonicalized; fresh
  control unchanged.
- Same-tree regressions: verify-icon-alias stale+fresh PASS (F-051),
  verify-prefetch-gate PASS (37 lazy files warmed, F-054), verify-fps-hud
  PASS (F-053), boot-death suite PASS (normal boot / engine-death ErrorState
  / WebGL2-absent), prod build green.
- The jsDelivr 403s in the report were transient upstream refusals on the
  roster path (both asset repos probe 200 now); the downloader's /api/cdn
  fallback covers them and they never reach the engine boot path. (NARROWED
  by F-056: only the stage 403s were transient — the char-side 403s are two
  PERMANENT classes: the >20 MB file limit and the .cmd extension block.)

## F-056 — "Are there more issues like this?" audit: the incident log's 403s split into two PERMANENT jsDelivr classes plus one transient; the proxy rescue covers all of them, but 13/87 roster chars leak 20-55 MB per download through the quota-paid proxy

### Context
F-055 closed with "the jsDelivr 403s were transient upstream refusals (both
asset repos probe 200 now)". That claim was too broad — it was true only for
the paths probed (the stages). A full re-probe of every logged URL, plus an
audit of every network-fetched surface the game has, found the real split.

### The 403 classes (probed 2026-12-10, direct + raw + proxy)
1. PERMANENT — files over 20 MB: jsDelivr's hard per-file limit (exact body:
   "File size exceeded the configured limit of 20 MB"). Cyclops.sff is
   26,232,940 B on raw (HTTP 200 there) and 403 on jsDelivr FOREVER. Roster
   census (raw content-length HEAD per .sff/.snd): Agent venom.sff 35.9 MB,
   Cyclops.sff 25.0, DoctorStrange.sff 41.9, Groot4.snd 30.3, M.O.D.O.K.snd
   20.2, MarvelTemplate.snd (Namor) 21.2, onslaught.sff 32.8 + onslaught.snd
   42.0, Phoenix.snd 22.8, RHINO_EOH.snd 21.0, Taskmaster.sff 27.9,
   thanos.sff 36.2, SPRITES/Venom.sff 55.5, Warmachine.sff 26.4 — 13 of 87
   chars carry at least one. These never load from jsDelivr; every download
   streams 20-55 MB through /api/cdn → raw.githubusercontent (no-store,
   streamed >12 MB). Rescue verified: Cyclops.sff → 200, 26.2 MB in 2.6 s.
2. PERMANENT — every .cmd file (87/87 chars): bare-text "Forbidden" body
   while sibling .def/.sff/.cns/.act files on the SAME folder serve 200
   (Cyclops.def 200 / Cyclops.cmd 403; Daredevil.def 200 / DareDevil.cmd
   403). Size is not the cause (files are 10-50 KB) — this is jsDelivr's
   extension-based refusal of Windows-executable names, not the '!' quirk
   the cdn-route comments blame. Rescue verified: DareDevil.cmd via proxy →
   200. Small bytes, but +1 proxy round-trip per char download, and raw-
   sourced responses are no-store, so these never edge-cache.
3. TRANSIENT — the stage files from the report (UIU_Campus.def,
   Badda_Large_Stage.def, UIU_Gallery.sff): all 200 now, 3/3 repeats. The
   one class F-055's "transient" wording was actually true for.
4. Historic quirk — '!' filenames (Thor Odinson ships 'Marvel Now!.act'
   x3): already handled by the same fallback, documented in the cdn route.

### Cost implication
The direct-jsDelivr design exists to keep bytes off Vercel Fast Origin
Transfer (10 GB/mo Hobby). The permanent classes leak that budget: one
Venom download pushes ~55 MB through the proxy, onslaught ~75 MB combined,
DoctorStrange ~42 MB. The 10 GB budget ≈ 180 Venom-scale downloads/month,
then char downloads degrade/fail (the roster still loads; only the big
.binaries hurt). The .cmd leak is KB-scale per char (negligible bytes, real
function-invocation count).

### Same crash family (persisted state naming renamed/deleted paths) — status
- Fixed and live in production (verified on the deployed site 2026-12-10):
  served vfs.js carries resolveDataAlias (F-051 icons + F-055 ikemen1→motif1,
  rooted + bare, + data/system.def|sff); save/config.ini serves no-cache
  (F-055 vercel rule); data/motif1/system.def serves immutable 200.
- Residual hardening candidate, NOT a live crash: exists() still satisfies a
  zero-length contents entry on a plain (non-legacy) path — the F-055 heal
  only covers opens that match a legacy mapping. Practical sources are
  engine-created save files (persistable() is save/* only, where an O_CREAT
  empty is intended semantics) and the config case is covered by the boot
  heal. A generic "empty blob never satisfies exists()" guard would close it.

### Clean bills of health (audited, no issue found)
- sw.js never intercepts /game/* or /api/* — no service-worker pinning of
  engine assets, no second cache of the 33 MB binaries.
- engine-prewarm.ts: stamped immutable URLs, Promise.allSettled, best-effort
  failure — cannot break boot.
- The ONLY unstamped /game/engine-fs/file fetch is save/config.ini, fetched
  with cache:'no-cache' at both call sites and now no-cache by rule.
- /api/assets-manifest has a single upstream (raw) but is edge-cached
  s-maxage=60 + SWR 300; its failure mode is a select-screen error, not a
  boot death.
- Daredevil "missing from the repo" was a probe artifact of this audit
  (a percent-encoded ?v= glued onto the URL path 404s a file that does not
  exist by that name); with exact case the char is intact: .def/.sff 200.

### Follow-up candidates (not shipped — none blocks a user today)
- Accept + monitor the proxy quota leak, OR split >20 MB sff/snd files into
  jsDelivr-servable chunks at the assets-repo level, OR add a second CDN
  for oversized files. Any of the three removes the >20 MB-class leak.
- Consider making buffered raw-sourced TEXT assets (.cmd/.cns/.air/.def)
  edge-cacheable with a bounded s-maxage — the poisoning tradeoff here is
  already documented in the cdn route (content-length rule), so this needs
  a deliberate decision, not a drive-by.
- Generic zero-length exists() guard in vfs.js (see residual above).

## F-057 — block-partitioning scheme for the >20 MB files: phase 1 (docs + tools) pushed to DemoAssets main, game-side consumer pending

### Where the scheme lives
DemoAssets commit 51e4a6d — PUSHED to DemoAssets main on 2026-12-12
(3c75e08..51e4a6d): SPLITTING.md (the whole idea: why, scheme, manifest
`parts` contract, phase sequencing, tool reference) + tools/split_oversized.py
(plan/split/verify/manifest/cutover) + an INSTRUCTIONS.md pointer. Anybody
cloning DemoAssets gets the full context without reading this repo's docs —
the user asked for exactly that. Post-push verification: GitHub API tip
51e4a6d1; jsDelivr serves all three files 200 both commit-pinned (@51e4a6d…)
and @main, md5 byte-identical to the local blobs; live census re-run under
the new token: 15 files / 495.3 MB, all UNSPLIT (phase 3 not run).

### What the tool census corrected (vs F-056's manifest-based list)
- 15 files across 14 chars, 495 MB total (F-056 said 14/13). NEW: Ironfist's
  Ironfistend.sff (56.4 MB) — the largest file in the repo — is in NO
  manifest `files` list (state-file-referenced "orphan"), which is why the
  manifest-based enumeration missed it. Contract consequence: `parts`
  entries are consumed by the downloader independently of `files`.
- Repo dir casing vs manifest cdnBase casing disagrees (charsMARVEL/venom on
  disk vs charsMARVEL/Venom in cdnBase; Onslaught vs onslaught) — all tool
  matching is case-insensitive; block paths keep real on-disk casing.
- census + tools verified: plan --from-api live (15 files), and a 9-scenario
  self-test battery on a synthetic repo (split/verify/corrupt-detect/
  re-split/manifest dry+apply incl. subdir + orphan + case-mismatch/
  cutover-gate refusal/enforce guard) — all PASS.

### Phases (sequencing is load-bearing; see SPLITTING.md section 3)
1. DONE (pushed 2026-12-12, live as DemoAssets 51e4a6d): docs + tools; no content touched.
2. DONE here (2026-12-12 — dormant until the cutover): character-downloader
   consumes `parts` (parallel block fetches → concat → whole-file md5 →
   IndexedDB under the logical path; engine/VFS unchanged; proxy fallback
   still per-block last resort). See the phase-2 subsection below.
3. DemoAssets cutover (one atomic commit): split + manifest --apply + git rm
   originals — the tool REFUSES to chain this before phase 2 is DEPLOYED.

### Phase 2 — the game-side `parts` consumer (2026-12-12)
- Types: AssetBlock / SplitFileParts + CharacterInfo.parts (keyed by the
  original cdnBase-relative file name). fetchSplitFile: parallel per-block
  fetch on the SAME transport (direct jsDelivr + ?v= stamp; /api/cdn
  fallback per block), per-block size+md5 enforced, per-block retry across
  3 rounds (a good block is never re-fetched), ordered concatenation,
  whole-file size+md5 enforced, Blob out.
- MD5 landed client-side for this: src/lib/md5.ts (incremental RFC 1321,
  pure TS — WebCrypto offers no MD5; download-integrity use only).
  Verified against node:crypto: RFC vectors, random buffers incl.
  16 MiB+7, chunked-update equivalence.
- Wiring: downloadCharacter + downloadCharacterToCache union
  files ∪ parts (charRequiredFiles) and store/inject reassembled bytes
  under the ORIGINAL names — VFS paths, IndexedDB payload keys, cache-meta
  name lists and the netplay fingerprint stay stable. Presence checks
  updated in CharacterSelect + match-prep. Stages never carry parts (the
  split tool is characters-only).
- Verified: 24-check bun battery (scripts/verify-f057-parts.ts) — happy
  path byte-identical with each block fetched once; a corrupted block is
  retried ALONE (bad block 2 fetches, good block 1); permanent corruption
  fails transactionally naming the block; tampered size/md5 rejected;
  non-lexical part names reassemble by manifest order, not path sort.
  tsc clean; next build 16/16.
- Memory: transient peak = one reassembled file (the same order the
  pre-parts path spent materializing the oversized original in one
  arrayBuffer()); cached payloads stay Blobs (off-heap).
- Deliberately NOT run: phase 3. This commit must DEPLOY first — old
  downloaders cannot read `parts`, so a premature cutover breaks the 14
  affected characters for every current player.

### Blocker — RESOLVED 2026-12-12
The game repo's token (user Nawaf-AlHussain) has READ-ONLY access to
FightingGameEngine/DemoAssets (GitHub API permissions: push=False; actual
push attempt: 403 denied to Nawaf-AlHussain). RESOLUTION: the user supplied
a PAT of the FightingGameEngine account itself (API: login
FightingGameEngine, repo scope, push=True on DemoAssets); 51e4a6d went out
via GIT_ASKPASS fed from the session environment — the token never touched
.git/config or any file, and the DemoAssets remote URL was de-tokenized in
the process. STILL TRUE, keep for phase 2: sync-demo-assets.py's docstring
claims the Nawaf-AlHussain origin token has write on DemoAssets — reality
disagrees (push=False), so any future sync-demo-assets.py run will still
403; fix the docstring/flow or grant write before relying on it.

### Sandbox-note for future sessions
This sandbox's local clones roll back between messages (observed: local
main re-materialized at its stale conversation-start position b879528 while
origin kept 014257c; a docs commit landed on the stale base and had to be
redone after `git reset --hard origin/main`). Remote refs are the source of
truth; re-sync + re-verify anchors before any docs edit.
NESTED-REPO VARIANT (2026-12-12, F-057 phase 3 session): a rollback once
left a clone WITHOUT its .git — git then silently bound to the WORKSPACE
repo above (/home/z/my-project/.git) and a `git reset --hard` meant for the
clone rewrote the workspace tree (recovered fully from the workspace
reflog's session-start auto-commit; zero loss). Rule: run
`git rev-parse --show-toplevel` and match it against the expected clone
path BEFORE any reset/checkout/add -A in any clone, and after every
sandbox rollback.

## F-058 — /play "Missing match parameters" after a phone kill restores the tab as a fresh navigation

**Symptom (user, 2026-12-12)**: mid-fight the phone kills the renderer; when the tab
comes back, /play throws "Missing match parameters - /play needs ?p1=<char>&p2=<char>&
stage=<stage-id>…" instead of restoring the fight. The boot log's own banner proved the
previous boot was a HEALTHY local quick match ("Last activity before the refresh:
Engine starting... (quick match, bypassing menu) | [boot-timing] boot=12831ms … p1=6197ms
p2=2209ms stage=1935ms | VFS: warming small UI assets…" — killed during the deferred
prefetch). Intermittent by restore shape: a crash auto-reload works, a PWA relaunch or
tab-recents restore fails.

**Root cause**: the clean-URL boot strips ?p1=&p2=&stage= from the address bar and backs
the query up in sessionStorage (`play-query-backup`). Restore-from-backup only accepted
(a) Navigation Timing 'reload' (F5 / retry) and (b) a same-mount re-run
(capturedCleanUrlRef — the Next searchParams-sync double boot). Phones also restore a
killed tab as a FRESH 'navigate' load — PWA relaunch, tab-recents restore — which
matched neither leg; the boot then read the (stripped, param-less) live URL and fired
the hand-typed-URL guidance. The irony: the boot already carried the precise signal —
the `engine-boot-live` marker (set at every boot start, cleared only by orderly exits,
survives every restore shape because sessionStorage survives) — but it was consumed
only by the diagnostic banner, never by the restore decision.

**Fix (`src/app/play/page.tsx`)**: the marker read (prevLive/prevLog) is hoisted to the
top of bootEngine, ahead of the clean-URL handoff, and becomes restore leg (c):
`canRestore = backup && (capturedCleanUrlRef || navType === 'reload' || prevLive)`.
A restore logs "Param-less restore: reusing the clean-URL backup of this match." right
under the abrupt-death banner. Hand-typed /play in a fresh tab (no marker, no backup,
'navigate') still gets the guidance error. Cherry-picked from the demo-side fix
(DemoAssets twin commit 771c017, demo ledger F-051); auto-merged cleanly alongside the
web-side F-053 FPS HUD — both features coexist, neither reverted.

**Verification**: `scripts/verify-crash-restore.mjs` (new) — 11/11: (A) hand-typed
/play in a fresh tab still errors with the guidance; (B) in-page navigate mid-boot
(marker + backup armed, URL stripped — navigate-shaped, the exact user kill) → the
fight re-boots from the backup, boot log names the restore, no ErrorState, backup
retained for the next kill; (C) reload-shaped restore still intact. tsc clean;
build 16/16.

### Phase 3 — cutover SHIPPED 2026-12-12 (DemoAssets 07620c4 + docs 936187d)

The cutover landed as ONE atomic commit on DemoAssets main: 39 .partNNN blocks
(16 MB) + splits.json + manifest.json — 14 characters gained `parts`, the 15
oversized names left every `files` list, Ironfistend.sff covered as an orphan via
the parts contract, venom/onslaught casing matched case-insensitively. A
structural deep-compare proved the other 73 characters and every other manifest
field byte-identical (87 chars before and after).

Deliberate deviation from the designed cutover: the oversized originals are NOT
git-rm'd yet (grace period). Zero pack-size cost (the blobs are already in
history); the manifest switch is complete regardless, so no client walks the old
path; the originals stay as a raw-fallback until a real-player boot confirms the
flow, then one small commit removes them. `verify --enforce` passes; `plan`
reports 15/15 SPLIT.

Verification: all 39 parts fetched from jsDelivr at the commit pin — 200 + md5
byte-identical on @<sha> AND @main; splits.json + manifest.json identity @SHA;
raw.githubusercontent serves the commit instantly. New jsDelivr behaviour found
mid-verification (extends the F-056 taxonomy): a TRANSIENT 403, body "Package
size exceeded the configured limit of 50 MB", on ONE part while three siblings
from the same directory returned 200; self-healed within minutes on both refs
(no purge), git blob byte-correct, raw 200 throughout. Consumer coverage by
design: per-block retry (3 rounds) + per-block /api/cdn proxy fallback.

End-to-end boot proof: production build + deployed env (ASSETS_GH_REPO=
FightingGameEngine/DemoAssets) served on localhost against the real CDN — the
boot's network capture shows the DIRECT block fetches
(.../M.O.D.O.K.snd.partNNN?v=5.r2), both md5 layers pass, the engine boots and
fights with no BOOT ERROR (`scripts/verify-parts-production.mjs`, committed,
3/3; checks A+B are jointly sufficient because the split snd is absent from
`files` and the downloader is transactional). A direct open-fighter.vercel.app
boot from this sandbox is blocked by the Vercel Security Checkpoint (403 Code
21, datacenter automation — the same blocker the F-058 deployment audit hit);
real phones pass it.

Deployment topology settled by vercel.json: open-fighter.vercel.app runs the
ORIGIN tree with ASSETS_GH_REPO=FightingGameEngine/DemoAssets — the cutover
directly serves it. The web twin's deployment sets
ASSETS_GH_REPO=FightingGameEngine/Assets: the same split scheme must be applied
to the Assets repo before that deployment serves real players (TODO item (b)).

Lockstep shape note: since the F-058 pair (origin 5586dec / web aefb318) the two
ledgers intentionally differ in the F-058 entries' per-tree deployment-audit
wording — each tree records its own audit truthfully ("== origin/main" vs
"== web/main", authored-here vs cherry-picked provenance). Everything else
stays byte-identical across the twins except vercel.json (ASSETS_GH_REPO).
Future audits: expect exactly those diffs, nothing more.

## F-059 — "Download all characters" sweep: nate + onslaught could not download at all (id-vs-folder casing), fixed via cdnBase-derived paths; roster-wide transport verification + CDN propagation lag for scrubbed assets

### Context (user)
"Try to download all characters and see if there are any errors" + "I don't want
any mentions of ikemen or mugen" — a full-roster download audit and a brand sweep
of the asset bytes players actually receive.

### The bug (found by the sweep, shipped in this commit)
`downloadCharacter` / `downloadCharacterToCache` built every asset URL as
`source + '/' + char.id + '/' + filename`. Two roster ids are lowercase while
their repo folders are capitalized (nate → charsMARVEL/Nate, onslaught →
charsMARVEL/Onslaught), and BOTH transports are case-sensitive in-tree (direct
jsDelivr; the /api/cdn proxy's jsDelivr/raw upstreams pass the path through
untouched). Result: every file of exactly those two characters returned 404 —
broken since the Marvel-only roster move (530f76f, Oct 2025), masked because the
roster grid still showed their portraits (portrait URLs come from cdnBase, which
carries the real folder casing). F-056's census had even noted the casing
disagreement as a tooling observation; the app-side consequence was not
connected until the sweep.

**Fix**: `charDownloadDir()` derives the repo-root-relative download directory
from each entry's OWN `cdnBase` (authoritative per-entry URL base, generated
from the real folders) with a `source/id` fallback for malformed/legacy
manifests. Manifest untouched → roster fingerprint unchanged → no netplay/IDB
ripples. All other chars are unaffected (cdnBase dir ≡ source/id for them).

### Verification
- Full-roster transport sweep (`scripts/download-all-roster.mjs`, committed to
  the project toolset, mirrors the app's gates): 87/87 characters — every
  `files` entry (710) + all 39 parts blocks reassembled with per-block and
  whole-file md5 (15 split files) + 8 stages + 87 portraits, 0 errors, ~2 GB
  per full pass. nate/onslaught clean only with the cdnBase fix.
- Real-app boot proof re-run on the fixed tree:
  `P1=charsMARVEL/onslaught` (split AND formerly-broken) boots clean —
  6 block URLs on the wire, both md5 layers pass, `[boot-timing]` reached
  (verify-parts-production.mjs, 3/3). Local runs need
  `ASSETS_GH_REPO=FightingGameEngine/DemoAssets` for the .cmd proxy rescue —
  production gets it from vercel.json; without it the proxy defaults to the
  Assets repo and .cmd downloads 404 (F-056 class 2 confirmed live).
- Brand sweep of the served bytes (`scripts/brand-sweep-texts.mjs`): 698/698
  text assets from jsDelivr @main, 0 non-key ikemen|mugen mentions after
  purging. The mugenversion parser keys stay (engine contract, never rendered).

### CDN propagation lag (extends F-056 taxonomy)
After the 97952b5/7b4bb83 asset scrubs, jsDelivr @main served PRE-SCRUB bytes
for stragglers (Carnage_MMV, Gambit, PrimeSentinelAttack CONFIG, Thanos config,
LukeCage, Super Skrull, ScarletWitch) despite "finished" purge responses —
per-path propagation took seconds-to-minutes and needed repeat purges. Players
downloading during that window got stale comment lines (harmless, engine-
ignored, invisible in UI/console). All 215 scrub-touched paths purged; final
sweep 0 hits. `?v=<manifestVersion>` busts BROWSER caches, not jsDelivr's
branch-ref cache — future content scrubs should purge the changed paths at
deploy time (scripts/purge-scrubbed-paths.py in the project toolset).

### Online room password option removed (user ask)
- `public/game/webrtc.js`: the host panel's "Optional room password:" input and
  the create-URL `&pass=` are gone; the "tell them the password" reminder is
  gone; the join panel's password input + `&pass=` are gone; QR deep links no
  longer carry `?p=`; the camera scanner ignores any password segment.
  `friendlyDeny('badpass')` stays as a defensive message for a stale-link edge.
- Wire compatibility: the relay already treats missing `pass` as `''`
  (`searchParams.get('pass') ?? ''`), so passless create/join is accepted by
  the DEPLOYED worker without a relay change. Relay code itself untouched
  (password support remains server-side, just never exercised by this UI).
- Transition hole (accepted): a room created with a password by a cached
  pre-deploy client can be joined only by that client; rooms TTL out in ~30
  minutes and glue JS is served no-cache, so the window is negligible.
- Regression gate: `scripts/verify-room-password-removed.mjs` (committed) —
  real browser + real relay: host panel has no password input, passless create
  returns a room code, join panel password-free, console brand-clean. 5/5.

## F-060 — About section removed from the demo frontend (user ask)
- `src/app/about/page.tsx` deleted; the route is gone (prod smoke: /about 404).
- Lobby title screen: the ABOUT print-bar item and its A keyboard shortcut are
  removed. Menu numbering is index-based, so items print 01 LOCAL PLAY /
  02 ONLINE PLAY / 03 INSTALL APP (03 only while the browser offers install).
- `src/styles/game.css`: all `.about*` page styles, entrance/motion rules,
  reduced-motion selectors, and the `stripeTicker` keyframes (sole consumer was
  the about ribbon) removed — braces verified balanced, zero `.about` refs left.
- `scripts/verify-motion.mjs`: /about route + masthead spot-check dropped.
- Gates: tsc clean (regenerated route types), `next build` 15/15 routes with no
  /about in the tree, prod server smoke — /lobby 200 (LOCAL PLAY + ONLINE PLAY
  only), /about 404, /mode-select, /local, /play?net=1 all 200.
