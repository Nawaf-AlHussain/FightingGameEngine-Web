// verify-crash-restore.mjs — verifies the F-051 fix: a phone that kills the
// renderer mid-boot/mid-fight and restores the tab as a FRESH NAVIGATION
// (PWA relaunch, tab-recents restore — Navigation Timing says 'navigate',
// not 'reload') must not hit "Missing match parameters": the boot restores
// the match from the clean-URL backup (the engine-boot-live marker proves
// the abrupt death on THIS tab, and sessionStorage survives every restore
// shape).
//
//   A) Regression: hand-typed /play in a fresh tab STILL shows the guidance
//      error (no backup, no marker → no restore).
//   B) The fixed path: boot a local fight (URL stripped to /play, match
//      backed up, boot-live marker set), then navigate IN-PAGE to /play
//      DURING the boot window — a fresh 'navigate' with sessionStorage
//      intact, exactly what a killed tab's restore looks like → fight
//      re-boots (canvas up), boot log carries the restore line, no
//      ErrorState. (Navigating mid-boot avoids racing the headless engine's
//      short software-rendered fights: it is also the real phone shape —
//      the user's kill happened during VFS warming.)
//   C) Reload leg intact: boot → page.reload() (Navigation Timing 'reload')
//      → the pre-existing restore leg still re-boots the fight.

import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://127.0.0.1:3311';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
// charRef form (source/id) exactly as the select screens pass it; smallest
// roster character + smallest stage keeps CDN downloads fast. Override via
// env when probing a deployment whose manifest pin differs (e.g. production
// Assets vs demo DemoAssets rosters do not share ids): P1, P2, STAGE.
const p1 = process.env.P1 || 'charsStreetFighterII/12_ukyo';
const p2 = process.env.P2 || p1;
const stage = process.env.STAGE || 'Bookshop';
const MATCH = `/play?p1=${encodeURIComponent(p1)}&p2=${encodeURIComponent(p2)}&p2ai=8&stage=${encodeURIComponent(stage)}&qmode=quickvs`;

const results = [];
const record = (name, pass, info = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? ' — ' + info : ''}`);
};

async function poll(page, fn, timeoutS, everyMs = 500, ...args) {
  const deadline = Date.now() + timeoutS * 1000;
  while (Date.now() < deadline) {
    try { if (await page.evaluate(fn, ...args)) return true; } catch { /* navigation */ }
    await new Promise(r => setTimeout(r, everyMs));
  }
  return false;
}

const canvasUp = () => {
  const c = document.querySelector('canvas#ikemen-canvas');
  return !!c && c.width > 0;
};
const fullBoot = (page) => page.evaluate(
  () => document.querySelector('#boot')?.textContent || ''
);

async function newMobilePage(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 844, height: 390 }, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, userAgent: UA,
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR: ' + e.message.slice(0, 160)));
  return { ctx, page };
}

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });

// --- Test A: hand-typed /play in a fresh tab → guidance error stays ---------
{
  const { ctx, page } = await newMobilePage(browser);
  await page.goto(`${BASE}/play`);
  const err = await poll(page, () => !!document.querySelector('.error-state'), 90);
  record('A: hand-typed /play still errors (no silent boot)', err);
  if (err) {
    // The boot terminal flushes on rAF, which can land just after the
    // error-state paint — give the last log line a beat to reach the DOM.
    await new Promise(r => setTimeout(r, 1200));
    const boot = await fullBoot(page);
    record('A: guidance names the params', boot.includes('Missing match parameters'), boot.slice(-160).replace(/\n/g, ' | '));
  }
  await ctx.close();
}

// --- Test B: fresh-'navigate' restore after an abrupt death (the fix) -------
{
  const { ctx, page } = await newMobilePage(browser);
  await page.goto(`${BASE}${MATCH}`);
  // The phone-kill simulation: navigate in-page as soon as the boot has
  // written its state (marker + backup + stripped URL) — the renderer dies
  // mid-boot with no orderly exit, then the tab comes back as a fresh
  // navigation. sessionStorage survives both in the browser and here.
  const armed = await poll(page, (enc) => {
    const m = sessionStorage.getItem('engine-boot-live');
    const b = sessionStorage.getItem('play-query-backup') || '';
    return !!m && b.includes('p1=' + enc) && location.search === '';
  }, 60, 200, encodeURIComponent(p1));
  record('B: boot armed (marker + backup + URL stripped)', armed);
  if (armed) {
    await page.evaluate(() => { window.location.href = '/play'; });
    await page.waitForNavigation({ waitUntil: 'load', timeout: 30000 }).catch(() => {});
    const navType = await page.evaluate(
      () => (performance.getEntriesByType('navigation')[0] || {}).type || ''
    );
    record('B: restore navigation is navigate-shaped (the shape the old code missed)', navType === 'navigate', navType);
    const restored = await poll(page, canvasUp, 150);
    record('B: fight re-boots from backup (canvas up)', restored);
    if (restored) {
      const boot = await fullBoot(page);
      record('B: boot log names the restore', boot.includes('clean-URL backup'));
      await new Promise(r => setTimeout(r, 4000));
      const err = await page.$('.error-state');
      record('B: no ErrorState after restore', !err, err ? 'error-state visible' : '');
      const store = await page.evaluate(() => ({
        p1: (sessionStorage.getItem('play-query-backup') || '').includes('p1='),
        url: location.pathname,
      }));
      record('B: backup retained for the next kill', store.p1 && store.url === '/play');
    } else {
      const boot = await fullBoot(page);
      const err = await page.$('.error-state');
      record('B: no ErrorState after restore', false, (err ? boot.slice(-200) : 'no canvas in 150s').replace(/\n/g, ' | '));
    }
  }
  await ctx.close();
}

// --- Test C: reload-shaped restore (pre-existing leg, must stay intact) -----
{
  const { ctx, page } = await newMobilePage(browser);
  await page.goto(`${BASE}${MATCH}`);
  const booted = await poll(page, canvasUp, 150);
  record('C: first boot reaches canvas', booted);
  if (booted) {
    await page.reload({ waitUntil: 'load' });
    const restored = await poll(page, canvasUp, 150);
    record('C: F5/reload restore still re-boots the fight', restored);
    if (restored) {
      const boot = await fullBoot(page);
      record('C: boot log names the restore', boot.includes('clean-URL backup'));
    }
  }
  await ctx.close();
}

await browser.close();
const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
