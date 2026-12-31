// What fails, on the server or in a browser, reaches the admins once a day.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Mail } from '../../server/mail';
import { settle } from '../helpers/testDb';
import { setup } from './setup';

const HOUR = 3_600_000;
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

function start(extra: Parameters<typeof setup>[0] = {}) {
  let timer = () => {};
  const s = setup({ version: 'abc1234', every: (_ms, fn) => void (timer = fn), ...extra });
  /** The server's timer, `hours` later. */
  const later = async (hours: number) => {
    s.tick(hours * HOUR);
    timer();
    await settle();
  };
  return { ...s, later, told: () => s.mails.filter((m) => m.to === 'boss@x.hu' && m.subject.includes('hiba')) };
}
const crash = { text: "TypeError: Cannot read properties of undefined (reading 'x')", stack: 'at a (https://p/assets/index-a1.js:1:23)', page: '#/t/1MFfekuqlCmZ?a=1' };

it('a page that failed is mailed once a day with the version, and nothing is when nothing failed', async () => {
  const s = start();
  await s.later(0);
  expect(s.told()).toHaveLength(0);
  const guest = s.client();
  for (let i = 0; i < 3; i++) expect((await guest('POST', '/api/problems', crash)).status).toBe(200);
  await s.later(1.1);
  expect(s.told()).toHaveLength(1);
  const { text } = s.told()[0];
  for (const part of ['3× Böngésző, /t/:x', "(reading 'x')", 'index-a1.js:1:23', 'abc1234']) expect(text).toContain(part);
  expect(text).not.toContain('1MFfekuqlCmZ');

  // Another the same day waits; the ones told already are not told again.
  await guest('POST', '/api/problems', { text: 'Error: other' });
  await s.later(2);
  expect(s.told()).toHaveLength(1);
  await s.later(23);
  expect(s.told()).toHaveLength(2);
  expect(s.told()[1].text).toContain('Error: other');
  expect(s.told()[1].text).not.toContain('reading');
  await s.later(25);
  expect(s.told()).toHaveLength(2);
});

it('an error of the server’s is told with the endpoint, not the address or what the message quotes', async () => {
  const s = start();
  await s.later(0);
  vi.spyOn(s.storage, 'locationOfQr').mockRejectedValueOnce(new Error("Duplicate entry 'ana@x.hu'"));
  expect((await s.client()('GET', '/api/t/1MFfekuqlCmZ')).status).toBe(500);
  await settle();
  // What is refused is no error.
  await s.client()('GET', '/api/t/nincs');
  await s.client()('GET', '/api/me/stats');
  await s.later(1.1);
  expect(s.told()).toHaveLength(1);
  expect(s.told()[0].subject).toBe('MACSOK Play: 1 féle hiba');
  expect(s.told()[0].text).toContain("1× Szerver, GET /api/t/:qr\n  Error: Duplicate entry '…'");
  expect(JSON.stringify(await s.storage.events({ kinds: ['problem'] }))).not.toMatch(/ana|1MFf/);
});

it('a round that fails is told about too; a mail that did not go is tried again', async () => {
  const sent: Mail[] = [];
  let down = true;
  const s = start({ mailer: async (m) => { if (down) throw new Error('no mail server'); sent.push(m); } });
  vi.spyOn(s.storage, 'purgeLog').mockRejectedValue(new Error('db'));
  await s.later(0);
  await s.later(1.1);
  down = false;
  await s.later(1.1);
  expect(sent).toHaveLength(1);
  expect(sent[0].text).toContain('Szerver, hourly round\n  Error: db');
  expect(sent[0].text).toContain('Szerver, mail failed');
});

it('neither one browser nor an error at every request fills the log', async () => {
  const s = start();
  const guest = s.client();
  const answers = [];
  for (let i = 0; i < 12; i++) answers.push((await guest('POST', '/api/problems', { text: `Error: ${'ab'[i % 2]}` })).status);
  expect(answers.filter((x) => x === 429)).toHaveLength(2);
  vi.spyOn(s.storage, 'locationOfQr').mockRejectedValue(new Error('away'));
  for (let i = 0; i < 25; i++) await guest('GET', '/api/t/x');
  await settle();
  const kept = await s.storage.events({ kinds: ['problem'] });
  expect(kept.filter((e) => e.data?.where === 'server')).toHaveLength(20);
});
