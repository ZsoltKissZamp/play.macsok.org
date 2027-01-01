// Events that start now, with no end set: new players sign up and say they are there, a
// single-player round robin starts, results are entered on the phones and show on everyone's open
// pages, and closing the event is its end.
//   - a coin toss before the match by button, and one entry is enough (the organizer's switch);
//   - the coin tossed by the server as the match gets its table; two entries: the other side
//     confirms, or enters another score and the organizer decides.
import type { Page } from '@playwright/test';
import { agree, call, expect, mailedLink, newPerson, SLUG, test, type Who } from './fixtures';

type As = (who: Who) => Promise<Page>;

/** A time as a datetime-local field takes it, in the browser's own time zone. */
const fieldTime = (page: Page, ms: number) =>
  page.evaluate((x) => {
    const d = new Date(x);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }, ms);

/**
 * The admin makes the event at the public location on its form: it starts now, with no end and no
 * time for signing up (so open until it is closed), and publishes it. Its id.
 */
async function eventFromNow(admin: Page, name: string): Promise<string> {
  const main = admin.locator('main');
  await admin.goto(`/#/bar/${SLUG}?tab=events`);
  await admin.locator('.chips').getByRole('button', { name: 'Új esemény' }).click();
  await admin.locator('input[name=name]').fill(name);
  const next = admin.getByRole('button', { name: /Tovább/ });
  await next.click();
  await admin.locator('input[name=startsAt]').fill(await fieldTime(admin, Date.now()));
  await expect(admin.locator('input[name=endsAt]')).toHaveValue('');
  await expect(main).toContainText('Üresen hagyva az esemény a lezárásáig tart');
  await expect(main).toContainText('Üresen hagyva: a lezárásig.');
  await next.click();
  await admin.getByRole('button', { name: /Létrehozás/ }).click();
  await expect(admin.locator('main h1')).toContainText(name);
  const id = admin.url().match(/#\/e\/([^/?]+)/)![1];
  await admin.getByRole('button', { name: 'Közzététel' }).click();
  await expect(admin.getByRole('button', { name: 'Közzététel' })).toHaveCount(0);
  await expect(main).toContainText('lezárásig');
  return id;
}

/** New players, each with their address confirmed, sign up on the event's page and say they are there. */
async function signUp(as: As, id: string, names: string[]): Promise<Page[]> {
  const players: Page[] = [];
  for (const name of names) {
    const player = await as('guest');
    players.push(player);
    const email = await newPerson(player, name);
    await player.goto(await mailedLink(email, 'verify'));
    await expect(player.locator('main')).toContainText('Az e-mail-címed megerősítve.');
    await player.goto(`/#/e/${id}`);
    await player.getByRole('button', { name: 'Jelentkezem' }).click();
    await expect(player.locator('main')).toContainText('Jelentkeztél – várunk!');
    // It has started: the tournament's wizard picks those who are there.
    await player.getByRole('button', { name: 'Itt vagyok' }).click();
    await expect(player.locator('main .alert-ok')).toBeVisible();
  }
  return players;
}

/** The admin starts a single-player round robin of those who are there; everyone opens it. Its page's address. */
/** The wizard's coin toss: how (its select's values), and what it decides. */
type Toss = { mode: 'button' | 'auto'; decides: 'choice' | 'side' | 'kickoff' };

async function roundRobin(admin: Page, players: Page[], id: string, names: string[], toss: Toss): Promise<string> {
  await admin.goto(`/#/e/${id}/tournament/new`);
  await expect(admin.locator('.people .chip.on')).toHaveCount(names.length);
  for (const name of names) await expect(admin.locator('.people .chip.on', { hasText: name })).toBeVisible();
  const next = admin.getByRole('button', { name: /Tovább/ });
  await next.click();
  await admin.getByRole('button', { name: 'Módosítom' }).click();
  await admin.locator('.mode', { hasText: 'Körmérkőzés' }).first().click();
  await next.click();
  await admin.locator('summary', { hasText: 'Pénzfeldobás' }).click();
  await admin.locator('select[name=tossMode]').selectOption(toss.mode);
  await admin.locator('select[name=tossDecides]').selectOption(toss.decides);
  await admin.getByRole('button', { name: /Verseny indítása/ }).click();
  // Everyone with everyone once: three matches of three.
  await expect(admin.locator('.match')).toHaveCount(3);
  await expect(admin.locator('main')).toContainText('3 meccs hátra');
  const page = admin.url().replace(/^.*#/, '/#');
  expect(page).toMatch(/\/e\/[^/]+\/t\/[^/?]+/);
  for (const p of players) {
    await p.goto(page);
    await expect(p.locator('main')).toContainText('3 meccs hátra');
  }
  return page;
}

const startButton = (p: Page) => p.getByRole('button', { name: 'Meccs indítása', exact: true });

/** The two players of the match being played now (they have the button to start it). */
async function playingNow(players: Page[]): Promise<[Page, Page]> {
  let two: Page[] = [];
  await expect(async () => {
    const has = await Promise.all(players.map(async (p) => (await startButton(p).count()) > 0));
    two = players.filter((_, i) => has[i]);
    expect(two).toHaveLength(2);
  }).toPass();
  return two as [Page, Page];
}

/** Enters the result from the player's own match card: the first side 7, the second `score`. */
async function enter(p: Page, score: number, button: 'Eredmény beírása' | 'Mást írok be') {
  await p.locator('.card-accent', { hasText: 'A meccsed' }).getByRole('button', { name: button }).click();
  await p.locator('.editor .score-btns').nth(1).getByRole('button', { name: String(score), exact: true }).click();
  await p.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
  await expect(p.locator('.editor')).toHaveCount(0);
}

/** "N meccs hátra" on every page, as each one shows it by itself (no reloading). */
async function left(pages: Page[], n: number) {
  for (const p of pages) await expect(p.locator('main')).toContainText(`${n} meccs hátra`);
}

/** Closed: its end is now, and the page no longer says "until closed". */
async function close(admin: Page, id: string) {
  await admin.goto(`/#/e/${id}?tab=manage`);
  await admin.getByRole('button', { name: 'Esemény lezárása' }).click();
  await agree(admin, 'Lezárod az eseményt?', 'Esemény lezárása');
  await expect(admin.locator('main h1')).toContainText('Lezárva');
  await expect(admin.locator('main')).not.toContainText('lezárásig');
}

/** A failed run leaves no running event behind for the tests after it. */
async function tidy(admin: Page, id: string) {
  const { event } = await call<{ event: { status: string } }>(admin, 'GET', `/events/${id}`);
  if (event.status === 'published' || event.status === 'draft') await call(admin, 'PATCH', `/events/${id}`, { status: event.status === 'draft' ? 'cancelled' : 'finished' });
}

test('an event from now until it is closed: three sign up, a single-player tournament, one entry is enough, closed', async ({ as }) => {
  const admin = await as('admin');
  const id = await eventFromNow(admin, 'Most induló kupa');
  try {
    const names = ['Első Elek', 'Második Mari', 'Harmadik Hugó'];
    const players = await signUp(as, id, names);

    // One entry of a result is enough: the other side need not confirm it.
    await admin.goto(`/#/e/${id}?tab=manage`);
    await admin.getByRole('tab', { name: 'Szervezés' }).click();
    const one = admin.getByRole('button', { name: 'Egy beírás elég' });
    await one.click();
    await agree(admin, 'Egy beírás elég: a megerősítésre váró eredmények is azonnal számítanak.', 'Egy beírás elég');
    await expect(one).toHaveAttribute('aria-pressed', 'true');

    await roundRobin(admin, players, id, names, { mode: 'button', decides: 'choice' });
    const [scorer, other] = await playingNow(players);
    // Before the match: one of the two tosses the coin. The other's open page shows the same winner
    // (no button any more), and the admin's match list who chooses.
    await scorer.getByRole('button', { name: 'Pénzfeldobás' }).click();
    const won = scorer.locator('.toss', { hasText: 'nyerte a sorsolást' });
    await expect(won).toBeVisible();
    const winner = (await won.innerText()).match(/(\S.*) nyerte a sorsolást/)![1];
    expect(names).toContain(winner);
    await expect(other.locator('.toss')).toContainText(`${winner} nyerte a sorsolást: ő választ oldalt vagy kezdést.`);
    await expect(other.getByRole('button', { name: 'Pénzfeldobás' })).toHaveCount(0);
    await expect(admin.locator('.match-note', { hasText: `${winner} választ` })).toBeVisible();

    // One of them starts it: the clock runs on both phones and at the organizer, and only now is there a result to enter.
    await expect(scorer.getByRole('button', { name: 'Eredmény beírása', exact: true })).toHaveCount(0);
    await startButton(scorer).click();
    for (const p of [scorer, other]) await expect(p.locator('.match-clock')).toContainText(/Megy: 0:\d\d/);
    await expect(admin.locator('.match-note', { hasText: /Megy: 0:\d\d/ }).getByRole('button', { name: 'Óra újraindítása' })).toBeVisible();

    // One of the two playing enters the result; the admin's and the others' open pages show it.
    await enter(scorer, 3, 'Eredmény beírása');
    await left([admin, ...players], 2);
    await expect(admin.locator('.match .score', { hasText: '7:3' })).toHaveCount(1);
    await admin.getByText('Lejátszott').click();
    await expect(admin.locator('.match-note', { hasText: /Játékidő: 0:\d\d/ })).toBeVisible();

    await close(admin, id);
  } finally {
    await tidy(admin, id);
  }
});

test('an event from now: a result confirmed by the other side, and one disputed that the organizer decides', async ({ as }) => {
  const admin = await as('admin');
  const id = await eventFromNow(admin, 'Megerősítős kupa');
  try {
    const names = ['Negyedik Nóra', 'Ötödik Ödön', 'Hatodik Hanna'];
    const players = await signUp(as, id, names);
    // As it is set by default: the other side confirms. The server tosses: its winner kicks off.
    await roundRobin(admin, players, id, names, { mode: 'auto', decides: 'kickoff' });
    const card = (p: Page) => p.locator('.card-accent', { hasText: 'A meccsed' });

    // The first match: tossed as it got its table, the same on both phones, no button to toss.
    const [a, b] = await playingNow(players);
    const won = a.locator('.toss', { hasText: 'nyerte a sorsolást' });
    await expect(won).toBeVisible();
    const winner = (await won.innerText()).match(/(\S.*) nyerte a sorsolást/)![1];
    expect(names).toContain(winner);
    for (const p of [a, b]) {
      await expect(p.locator('.toss')).toContainText(`${winner} nyerte a sorsolást: ő kezd.`);
      await expect(p.getByRole('button', { name: 'Pénzfeldobás' })).toHaveCount(0);
    }
    await expect(admin.locator('.match-note', { hasText: `${winner} kezd` })).toBeVisible();

    // One enters it, it waits for the other, and counts once they confirm.
    await startButton(a).click();
    await enter(a, 3, 'Eredmény beírása');
    await expect(card(a)).toContainText('Beírtad: 7:3. Az ellenfél megerősítésére vár.');
    await expect(admin.locator('main')).toContainText('a másik fél megerősítésére vár');
    await left([admin, ...players], 3);
    // The other's open page asks them, without reloading.
    await expect(card(b)).toContainText('7:3. Stimmel?');
    await card(b).getByRole('button', { name: 'Igen, megerősítem' }).click();
    await expect(b.locator('main')).toContainText('Megerősítve – köszönjük!');
    await left([admin, ...players], 2);
    await expect(admin.locator('main')).toContainText('mindkét fél megerősítette');
    await expect(admin.locator('.match .score', { hasText: '7:3' })).toHaveCount(1);

    // The second match: the two enter different scores. Both are told so; the admin decides.
    const [c, d] = await playingNow(players);
    await startButton(c).click();
    await enter(c, 3, 'Eredmény beírása');
    await expect(card(d)).toContainText('7:3. Stimmel?');
    await enter(d, 4, 'Mást írok be');
    for (const p of [c, d]) await expect(card(p)).toContainText('vitatott');
    const disputes = admin.locator('.card', { hasText: 'Vitatott eredmények' });
    await expect(disputes).toBeVisible();
    await left([admin, ...players], 2);
    await disputes.getByRole('button', { name: /7:4 – ez a helyes/ }).click();
    await expect(disputes).toHaveCount(0);
    await left([admin, ...players], 1);
    await expect(admin.locator('.match .score', { hasText: '7:4' })).toHaveCount(1);
    for (const p of players) await expect(p.locator('main')).not.toContainText('vitatott');

    await close(admin, id);
  } finally {
    await tidy(admin, id);
  }
});

test('after the sign-up deadline: closed, until the organizer lets late players in', async ({ as }) => {
  const admin = await as('admin');
  const main = admin.locator('main');
  await admin.goto(`/#/bar/${SLUG}?tab=events`);
  await admin.locator('.chips').getByRole('button', { name: 'Új esemény' }).click();
  await admin.locator('input[name=name]').fill('Késői kupa');
  const next = admin.getByRole('button', { name: /Tovább/ });
  await next.click();
  // With no time given, signing up is open until it is closed: there is no "after".
  await expect(admin.locator('input[name=lateSignup]')).toHaveCount(0);
  await admin.locator('input[name=startsAt]').fill(await fieldTime(admin, Date.now() + 60 * 60_000));
  await admin.locator('input[name=registrationEndsAt]').fill(await fieldTime(admin, Date.now() - 60 * 60_000));
  await expect(admin.locator('input[name=lateSignup]')).not.toBeChecked();
  await next.click();
  await admin.getByRole('button', { name: /Létrehozás/ }).click();
  await expect(main.locator('h1')).toContainText('Késői kupa');
  const id = admin.url().match(/#\/e\/([^/?]+)/)![1];
  await admin.getByRole('button', { name: 'Közzététel' }).click();
  await expect(admin.getByRole('button', { name: 'Közzététel' })).toHaveCount(0);

  const player = await as('jatekos');
  await player.goto(`/#/e/${id}`);
  await expect(player.locator('main')).toContainText('A jelentkezés lezárult.');

  await admin.goto(`/#/e/${id}?tab=edit`);
  await next.click();
  await admin.locator('input[name=lateSignup]').check();
  await admin.locator('.ev-form').getByRole('button', { name: 'Mentés' }).click();
  await expect(admin.locator('.ev-form')).toBeHidden();

  await player.reload();
  await expect(player.locator('main')).toContainText('A határidő után is lehet jelentkezni');
  await player.getByRole('button', { name: 'Jelentkezem' }).click();
  await expect(player.locator('main')).toContainText('Jelentkeztél – várunk!');
});
