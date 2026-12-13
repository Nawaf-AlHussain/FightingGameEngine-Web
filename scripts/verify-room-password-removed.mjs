// verify-room-password-removed.mjs — regression gate: the online room flows
// must offer NO password option anymore.
//
// Evidence captured (real browser, real relay):
//   1. HOST panel: no password input ("Optional room password:" /
//      "leave blank for none"), 'Create room' present
//   2. Room creation over the wire with NO pass query param — room code
//      renders (relay accepted passless create)
//   3. JOIN panel: no password input, code input present
//   4. Zero password strings anywhere in the panel DOM
//   5. Console brand scan (ikemen|mugen) stays clean in the net flow
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'https://open-fighter.vercel.app';
const results = [];
const t0 = Date.now();
const mark = (s) => console.log(`[t+${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}`);
const record = (name, pass, info = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? ' — ' + info : ''}`);
  mark(`done: ${name.slice(0, 30)}`);
};

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const consoleLines = [];
page.on('console', (m) => { const t = m.text(); if (t) consoleLines.push(t); });
page.on('pageerror', (e) => consoleLines.push('PAGEERROR: ' + e.message.slice(0, 200)));

async function openRolePhase() {
  await page.goto(BASE + '/play?net=1', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.getByText('HOST GAME', { exact: false }).first().waitFor({ timeout: 120000 });
}

async function panelText() {
  return page.evaluate(() => document.body.innerText);
}

// ---- HOST flow -----------------------------------------------------------
mark('opening role phase (host)');
await openRolePhase();
mark('role phase visible; clicking HOST GAME');
await page.getByText(/host game/i).first().click();
mark('clicked HOST GAME; waiting for CREATE ROOM');
await page.getByText(/create room/i).first().waitFor({ timeout: 60000 });
mark('CREATE ROOM visible');
let text = await panelText();
record('A: host panel shows Create room, NO password input',
       /Create room/i.test(text) && !/Optional room password/i.test(text) &&
       !/leave blank for none/i.test(text));
await page.getByText(/create room/i).first().click();
// Room code appears as a short monospace block after the relay answers.
let code = '';
try {
  await page.waitForFunction(() => {
    const el = [...document.querySelectorAll('div')].find(d =>
      /^[a-z0-9]{4,8}$/.test((d.textContent || '').trim()) &&
      /room code/i.test(d.parentElement?.textContent || ''));
    return !!el;
  }, { timeout: 45000 });
  mark('room code appeared');
  code = await page.evaluate(() => {
    const el = [...document.querySelectorAll('div')].find(d =>
      /^[a-z0-9]{4,8}$/.test((d.textContent || '').trim()) &&
      /room code/i.test(d.parentElement?.textContent || ''));
    return el ? el.textContent.trim() : '';
  });
} catch { /* handled below */ }
record('B: room created over the relay WITHOUT a pass param', /^[a-z0-9]{4,8}$/.test(code),
       code ? `code ${code}` : 'no code appeared');
text = await panelText();
record('C: host panel stays password-free after creation (no reminder line)',
       !/password/i.test(text), text.includes('Give this room code') ? 'code panel live' : '');

// ---- JOIN flow -----------------------------------------------------------
mark('opening role phase (join)');
await openRolePhase();
await page.getByText(/join game/i).first().click();
mark('clicked JOIN GAME');
await page.getByText(/join room/i).first().waitFor({ timeout: 60000 });
mark('JOIN ROOM visible');
text = await panelText();
record('D: join panel has code input, NO password input',
       /Join room/i.test(text) && /room code/i.test(text) &&
       !/Room password/i.test(text) && !/if they set one/i.test(text));

// ---- console brand scan ---------------------------------------------------
const brand = consoleLines.filter(l => /ikemen|mugen/i.test(l));
record('E: console stays brand-clean in the net flow', brand.length === 0,
       brand.length ? brand.slice(0, 3).join(' | ') : `${consoleLines.length} lines scanned`);

await browser.close();
const pass = results.every(r => r.pass);
console.log(`\nRESULT: ${pass ? 'ALL CHECKS PASS' : 'FAILURES PRESENT'} (${results.filter(r => r.pass).length}/${results.length})`);
process.exit(pass ? 0 : 1);
