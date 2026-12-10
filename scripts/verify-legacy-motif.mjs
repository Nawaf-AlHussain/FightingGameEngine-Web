// verify-legacy-motif.mjs — verifies F-055: a returning player whose browser
// state still names the PRE-F-048 motif directory (data/ikemen1/) must boot.
//
// F-048 renamed the motif tree ikemen1 -> motif1 and deleted the old files.
// State written before the scrub (persisted save/config.ini, the
// engine-lite:motif theme pick, the engine's binary-bound embedded
// defaultConfig.ini) still names data/ikemen1/system.def. The engine's Go
// loadMotif PANICS when that open fails ("Can't load motif ... No such file
// or directory") and the whole boot dies — the reported live incident.
//
// Cases (each seeds a faithful returning-player browser state):
//   stale-config        — persisted config naming ikemen1 (+ legacy icons):
//                         must boot; config must be healed to motif1 and
//                         RE-PERSISTED so the engine's own reads see it.
//   legacy-pick-empty   — stale theme pick data/ikemen1/system.def that only
//                         "exists" as a zero-length persisted blob: must boot
//                         (alias serves motif1 content, argv canonicalized).
//   fresh               — no seed, control: must boot as before.

import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const BASE = process.env.BASE || 'http://localhost:3000';
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

// Faithful pre-F-048 player config: shipped config with BOTH legacy names
// restored (motif dir + mascot icons — F-051 already aliases the icons).
const STALE_CONFIG_B64 = Buffer.from(
  readFileSync(join(REPO, 'public/game/engine-fs/file/save/config.ini'), 'utf8')
    .replace(/icon_(256|96|48)\.png/g, 'IkemenCylia_$1.png')
    .replace(/motif1/g, 'ikemen1')
).toString('base64');

async function bootCase(name, { seedConfig, seedPick, seedEmptyBlob }) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  await ctx.addInitScript(({ cfg, pick, emptyBlob }) => {
    if (cfg) localStorage.setItem('engine-vfs12:save/config.ini', cfg);
    if (pick) localStorage.setItem('engine-lite:motif', pick);
    if (emptyBlob) localStorage.setItem('engine-vfs12:data/ikemen1/system.def', ''); // zero-length
  }, { cfg: seedConfig || null, pick: seedPick || null, emptyBlob: seedEmptyBlob });
  const page = await ctx.newPage();
  const lines = [];
  page.on('console', (m) => lines.push(m.text()));
  page.on('pageerror', (e) => lines.push('pageerror: ' + e.message));
  page.on('dialog', (d) => {
    lines.push('[native dialog] ' + d.message());
    d.dismiss().catch(() => {});
  });
  await page.goto(
    `${BASE}/play?p1=charsMARVEL/Abomination&p2=charsMARVEL/Beast&stage=Badda_Large_Stage&p2ai=4&qmode=arcade`,
    { waitUntil: 'domcontentloaded' }
  );

  let booted = false;
  try {
    await page.waitForSelector('canvas#ikemen-canvas', { timeout: 120000 });
    booted = true;
  } catch { /* canvas never appeared */ }
  await page.waitForTimeout(1200); // let the 400ms persist debounce land

  // The heal must be durable: the persisted config itself carries motif1 now.
  let persistedMotif = null;
  try {
    const raw = await page.evaluate(() => localStorage.getItem('engine-vfs12:save/config.ini'));
    if (raw) persistedMotif = (/^\s*Motif\s*=\s*(.+)$/mi.exec(atob(raw)) || [])[1]?.trim() || null;
  } catch { /* evaluate after close */ }

  const panicked = lines.some((t) => /Can't load motif|Panic:|ENGINE CRASHED/i.test(t));
  const healedLog = lines.some((t) => /\[vfs\] healed legacy motif/.test(t));
  console.log(`[${name}] booted=${booted} panicked=${panicked} healedLog=${healedLog} persistedMotif=${persistedMotif}`);
  for (const t of lines.filter((t) => /Can't load motif|No such file|panic/i.test(t))) {
    console.log('   |', t.slice(0, 160));
  }
  await browser.close();
  return { booted, panicked, healedLog, persistedMotif };
}

const stale = await bootCase('stale-config (ikemen1 motif + legacy icons)', {
  seedConfig: STALE_CONFIG_B64,
});
const pick = await bootCase('legacy-pick + zero-length ikemen1 blob', {
  seedConfig: STALE_CONFIG_B64,
  seedPick: 'data/ikemen1/system.def',
  seedEmptyBlob: true,
});
const fresh = await bootCase('fresh-config (control)', {});

let ok = true;
if (!stale.booted || stale.panicked) { ok = false; console.log('FAIL stale-config: boot still dies on legacy motif'); }
else if (stale.persistedMotif !== 'data/motif1/system.def') { ok = false; console.log(`FAIL stale-config: persisted config not healed (got ${stale.persistedMotif})`); }
else console.log('PASS stale-config: booted, legacy motif healed to data/motif1/system.def and re-persisted');

if (!pick.booted || pick.panicked) { ok = false; console.log('FAIL legacy-pick: zero-length-blob state still crashes boot'); }
else if (pick.persistedMotif !== 'data/motif1/system.def') { ok = false; console.log(`FAIL legacy-pick: persisted config not canonicalized (got ${pick.persistedMotif})`); }
else console.log('PASS legacy-pick: booted on aliased motif1 content, persisted config carries the shipped motif path');

if (!fresh.booted || fresh.panicked) { ok = false; console.log('FAIL fresh: control boot regressed'); }
else console.log('PASS fresh: control boot unaffected');

process.exit(ok ? 0 : 1);
