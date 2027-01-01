// What goes out over the network: an email to an SMTP server, a notification to a push service.
// Both are real connections, to small servers of this test.
import { createServer as createHttp } from 'node:http';
import { type AddressInfo, createServer } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMailer, mayWorkLater } from '../../server/mail';
import { fetchTransport } from '../../server/push';

const closing: Array<() => void> = [];
afterEach(() => closing.splice(0).forEach((f) => f()));

/** An SMTP server that takes one mail at a time and keeps what it was told; `answer`: to the mail (null: none). */
async function smtp(answer: string | null = '250 OK') {
  const lines: string[] = [];
  const server = createServer((s) => {
    let data = false;
    let rest = '';
    s.write('220 test\r\n');
    s.on('data', (d) => {
      const all = (rest + d).split('\r\n');
      rest = all.pop()!;
      for (const line of all) {
        lines.push(line);
        if (data) {
          if (line === '.') (data = false), answer && s.write(`${answer}\r\n`);
        } else if (line === 'DATA') (data = true), s.write('354 go on\r\n');
        else if (line.startsWith('EHLO')) s.write('250-test\r\n250 AUTH PLAIN\r\n');
        else if (line.startsWith('AUTH')) s.write('235 yes\r\n');
        else if (line === 'QUIT') s.end('221 bye\r\n');
        else s.write('250 OK\r\n');
      }
    });
    s.on('error', () => undefined);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closing.push(() => server.close());
  return { lines, port: String((server.address() as AddressInfo).port) };
}

describe('sending an email', () => {
  it('goes to the server with its sender, reply address and text', async () => {
    const { lines, port } = await smtp();
    const send = createMailer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: port, SMTP_USER: 'play@x.hu', SMTP_PASSWORD: 'titok', MAIL_FROM: 'Play <noreply@x.hu>' });
    await send({ to: 'anna@x.hu', subject: 'Kupa', text: 'Szia Anna', replyTo: 'bar@x.hu' });
    expect(lines).toContain(`AUTH PLAIN ${Buffer.from('\0play@x.hu\0titok').toString('base64')}`);
    expect(lines.find((l) => l.startsWith('MAIL FROM'))).toContain('<noreply@x.hu>');
    expect(lines).toContain('RCPT TO:<anna@x.hu>');
    for (const l of ['From: Play <noreply@x.hu>', 'To: anna@x.hu', 'Reply-To: bar@x.hu', 'Subject: Kupa', 'Szia Anna']) expect(lines).toContain(l);
  });

  it('cannot be given another recipient through a name or a subject', async () => {
    const { lines, port } = await smtp();
    await createMailer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: port })({ to: 'anna@x.hu', subject: 'Kupa\r\nBcc: mas@x.hu', text: 'x' });
    expect(lines.filter((l) => l.startsWith('RCPT'))).toEqual(['RCPT TO:<anna@x.hu>']);
    expect(lines.some((l) => l.startsWith('Bcc'))).toBe(false);
    expect(lines.find((l) => l.startsWith('MAIL FROM'))).toContain('<play@macsok.org>'); // nothing set
  });

  it('a refused one is an error: the caller writes it down', async () => {
    const { port } = await smtp('554 no');
    await expect(createMailer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: port })({ to: 'anna@x.hu', subject: 'x', text: 'x' })).rejects.toThrow('554');
  });

  it('a server that takes the call and says nothing: given up in time', async () => {
    const silent = createServer((s) => void s.on('error', () => undefined));
    await new Promise<void>((r) => silent.listen(0, '127.0.0.1', r));
    closing.push(() => silent.close());
    const port = String((silent.address() as AddressInfo).port);
    const send = createMailer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: port }, { connect: 100, answer: 100 });
    await expect(send({ to: 'anna@x.hu', subject: 'x', text: 'x' })).rejects.toThrow(/timeout|greeting/i);
  });

  it('a server that goes silent on the way: given up in time', async () => {
    const { port } = await smtp(null);
    const send = createMailer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: port }, { connect: 1000, answer: 100 });
    await expect(send({ to: 'anna@x.hu', subject: 'x', text: 'x' })).rejects.toThrow(/timeout/i);
  });

  it('which failure may pass: the server is away, silent or busy; not one it refuses for good', async () => {
    const silent = createServer((s) => void s.on('error', () => undefined));
    await new Promise<void>((r) => silent.listen(0, '127.0.0.1', r));
    closing.push(() => silent.close());
    const passes = async (port: string, to = 'anna@x.hu') => {
      const send = createMailer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: port }, { connect: 100, answer: 100 });
      return mayWorkLater(await send({ to, subject: 'x', text: 'x' }).then(() => 'sent', (e: unknown) => e));
    };
    expect(await passes(String((silent.address() as AddressInfo).port))).toBe(true);
    expect(await passes('1')).toBe(true); // nobody listens there
    expect(await passes((await smtp(null)).port)).toBe(true);
    expect(await passes((await smtp('451 try later')).port)).toBe(true);
    expect(await passes((await smtp('554 no')).port)).toBe(false);
    expect(await passes((await smtp()).port, '')).toBe(false); // no address
    expect(mayWorkLater(Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 }))).toBe(false);
    expect(mayWorkLater(null)).toBe(false);
  });

  it('without a server it is printed', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await createMailer({})({ to: 'anna@x.hu', subject: 'Kupa', text: 'Szia' });
    expect(log.mock.calls.flat().join()).toContain('mail to anna@x.hu: Kupa');
    log.mockRestore();
  });
});

it('a notification is posted as it is, and a redirect is not followed', async () => {
  const got: Array<{ method?: string; url?: string; ttl: unknown; body: string }> = [];
  const server = createHttp((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      got.push({ method: req.method, url: req.url, ttl: req.headers.ttl, body });
      res.writeHead(req.url === '/moved' ? 302 : 201, { location: '/elsewhere' }).end('x');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closing.push(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const ask = (path: string) => fetchTransport({ url: base + path, headers: { ttl: '60' }, body: new Uint8Array([104, 105]) });
  expect(await ask('/send')).toBe(201);
  expect(await ask('/moved')).toBe(302);
  expect(got).toEqual([
    { method: 'POST', url: '/send', ttl: '60', body: 'hi' },
    { method: 'POST', url: '/moved', ttl: '60', body: 'hi' },
  ]);
});
