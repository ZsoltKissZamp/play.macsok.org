// Stopping the server (a release, a restart in Plesk): what has begun is finished first. The server
// runs as a process of its own here, its mails go to a slow mail server of this test.
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { type AddressInfo, createServer, type Socket } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackground } from '../../server/background';
import { stopInOrder } from '../../server/stop';

const closing: Array<() => void> = [];
afterEach(() => closing.splice(0).forEach((f) => f()));

/** An SMTP server that says yes to a mail only when let; `arrived`: the mails it has been given. */
async function slowSmtp() {
  const arrived: Array<{ accept: () => void }> = [];
  const talk = (s: Socket) => {
    let inMail = false;
    s.on('error', () => undefined);
    s.write('220 test\r\n');
    s.on('data', (d) => {
      for (const line of String(d).split('\r\n').filter(Boolean)) {
        if (inMail) {
          if (line === '.') (inMail = false), arrived.push({ accept: () => s.write('250 OK\r\n') });
        } else if (line === 'DATA') (inMail = true), s.write('354 go on\r\n');
        else if (line === 'QUIT') s.end('221 bye\r\n');
        else s.write('250 OK\r\n');
      }
    });
  };
  const server = createServer(talk);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  closing.push(() => server.close());
  return { arrived, port: (server.address() as AddressInfo).port };
}

/** What Phusion Passenger does to a Node app: no signal, its input is closed, and that becomes a message. */
const PASSENGER = `data:text/javascript,${encodeURIComponent(
  "process.stdin.on('end', () => process.listeners('message').length ? process.emit('message', 'shutdown') : process.exit(0)).resume();",
)}`;

/** The server takes a free port itself, and this tells which: one looked for here could be taken by the time it starts. */
const TELL_PORT = `data:text/javascript,${encodeURIComponent(
  "import { Server } from 'node:http'; const { listen } = Server.prototype;" +
    "Server.prototype.listen = function (...a) { return listen.apply(this.once('listening', () => console.log('port=' + this.address().port)), a); };",
)}`;

async function startServer(smtpPort: number) {
  // Nothing of this machine's own settings: only what is needed to run.
  const env = { PATH: process.env.PATH, PORT: '0', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpPort) };
  const child = spawn(process.execPath, ['--import', 'tsx', '--import', PASSENGER, '--import', TELL_PORT, 'server/main.ts'], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  closing.push(() => child.kill('SIGKILL'));
  const exited = once(child, 'exit');
  const port = await new Promise<string>((found, failed) => {
    let said = '';
    child.stdout.on('data', (text) => {
      said += String(text);
      const told = /port=(\d+)\n/.exec(said);
      if (told) found(told[1]);
    });
    child.on('exit', () => failed(new Error(`the server did not start: ${said}`)));
  });
  const post = (path: string, body: object) =>
    fetch(`http://127.0.0.1:${port}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { child, exited, post };
}

const until = async (ready: () => boolean) => {
  while (!ready()) await new Promise((r) => setTimeout(r, 10));
};

const ANNA = { name: 'Anna', email: 'anna@x.hu', password: 'jelszo123', acceptTerms: true, ageOk: true };

const WAYS: Array<[string, (c: ChildProcess) => unknown]> = [
  ['Passenger closes its input', (c) => c.stdin!.end()],
  ['a signal', (c) => c.kill('SIGTERM')],
];

describe.each(WAYS)('stopping the server: %s', (_, stop) => {
  it('the request that runs is answered, the mail nobody waits for goes, and then it exits', async () => {
    const mails = await slowSmtp();
    const { child, exited, post } = await startServer(mails.port);

    // The answer to a registration waits for its mail.
    const registering = post('auth/register', ANNA);
    await until(() => mails.arrived.length === 1);
    stop(child);
    await expect(Promise.race([exited, new Promise((r) => setTimeout(r, 300, 'still runs'))])).resolves.toBe('still runs');
    await expect(post('auth/forgot', { email: ANNA.email })).rejects.toThrow(); // takes no new one
    mails.arrived[0].accept();
    expect((await registering).status).toBe(200);
    // At once: it does not wait for the connection the browser keeps open for its next request.
    await expect(Promise.race([exited, new Promise((r) => setTimeout(r, 1500, 'still runs'))])).resolves.toEqual([0, null]);
  });

  it('a mail sent after the answer is waited for too', async () => {
    const mails = await slowSmtp();
    const { child, exited, post } = await startServer(mails.port);
    const registering = post('auth/register', ANNA);
    await until(() => mails.arrived.length === 1);
    mails.arrived[0].accept();
    await registering;

    expect((await post('auth/forgot', { email: ANNA.email })).status).toBe(200);
    stop(child);
    await until(() => mails.arrived.length === 2);
    mails.arrived[1].accept();
    expect(await exited).toEqual([0, null]);
  });
});

// In the tests' own process, with a clock of its own: the coverage does not see into another process.
describe('how long a stop takes', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** A server ready to be stopped, that has no request running; `work`: what goes on in its background. */
  function ready(work: Promise<unknown>) {
    const listeners = new Map<string | symbol, (x?: unknown) => void>();
    vi.spyOn(process, 'on').mockImplementation(((name: string, f: () => void) => listeners.set(name, f)) as never);
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const close = vi.fn((closed?: () => void) => closed?.());
    const background = createBackground();
    background.add(work);
    stopInOrder({ close } as never, background);
    return { listeners, exit, error, log, close };
  }

  it('as long as the work in the background', async () => {
    const { listeners, exit, log } = ready(new Promise((r) => setTimeout(r, 3_000)));
    listeners.get('SIGTERM')!();
    await vi.advanceTimersByTimeAsync(2_900);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(log).toHaveBeenCalledWith('play: stopped');
  });

  it('ten seconds at most, and asking twice changes nothing', async () => {
    const { listeners, exit, error, close } = ready(new Promise(() => undefined));

    listeners.get('message')!('something else');
    expect(close).not.toHaveBeenCalled();
    listeners.get('message')!('shutdown');
    listeners.get('SIGTERM')!();
    expect(close).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(9_900);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(String(error.mock.calls[0][0])).toContain('unfinished in the background: 1');
  });
});

describe('the work nobody waits for', () => {
  it('is finished when what it started meanwhile is finished too, failed or not', async () => {
    const background = createBackground();
    const done: string[] = [];
    const work = async (name: string, ms: number) => {
      await new Promise((r) => setTimeout(r, ms));
      done.push(name);
    };
    background.add(work('first', 5).then(() => background.add(work('started by the first', 20))));
    background.add(work('failing', 1).then(() => Promise.reject(new Error('no'))));
    expect(background.count()).toBe(2);
    await background.finished();
    expect(done).toEqual(['failing', 'first', 'started by the first']);
    expect(background.count()).toBe(0);
  });
});
