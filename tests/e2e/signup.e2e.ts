// Signing up for an event: full, waiting, pairs, invitations, interest in a draft.
import type { Page } from '@playwright/test';
import { agree, call, expect, inHours, LOCATION, pick, test } from './fixtures';

/** An event; published unless it is to stay a draft. */
async function makeEvent(admin: Page, name: string, startsAt: number, extra = {}, publish = true): Promise<string> {
  const { event } = await call<{ event: { id: string } }>(admin, 'POST', '/events', {
    locationId: LOCATION, type: 'tournament', name, startsAt, endsAt: startsAt + 3_600_000, tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'open', ...extra,
  });
  if (publish) await call(admin, 'PATCH', `/events/${event.id}`, { status: 'published' });
  return event.id;
}
/** The event pages ask again only every 15 seconds: look now. */
const main = async (page: Page) => {
  await page.reload();
  return page.locator('main');
};

test('signing up is on top, stays in reach when scrolled away; the event passed on', async ({ as }) => {
  const admin = await as('admin');
  const id = await makeEvent(admin, 'Hosszú leírás kupa', inHours(64), { description: 'Sok tudnivaló.\n'.repeat(80) });
  const guest = await as('guest');
  await guest.goto(`/#/e/${id}`);
  await expect(guest.getByRole('link', { name: 'Új vagyok, regisztrálok' })).toBeInViewport();
  // Said before signing up: the names in its tournaments are public.
  const open = 'A versenyeken a neved és az eredményeid az esemény végéig belépés nélkül is látszanak.';
  await expect(guest.locator('main')).toContainText(open);
  const player = await as('jatekos');
  await player.goto(`/#/e/${id}`);
  const join = player.getByRole('button', { name: 'Jelentkezem' });
  await expect(join).toBeInViewport();
  await expect(join).toHaveCount(1);
  await expect(player.locator('main')).toContainText(open);
  await player.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(player.locator('.in-reach')).toBeVisible();
  await player.locator('.in-reach').getByRole('button', { name: 'Jelentkezem' }).click();
  await expect(player.locator('main')).toContainText('Jelentkeztél – várunk!');
  await expect(player.locator('.in-reach')).toHaveCount(0);

  await player.getByRole('button', { name: 'Megosztás' }).click();
  const share = player.getByRole('dialog', { name: 'Megosztás' });
  await expect(share.locator('input[name=link]')).toHaveValue(new RegExp(`/\\?e=${id}$`));
  await share.getByRole('link', { name: 'Plakát nyomtatása' }).click();
  await expect(player.locator('.poster-name')).toHaveText('Hosszú leírás kupa');

  // The organizer starts at who comes.
  await admin.goto(`/#/e/${id}`);
  await expect(admin.getByRole('tab').first()).toHaveText('Résztvevők');
  await expect(admin.getByRole('tab', { name: 'Résztvevők' })).toHaveAttribute('aria-selected', 'true');
  await expect(admin.getByRole('tab')).toHaveCount(4);
});

test('a full event: the waiting list, and up from it when somebody leaves', async ({ as }) => {
  const admin = await as('admin');
  const id = await makeEvent(admin, 'Teltház kupa', inHours(60), { capacity: 2 });
  await call(admin, 'POST', `/events/${id}/participants`, { userId: 'dev-bar' });
  const first = await as('jatekos');
  const second = await as('user');
  await first.goto(`/#/e/${id}`);
  await first.getByRole('button', { name: 'Jelentkezem' }).click();
  await expect(first.locator('main')).toContainText('Jelentkeztél – várunk!');
  await second.goto(`/#/e/${id}`);
  await expect(second.locator('main')).toContainText('Betelt');
  await second.getByRole('button', { name: 'Feliratkozom a várólistára' }).click();
  await expect(second.locator('main')).toContainText('Várólistán vagy: 1. hely');
  await first.getByRole('button', { name: 'Visszalépek' }).click();
  await agree(first, 'Biztosan visszalépsz?', 'Visszalépek');
  await expect(first.getByRole('button', { name: 'Feliratkozom a várólistára' })).toBeVisible();
  await expect(await main(second)).toContainText('Jelentkeztél – várunk!');

  // The organizer sees who is not coming, and takes somebody off for good.
  await admin.goto(`/#/e/${id}?tab=people`);
  await expect(admin.locator('main')).toContainText('Nem jönnek (1)');
  await pick(admin, 'Felhasználó', 'Törlés');
  await agree(admin, 'Felhasználó törlése a listáról?', 'Törlés');
  await expect(admin.locator('main')).toContainText('Levették a listáról');
  await expect(await main(second)).toContainText('A jelentkezés lezárult.');

  const guest = await as('guest');
  await guest.goto(`/#/e/${id}`);
  await expect(guest.locator('main')).toContainText('A jelentkezéshez lépj be');
  await expect(guest.locator('main')).not.toContainText('Pultos');
  for (const [name, page] of [['Új vagyok, regisztrálok', 'register'], ['Van fiókom', 'login']] as const)
    await expect(guest.locator('main').getByRole('link', { name })).toHaveAttribute('href', `#/${page}?next=${encodeURIComponent(`/e/${id}`)}`);
});

