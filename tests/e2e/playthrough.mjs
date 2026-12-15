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
  p.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()));
  p.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.request().method()} ${r.url()}`));
  // Every screenshotted page is also checked for form fields the browser cannot autofill
  // (Chrome's "A form field element should have an id or name attribute").
  const shot = p.screenshot.bind(p);
  p.screenshot = async (o) => {
    const bad = await p.$$eval('input, select, textarea', (els) =>
      els.filter((e) => !e.id && !e.name).map((e) => e.outerHTML.slice(0, 80)),
    );
    if (bad.length) errors.push(`unnamed fields on ${p.url()}: ${bad.join(' | ')}`);
    return shot(o);
  };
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
/** A picture as a phone would give it: a PNG drawn in the page. */
async function photo(p, color, w = 1200, h = 900) {
  const url = await p.evaluate(
    ([color, w, h]) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const x = c.getContext('2d');
      x.fillStyle = color;
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#fff';
      x.font = `${Math.round(h / 6)}px sans-serif`;
      x.fillText('MACSOK', w / 10, h / 2);
      return c.toDataURL('image/png');
    },
    [color, w, h],
  );
  return { name: 'kep.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') };
}

const boss = await ctx(false);
await register(boss, 'Boss', 'boss@x.hu');
// The bar user registers first, to be given the new location's bar.
const bar = await ctx(false);
await register(bar, 'Peti', 'pult@x.hu');
await boss.goto(`${BASE}/#/admin`);
await boss.fill('input[name=name]', 'Csocsó Klub');
await boss.fill('input[name=address]', 'Marosvásárhely');
await boss.fill('input[name=barEmail]', 'pult@x.hu');
await boss.fill('input[name=tables]', '0'); // named by hand below
await boss.locator('form.form-row label.check input').check();
await boss.click('text=Létrehozás');
await boss.waitForSelector('text=Asztalok');
for (const n of ['Asztal 1', 'Asztal 2']) {
  await boss.fill('input[placeholder^="#"]', n);
  await boss.click('text=Asztal hozzáadása');
  await boss.waitForSelector(`b:text("${n}")`);
}
await boss.screenshot({ path: `${SHOTS}/admin.png`, fullPage: true });
const locId = boss.url().split('/admin/l/')[1];
// The admin may step into the bar from the location's admin page.
await boss.click('.btn:text-is("Pult")');
await boss.waitForURL(`**/#/bar/${locId}`);
await boss.waitForSelector('text=Asztal 1');
await boss.screenshot({ path: `${SHOTS}/admin-bar.png`, fullPage: true });
await boss.goto(`${BASE}/#/admin/l/${locId}/qr`);
await boss.waitForSelector('.sticker');
await boss.screenshot({ path: `${SHOTS}/stickers.png` });
const qrLink = await boss.getAttribute('.sticker svg', 'aria-label');
console.log('qr', qrLink);

// Photos of the place and a table.
await boss.goto(`${BASE}/#/l/${locId}/photos`);
await boss.waitForSelector('text=A képek belépés nélkül is láthatók');
await boss.setInputFiles('input[type=file] >> nth=0', await photo(boss, '#1f7a4d', 3000, 2000));
await boss.waitForSelector('.photo-grid img');
await boss.setInputFiles('input[type=file] >> nth=1', await photo(boss, '#7a3b1f'));
await boss.waitForFunction(() => document.querySelectorAll('.photo-grid img').length === 2);
await boss.setInputFiles('input[type=file] >> nth=0', await photo(boss, '#1f4d7a'));
await boss.waitForFunction(() => document.querySelectorAll('.photo-grid img').length === 3);
await boss.screenshot({ path: `${SHOTS}/photos.png`, fullPage: true });

// The bar user finds this bar on the location's page, as a tab.
await boss.goto(`${BASE}/#/admin/users`);
await boss.waitForSelector('tr:has-text("pult@x.hu")');
await boss.screenshot({ path: `${SHOTS}/admin-users.png`, fullPage: true });
await bar.goto(`${BASE}/#/`);
await bar.reload(); // a fresh load picks up the new role
await bar.goto(`${BASE}/#/l/${locId}?tab=tables`);
await bar.waitForSelector('text=Pult nyitása');
await bar.goto(`${BASE}/#/bar/${locId}`);
await bar.waitForSelector('text=Pult nyitása');
// The bar shows (or reprints) the table stickers itself.
await bar.click('.btn:text-is("QR-matricák nyomtatása")');
await bar.waitForURL(`**/#/bar/${locId}/qr`);
await bar.waitForSelector('.sticker >> nth=1');
await bar.screenshot({ path: `${SHOTS}/bar-qr.png`, fullPage: true });
await bar.click('text=Vissza');
await bar.click('text=Pult nyitása');
await bar.waitForSelector('text=A pult nyitva van');

