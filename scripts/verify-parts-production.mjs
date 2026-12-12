// verify-parts-production.mjs — F-057 phase-3 live proof: a real boot on
// production that downloads a SPLIT character's oversized file through the
// parts contract (block URLs on the wire, reassembly, md5, VFS inject).
//
// Evidence captured:
//   1. network requests to "*.partNNN" block URLs (the parts path in flight)
//   2. the boot reaching [boot-timing] with no BOOT ERROR — only possible if
//      the split snd (absent from `files` since the cutover commit) arrived
//      via `parts` (the downloader is transactional: a failed parts download
//      aborts the character and the boot errors out)
//   3. the boot-timing line itself, for the ledger.
//
// Char refs are source/id form exactly as the select screens pass them.
// Defaults name the smallest SPLIT character (M.O.D.O.K — 2-block snd) and
// the smallest non-split one; override with P1/P2/STAGE env.
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'https://open-fighter.vercel.app';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const p1 = process.env.P1 || 'charsMARVEL/M.O.D.O.K';
const p2 = process.env.P2 || 'charsMARVEL/PrimeSentinelAttack';
const stage = process.env.STAGE || 'Bookshop';
const MATCH = `/play?p1=${encodeURIComponent(p1)}&p2=${encodeURIComponent(p2)}&p2ai=8&stage=${encodeURIComponent(stage)}&qmode=quickvs`;

const partReqs = [];
const otherCdn = [];
const results = [];
const record = (name, pass, info = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? ' — ' + info : ''}`);
};

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({
  viewport: { width: 844, height: 390 }, deviceScaleFactor: 2,
  isMobile: true, hasTouch: true, userAgent: UA,
});
const page = await ctx.newPage();
const consoleLines = [];
page.on('console', (m) => { const t = m.text(); if (t) consoleLines.push(t); });
page.on('pageerror', (e) => consoleLines.push('PAGEERROR: ' + e.message.slice(0, 200)));
page.on('request', (r) => {
  const u = r.url();
  if (/\.part\d{3}(\?|$)/.test(u)) partReqs.push(u);
  else if (/jsdelivr|\/api\/cdn\//.test(u)) otherCdn.push(u);
});

console.log(`booting ${BASE}${MATCH}`);
await page.goto(BASE + MATCH, { waitUntil: 'domcontentloaded', timeout: 90000 });

const deadline = Date.now() + 300 * 1000;
let bootText = '';
let done = false;
while (Date.now() < deadline && !done) {
  await new Promise(r => setTimeout(r, 2000));
  try { bootText = await page.evaluate(() => document.querySelector('#boot')?.textContent || ''); } catch { /* nav */ }
  done = /\[boot-timing\]/.test(bootText) || /BOOT ERROR/.test(bootText);
}

const timing = (bootText.match(/\[boot-timing\][^\n]*/) || [''])[0];
const errLine = (bootText.match(/BOOT ERROR[^\n]*/) || [''])[0];
record('A: boot reached [boot-timing] without BOOT ERROR',
       /\[boot-timing\]/.test(bootText) && !/BOOT ERROR/.test(bootText),
       timing || errLine || 'timeout');
record('B: parts block URLs fetched on the wire', partReqs.length > 0,
       partReqs.length ? `${partReqs.length} block request(s), first: ${partReqs[0].slice(0, 120)}` : 'none seen');
// The transactional downloader makes A+B jointly sufficient: the split snd is
// NOT in `files` since the cutover, so a completed boot proves it arrived via
// parts (a failed parts download aborts the character and the boot errors).
// The terminal line is best-effort only — the boot terminal scrolls.
const sndReady = /Downloaded[^\n]*M\.O\.D\.O\.K\.snd/i.test(bootText) ||
                 /Downloaded[^\n]*\.snd/i.test(bootText);
record('C: split snd arrival corroborated (terminal line, or A+B jointly)',
       sndReady || (/\[boot-timing\]/.test(bootText) && partReqs.length > 0),
       sndReady ? '(boot terminal)' : 'terminal scrolled; A+B cover the arrival');

const interesting = consoleLines.filter(l => /parts|part\d|Error downloading|md5/i.test(l)).slice(0, 20);
if (interesting.length) console.log('console highlights:\n  ' + interesting.join('\n  '));
if (!done) {
  console.log('--- boot text tail (timeout) ---');
  console.log(bootText.slice(-1500));
}
await browser.close();
const pass = results.every(r => r.pass);
console.log(`\nRESULT: ${pass ? 'ALL CHECKS PASS' : 'FAILURES PRESENT'} (${results.filter(r => r.pass).length}/${results.length})`);
process.exit(pass ? 0 : 1);