test('doubles: the two name each other', async ({ as }) => {
  const admin = await as('admin');
  const id = await makeEvent(admin, 'Páros kupa', inHours(62), { teamForm: 'doubles' });
  const a = await as('jatekos');
  const b = await as('user');
  for (const p of [a, b]) {
    await p.goto(`/#/e/${id}`);
    await p.getByRole('button', { name: 'Jelentkezem' }).click();
    await expect(p.locator('select[name=partnerId]')).toBeVisible();
  }
  await a.reload();
  await a.locator('select[name=partnerId]').selectOption({ label: 'Felhasználó' });
  await expect(a.locator('main')).toContainText('Arra vár, hogy Felhasználó is téged jelöljön.');
  await b.locator('select[name=partnerId]').selectOption({ label: 'Játékos' });
  await expect(b.locator('main')).toContainText('Visszaigazolva: ő is téged jelölt.');
  await expect(await main(a)).toContainText('Visszaigazolva: ő is téged jelölt.');
  await a.locator('select[name=partnerId]').selectOption('');
  await expect(a.locator('main')).not.toContainText('Visszaigazolva');
  await expect(await main(b)).toContainText('Arra vár, hogy Játékos is téged jelöljön.');
});

test('by invitation only: found by name, by email, or with the link', async ({ as }) => {
  const admin = await as('admin');
  const id = await makeEvent(admin, 'Zártkörű kupa', inHours(64), { access: 'invite' });
  await admin.goto(`/#/e/${id}?tab=people`);
  const box = admin.locator('.card', { has: admin.getByRole('heading', { name: 'Meghívás', exact: true }) });
  const search = box.locator('input[name=q]');
  const found = box.getByRole('button', { name: 'Meghívom' });
  // By email only when it is the whole address.
  await search.fill('jatekos@example.com');
  await expect(found).toHaveCount(1);
  const asked = admin.waitForResponse((r) => r.url().endsWith('/candidates?q=jatekos%40'));
  await search.fill('jatekos@');
  await asked;
  await expect(found).toHaveCount(0);
  // Too many searches: it says so, and goes away with the next one that works.
  await admin.route('**/candidates?q=xx', (r) => r.fulfill({ status: 429, json: { error: 'err_rate_limit' } }));
  await search.fill('xx');
  await expect(box.getByRole('alert')).toContainText('Túl sok próbálkozás');
  await search.fill('Játék');
  await expect(box.getByRole('alert')).toHaveCount(0);
  await found.click();
  await expect(box).toContainText('1 meghívó elküldve.');
  await box.locator('textarea[name=emails]').fill('pult@example.com, nincs@example.com');
  await box.getByRole('button', { name: 'Meghívók küldése' }).click();
  await expect(box).toContainText('Nem regisztrált (vagy nem megerősített) cím: nincs@example.com');
  await expect(admin.locator('.ev-person', { hasText: 'meghívva' })).toHaveCount(2);

  // One comes, the other does not.
  const yes = await as('jatekos');
  await yes.goto(`/#/e/${id}`);
  await expect(yes.locator('main')).toContainText('Meghívtak erre az eseményre');
  await expect(yes.locator('main')).not.toContainText('belépés nélkül is látszanak');
  await yes.getByRole('button', { name: 'Elfogadom, jövök' }).click();
  await expect(yes.locator('main')).toContainText('Jelentkeztél – várunk!');

  // Who was not invited finds nothing without the link.
  const user = await as('user');
  await user.goto(`/#/e/${id}`);
  await expect(user.locator('main')).toContainText('Nincs ilyen esemény');
  await box.getByRole('button', { name: 'Meghívólink készítése' }).click();
  const link = await box.locator('input[name=link]').inputValue();
  await user.goto(link);
  await user.getByRole('button', { name: 'Jelentkezem' }).click();
  await expect(user.locator('main')).toContainText('Jelentkeztél – várunk!');
  // A new link: the old one is over, but who is in stays in.
  await box.getByRole('button', { name: 'Új link (a régi megszűnik)' }).click();
  await agree(admin, 'Új linket készítesz?', 'Új link (a régi megszűnik)');
  await expect(box.locator('input[name=link]')).not.toHaveValue(link);
  const guest = await as('guest');
  await guest.goto(link);
  await expect(guest.locator('main')).toContainText('Nincs ilyen esemény');
  await guest.goto(await box.locator('input[name=link]').inputValue());
  await expect(guest.locator('main h1')).toContainText('Zártkörű kupa');
});