const anna = await ctx(true);
await register(anna, 'Anna', 'anna@x.hu');
// A profile picture: the bar sees it when approving.
await anna.goto(`${BASE}/#/profile`);
await anna.setInputFiles('input[type=file]', await photo(anna, '#b03a6f', 800, 1000));
await anna.waitForSelector('.card img.avatar');
await anna.waitForSelector('text=Profilkép cseréje');
await anna.screenshot({ path: `${SHOTS}/profile.png`, fullPage: true });
// The location: anna sees the photos, a visitor only that there are some.
await anna.goto(`${BASE}/#/l/${locId}`);
await anna.waitForSelector('.gallery-item img');
await anna.click('.gallery-item >> nth=0');
await anna.waitForSelector('.lightbox img');
await anna.screenshot({ path: `${SHOTS}/lightbox.png` });
await anna.click('.lightbox-close');
await anna.screenshot({ path: `${SHOTS}/location-photos.png`, fullPage: true });
const visitor = await ctx(true);
await visitor.goto(`${BASE}/#/l/${locId}`);
await visitor.waitForSelector('text=Képek is vannak');
if (await visitor.locator('.gallery-item').count()) throw new Error('a visitor sees the photos');
await anna.goto(qrLink);
await anna.waitForSelector('text=Rendben van az asztal?');
await anna.screenshot({ path: `${SHOTS}/table-free.png`, fullPage: true });
await anna.click('text=Igen, rendben van');
await anna.click('text=Foglalás: 30 perc');
await anna.waitForSelector('.ticket-pending');
await anna.screenshot({ path: `${SHOTS}/ticket-pending.png`, fullPage: true });
const confirmUrl = await anna.getAttribute('.ticket-qr svg', 'aria-label');

// The bar sees the request, then "scans" it: the bar device opens the QR code's link.
await bar.waitForSelector('text=Jóváhagyásra vár', { timeout: 10000 });
await bar.screenshot({ path: `${SHOTS}/bar-pending.png`, fullPage: true });
await bar.goto(confirmUrl);
await bar.waitForSelector('text=Jóváhagyom – labda kiadva');
await bar.waitForSelector('.modal img.avatar');
await bar.screenshot({ path: `${SHOTS}/bar-confirm.png` });
await bar.click('text=Jóváhagyom – labda kiadva');
await bar.waitForSelector('.list li >> text=Anna');
await bar.screenshot({ path: `${SHOTS}/bar.png`, fullPage: true });

// The same link on a player's phone only says that the bar scans it.
const nosy = await ctx(true);
await nosy.goto(confirmUrl);
await nosy.waitForSelector('text=Ezt a kódot a pultos olvassa be');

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

// Béla asks; the bar approves from its list with the four digits on his screen.
await bela.click('text=Igen, rendben van');
await bela.click('text=Foglalás: 1 óra');
await bela.waitForSelector('.ticket-code');
const code = (await bela.textContent('.ticket-code')).match(/\d{4}/)[0];
await bar.waitForSelector('text=Jóváhagyás kóddal', { timeout: 10000 });
await bar.click('text=Jóváhagyás kóddal');
await bar.fill('.code-input', code);
await bar.screenshot({ path: `${SHOTS}/bar-code.png` });
await bar.click('.modal >> text=Jóváhagyom – labda kiadva');
await bela.waitForSelector('text=Labda nálad', { timeout: 10000 });

await anna.goto(`${BASE}/#/l/${locId}`);
await anna.click('text=Jelzem');
await anna.waitForSelector('text=(te)');
await anna.screenshot({ path: `${SHOTS}/location.png`, fullPage: true });

await boss.goto(`${BASE}/#/admin/l/${locId}`);
await boss.waitForSelector('table.log tr');
await boss.screenshot({ path: `${SHOTS}/admin-log.png`, fullPage: true });

// An event: the bar user creates a draft, publishes it; Béla opens its QR link and signs up.
await bar.goto(`${BASE}/#/bar/${locId}`);
await bar.click('text=Új esemény');
await bar.fill('label:has-text("Név") input', 'Téli Kupa');
await bar.fill('label:has-text("Leírás") textarea', 'Egyéni verseny, svájci rendszer.');
await bar.fill('label:has-text("Díjazás") textarea', '1. hely: 100 lej');
await bar.locator('label.check:has-text("Asztal 2") input').check();
await bar.fill('label:has-text("Létszámkorlát") input', '8');
await bar.screenshot({ path: `${SHOTS}/event-form.png`, fullPage: true });
await bar.click('text=Létrehozás (piszkozat)');
await bar.waitForSelector('text=Piszkozat: csak a szervezők');
await bar.click('button:text("Közzététel")');
await bar.waitForSelector('.qr');
await bar.screenshot({ path: `${SHOTS}/event-bar.png`, fullPage: true });
const evLink = await bar.getAttribute('.card .qr', 'aria-label');
console.log('event', evLink);
await bar.click('text=Plakát nyomtatása');
await bar.waitForSelector('.poster');
await bar.screenshot({ path: `${SHOTS}/event-poster.png`, fullPage: true });

