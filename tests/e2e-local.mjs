// Browser test of the app in local test mode (no Firebase): children, screen time, languages, history paging, export.
// Usage: node tests/e2e-local.mjs   (needs `playwright` installed; serves public/ with a local-mode copy of the config)
import { chromium } from 'playwright';
import { cpSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
const dir = join(tmpdir(), 'nidito-e2e'); rmSync(dir, { recursive: true, force: true });
cpSync(new URL('../public', import.meta.url).pathname, dir, { recursive: true });
writeFileSync(join(dir, 'firebase-config.js'), 'export const firebaseConfig = {};\n'); // empty = local mode
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/json', '.png': 'image/png' };
const srv = createServer((req, res) => { try { const f = join(dir, req.url.split('?')[0] === '/' ? 'index.html' : req.url.split('?')[0]); const b = readFileSync(f); res.writeHead(200, { 'content-type': types[extname(f)] || 'text/plain' }); res.end(b); } catch { res.writeHead(404); res.end(); } }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
let fails = 0; const ok = (name, cond) => { console.log(cond ? 'ok  ' : 'FAIL', name); if (!cond) fails++; };
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] }); const p = await b.newPage({ viewport: { width: 390, height: 900 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept('Mateo'));
await p.goto(url); await p.waitForTimeout(700);
ok('app opens in local mode', await p.isVisible('#app'));
ok('child switcher hidden with one child', await p.isHidden('#baby-select'));
ok('screen-time tile off by default', await p.isHidden('#tile-screen'));
await p.click('nav [data-view=settings]'); await p.check('#set-screen'); await p.click('nav [data-view=home]'); await p.waitForTimeout(300);
await p.click('#tile-screen'); await p.click('[data-m="45"]'); await p.waitForTimeout(400);
ok('screen time logged', (await p.textContent('#screen-sub')).includes('45'));
await p.click('#btn-add-baby'); await p.waitForTimeout(500);
ok('switcher shows with two children', await p.isVisible('#baby-select'));
ok('second child starts empty (screen setting is per child)', await p.isHidden('#tile-screen'));
await p.selectOption('#baby-select', 'b1'); await p.waitForTimeout(300);
ok('first child keeps its data', (await p.textContent('#screen-sub')).includes('45'));
await p.click('nav [data-view=history]'); await p.waitForTimeout(300);
ok('history lists the entry and a load-more button', (await p.locator('#history-list .row').count()) >= 1 && await p.isVisible('#btn-more'));
await p.click('nav [data-view=settings]');
await p.selectOption('#set-lang', 'pt-BR'); await p.waitForTimeout(300);
ok('Portuguese applies', (await p.textContent('#view-settings h2')) === 'Ajustes');
const dl = p.waitForEvent('download'); await p.click('#btn-export'); const d = await dl;
ok('CSV export downloads', d.suggestedFilename() === 'nidito.csv');
ok('no page errors', errs.length === 0); if (errs.length) console.log(errs);
await b.close(); srv.close(); process.exit(fails ? 1 : 0);