test('an invitation declined: the organizer sees it', async ({ as }) => {
  const admin = await as('admin');
  const id = await makeEvent(admin, 'Visszautasított kupa', inHours(66), { access: 'invite' });
  await call(admin, 'POST', `/events/${id}/invite`, { userIds: ['dev-user'] });
  const user = await as('user');
  await user.goto(`/#/e/${id}`);
  await user.getByRole('button', { name: 'Nem tudok jönni' }).click();
  await agree(user, 'Biztosan visszautasítod a meghívást?', 'Nem tudok jönni');
  await expect(user.getByRole('button', { name: 'Nem tudok jönni' })).toHaveCount(0);
  await admin.goto(`/#/e/${id}?tab=people`);
  await expect(admin.locator('main')).toContainText('Elutasította a meghívót');
});

test('a draft shown ahead: interest, taken back and given again, is a sign-up when it opens', async ({ as }) => {
  const admin = await as('admin');
  const id = await makeEvent(admin, 'Előzetes kupa', inHours(68), {}, false);
  await admin.goto(`/#/e/${id}`);
  await admin.getByLabel(/Előzetesként mutatom/).click();
  await expect(admin.locator('main')).toContainText('Előzetesként látható.');
  const user = await as('user');
  await user.goto(`/#/e/${id}`);
  await user.getByRole('button', { name: /Érdekel/ }).click();
  await expect(user.locator('main')).toContainText('Jelezted, hogy érdekel');
  await expect(user.locator('main')).toContainText('1 érdeklődő');
  await user.getByRole('button', { name: 'Mégsem érdekel' }).click();
  await expect(user.locator('main')).toContainText('0 érdeklődő');
  await user.getByRole('button', { name: /Érdekel/ }).click();
  await expect(user.getByRole('button', { name: 'Mégsem érdekel' })).toBeVisible();
  await admin.reload();
  await admin.getByRole('button', { name: 'Közzététel' }).click();
  await agree(admin, '1 érdeklődő automatikusan jelentkezik', 'Közzététel');
  await expect(admin.getByRole('button', { name: 'Esemény lezárása' })).toBeVisible();
  await expect(await main(user)).toContainText('Jelentkeztél – várunk!');
});

test('the day of the event: "I’m here", and somebody who did not sign up', async ({ as }) => {
  const admin = await as('admin');
  const id = await makeEvent(admin, 'Mai kupa', Date.now() + 10 * 60_000);
  const player = await as('jatekos');
  await player.goto(`/#/e/${id}`);
  await player.getByRole('button', { name: 'Jelentkezem' }).click();
  await player.getByRole('button', { name: 'Itt vagyok' }).click();
  await expect(player.locator('main')).toContainText('Bejelentkeztél – itt vagy.');
  await admin.goto(`/#/e/${id}?tab=people`);
  await expect(admin.locator('main')).toContainText('Itt van: 1/1');
  const walkIn = admin.locator('.card', { has: admin.getByRole('heading', { name: 'Helyszíni felvétel' }) });
  await walkIn.locator('input[name=q]').fill('Felhasz');
  await walkIn.getByRole('button', { name: 'Felveszem (itt van)' }).click();
  await expect(admin.locator('main')).toContainText('Itt van: 2/2');
  // Marked by mistake.
  await admin.locator('.ev-person', { hasText: 'Játékos' }).getByRole('switch').click();
  await expect(admin.locator('main')).toContainText('Itt van: 1/2');
  // Not in the way of the other tests.
  await call(admin, 'PATCH', `/events/${id}`, { status: 'cancelled' });
});

test('an invitation opens on answering it, for the organizer and the bar too', async ({ as }) => {
  const admin = await as('admin');
  const id = await makeEvent(admin, 'Meghívós kupa', inHours(67), { access: 'invite' });
  const { event } = await call<{ event: { inviteToken: string } }>(admin, 'POST', `/events/${id}/invite-link`);
  for (const who of ['admin', 'pult'] as const) {
    const page = await as(who);
    // Without an invitation the organizer still starts at who comes.
    if (who === 'admin') {
      await page.goto(`/#/e/${id}`);
      await expect(page.getByRole('tab', { name: 'Résztvevők' })).toHaveAttribute('aria-selected', 'true');
    }
    // From that very page too.
    await page.goto(`/?e=${id}&i=${event.inviteToken}`);
    await expect(page.getByRole('tab', { name: 'Adatok' })).toHaveAttribute('aria-selected', 'true');
    const join = page.getByRole('button', { name: 'Jelentkezem' });
    await expect(join).toBeInViewport();
    await join.click();
    await expect(page.locator('main')).toContainText('Jelentkeztél – várunk!');
    await expect(page.getByRole('tab', { name: 'Adatok' })).toHaveAttribute('aria-selected', 'true');
  }

  // Invited by name: the same without the link.
  const second = await makeEvent(admin, 'Névre szóló kupa', inHours(69), { access: 'invite' });
  const me = await call<{ user: { id: string } }>(admin, 'GET', '/me');
  await call(admin, 'POST', `/events/${second}/invite`, { userIds: [me.user.id] });
  await admin.goto(`/#/e/${second}`);
  await expect(admin.getByRole('tab', { name: 'Adatok' })).toHaveAttribute('aria-selected', 'true');
  await expect(admin.getByRole('button', { name: 'Elfogadom' })).toBeInViewport();
});
