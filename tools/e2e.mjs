const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
import { readFileSync } from 'node:fs';
const BASE = process.env.BASE ?? 'http://localhost:3102';
const LOG = process.argv[2];
const SHOTS = process.argv[3];
const lastLink = (kind) => {
  const m = [...readFileSync(LOG, 'utf8').matchAll(new RegExp(`\\?${kind}=([^\\s]+)`, 'g'))];
  return m.at(-1)[1];
};
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const errors = [];
async function ctx(phone) {
  const c = await browser.newContext(
    { locale: 'hu-HU', ...(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 } : { viewport: { width: 1200, height: 900 } }) },
  );
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return p;
}
async function register(p, name, email) {
  await p.goto(`${BASE}/#/register`);
  await p.fill('input[autocomplete=name]', name);
  await p.fill('input[type=email]', email);
  await p.fill('input[type=password]', 'jelszo123');
  await p.click('button.btn-primary');
  await p.waitForSelector('.rules');
  await p.screenshot({ path: `${SHOTS}/rules-${name}.png`, fullPage: true });
  for (const cb of await p.locator('.rules input[type=checkbox]').all()) await cb.check();
  await p.click('text=Elfogadom');
  await p.waitForSelector('text=Erősítsd meg');
  await p.goto(`${BASE}/?verify=${lastLink('verify')}`);
  await p.waitForSelector('text=megerősítve');
}

const boss = await ctx(false);
await register(boss, 'Boss', 'boss@x.hu');
await boss.goto(`${BASE}/#/admin`);
await boss.fill('form.form-row input >> nth=0', 'Csocsó Klub');
await boss.fill('form.form-row input >> nth=1', 'Marosvásárhely');
await boss.click('text=Létrehozás');
await boss.waitForSelector('text=Asztalok');
for (const n of ['Asztal 1', 'Asztal 2']) {
  await boss.fill('input[placeholder^="#"]', n);
  await boss.click('text=Asztal hozzáadása');
  await boss.waitForSelector(`b:text("${n}")`);
}
await boss.click('text=Új pult-kulcs');
const barLink = await boss.textContent('code.break');
await boss.screenshot({ path: `${SHOTS}/admin.png`, fullPage: true });
const locId = boss.url().split('/admin/l/')[1];
await boss.goto(`${BASE}/#/admin/l/${locId}/qr`);
await boss.waitForSelector('.sticker');
await boss.screenshot({ path: `${SHOTS}/stickers.png` });
const qrLink = await boss.getAttribute('.sticker svg', 'aria-label');
console.log('bar link', barLink, 'qr', qrLink);

const bar = await ctx(false);
await bar.goto(barLink);
await bar.waitForSelector('text=Pult nyitása');
await bar.click('text=Pult nyitása');
await bar.waitForSelector('text=A pult nyitva van');

const anna = await ctx(true);
await register(anna, 'Anna', 'anna@x.hu');
await anna.goto(qrLink);
await anna.waitForSelector('text=Rendben van az asztal?');
await anna.screenshot({ path: `${SHOTS}/table-free.png`, fullPage: true });
await anna.click('text=Igen, rendben van');
await anna.click('text=Foglalás: 30 perc');
await anna.waitForSelector('.ticket');
await anna.screenshot({ path: `${SHOTS}/ticket.png`, fullPage: true });

await bar.waitForSelector('text=Labda kiadva', { timeout: 10000 });
await bar.click('text=Labda kiadva');
await bar.waitForSelector('.list li >> text=Anna');
await bar.screenshot({ path: `${SHOTS}/bar.png`, fullPage: true });

const bela = await ctx(true);
await register(bela, 'Béla', 'bela@x.hu');
await bela.goto(qrLink);
await bela.waitForSelector('text=Beállok a sorba');
await bela.click('text=Beállok a sorba');
await bela.waitForSelector('text=Sorban állsz: 1. vagy');
await bela.screenshot({ path: `${SHOTS}/queue.png`, fullPage: true });

await anna.waitForSelector('text=Labda nálad', { timeout: 10000 });
anna.on('dialog', (d) => d.accept());
await anna.click('text=Befejezem');
await anna.waitForSelector('text=Az asztal a sorban állónak van felajánlva');
await bela.reload();
await bela.waitForSelector('text=Te jössz!');
await bela.screenshot({ path: `${SHOTS}/offered.png`, fullPage: true });

await anna.goto(`${BASE}/#/l/${locId}`);
await anna.click('text=Jelzem');
await anna.waitForSelector('text=(te)');
await anna.screenshot({ path: `${SHOTS}/location.png`, fullPage: true });

await boss.goto(`${BASE}/#/admin/l/${locId}`);
await boss.waitForSelector('table.log tr');
await boss.screenshot({ path: `${SHOTS}/admin-log.png`, fullPage: true });

console.log('ERRORS', JSON.stringify(errors));
await browser.close();