await bela.goto(evLink);
await bela.waitForSelector('text=Jelentkezem');
await bela.click('text=Jelentkezem');
await bela.waitForSelector('text=Jelentkeztél – várunk!');
await bela.screenshot({ path: `${SHOTS}/event-player.png`, fullPage: true });
await bela.goto(`${BASE}/#/`);
await bela.waitForSelector('text=Téli Kupa');
await bela.screenshot({ path: `${SHOTS}/home-events.png`, fullPage: true });

// Inviting: the bar finds Anna by name and invites her, and makes an invitation link; Anna accepts.
await bar.goto(evLink.replace('/?e=', '/#/e/'));
await bar.fill('label:has-text("Regisztrált játékos keresése") input', 'Ann');
await bar.click('.list li:has-text("Anna") >> text=Meghívom');
await bar.waitForSelector('text=1 meghívó elküldve');
await bar.click('text=Meghívólink készítése');
await bar.waitForSelector('text=Új link (a régi megszűnik)');
await bar.screenshot({ path: `${SHOTS}/event-invite.png`, fullPage: true });
await anna.goto(evLink);
await anna.waitForSelector('text=Meghívtak erre az eseményre');
await anna.screenshot({ path: `${SHOTS}/event-invited.png`, fullPage: true });
await anna.click('text=Elfogadom, jövök');
await anna.waitForSelector('text=Jelentkeztél – várunk!');

// The day: the bar ticks who is here and starts a tournament.
await bar.goto(evLink.replace('/?e=', '/#/e/'));
for (const n of ['Béla', 'Anna']) {
  await bar.click(`.list li:has-text("${n}") label.check input`);
  await bar.waitForSelector(`.list li:has-text("${n}") label.check input:checked`);
}
await bar.waitForSelector('text=Itt van: 2/2');
await bar.click('text=Verseny indítása');
await bar.waitForSelector('.mode-grid');
await bar.screenshot({ path: `${SHOTS}/wizard.png`, fullPage: true });
await bar.click('.mode:has-text("Svájci")');
await bar.click('button.btn-big:has-text("Verseny indítása")');
await bar.waitForSelector('.match.clickable');
const tLink = bar.url();
// A player enters his own result, the opponent confirms it.
await bela.goto(tLink);
await bela.click('text=Eredmény beírása');
await bela.click('.score-btns >> nth=0 >> button:text-is("3")');
await bela.click('.editor >> text=Mentés');
await bela.waitForSelector('text=Az ellenfél megerősítésére vár');
await bela.screenshot({ path: `${SHOTS}/tournament-reported.png`, fullPage: true });
await anna.goto(tLink);
await anna.waitForSelector('text=Stimmel?');
await anna.screenshot({ path: `${SHOTS}/tournament-confirm.png`, fullPage: true });
await anna.click('text=Igen, megerősítem');
await anna.waitForSelector('text=mindkét fél megerősítette');
await bar.waitForSelector('text=mindkét fél megerősítette', { timeout: 10000 });
await bar.screenshot({ path: `${SHOTS}/tournament.png`, fullPage: true });
// The bar closes it; the event page shows the podium.
bar.once('dialog', (d) => d.accept());
await bar.click('button:has-text("Verseny lezárása")');
await bar.waitForSelector('button:has-text("Újranyitás")');
await bar.goto(evLink.replace('/?e=', '/#/e/'));
await bar.waitForSelector('.podium');
await bar.screenshot({ path: `${SHOTS}/event-podium.png`, fullPage: true });
await anna.goto(`${BASE}/#/?ev=past`);
await anna.waitForSelector('button[aria-pressed="true"]:has-text("Elmúlt")');

// A local admin: the admin gives Anna this location; she runs it from her Manage button.
await boss.goto(`${BASE}/#/admin/l/${locId}`);
await boss.fill('input[name=managerEmail]', 'anna@x.hu');
await boss.click('form:has(input[name=managerEmail]) >> text=Hozzáadás');
await boss.waitForSelector('li:has-text("anna@x.hu")');
await boss.screenshot({ path: `${SHOTS}/admin-managers.png`, fullPage: true });
await anna.goto(`${BASE}/#/`);
await anna.reload();
await anna.click('header >> text=Kezelés');
await anna.waitForURL(`**/#/admin/l/${locId}`);
await anna.waitForSelector('text=Asztalok');
if (await anna.locator('text=Helyszín törlése').count()) errors.push('local admin sees the delete card');
if (await anna.locator('text=Helyszín-adminok').count()) errors.push('local admin sees the managers card');
await anna.fill('input[name=barEmail]', 'bela@x.hu');
await anna.click('form:has(input[name=barEmail]) >> text=Hozzáadás');
await anna.waitForSelector('li:has-text("bela@x.hu")');
await anna.screenshot({ path: `${SHOTS}/manager.png`, fullPage: true });
await anna.click('li:has-text("bela@x.hu") >> text=Eltávolítás');
await anna.waitForSelector('li:has-text("bela@x.hu")', { state: 'detached' });
console.log('ERRORS', JSON.stringify(errors));
await browser.close();
