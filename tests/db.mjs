// npm run test:db – the storage and API tests on a real database: starts a throwaway MariaDB in
// Docker (in memory, on a free port of this machine only), runs vitest, and removes it.
// 10.6 is what the live site has. Other arguments go to vitest: npm run test:db -- tests/storage. Another server: DB_IMAGE=mysql:8.4
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const image = process.env.DB_IMAGE ?? 'mariadb:10.6';
const name = `play-test-db-${randomBytes(4).toString('hex')}`;
const password = randomBytes(12).toString('hex');
const docker = (...args) => spawnSync('docker', args, { encoding: 'utf8' });
const stop = () => docker('rm', '-f', '-v', name);

const run = docker(
  'run', '-d', '--name', name, '-p', '127.0.0.1::3306', '--tmpfs', '/var/lib/mysql',
  '-e', `MARIADB_ROOT_PASSWORD=${password}`, '-e', `MYSQL_ROOT_PASSWORD=${password}`, image, '--max-connections=2000',
);
if (run.status !== 0) {
  console.error(run.stderr || 'test:db: docker could not be started');
  process.exit(1);
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => (stop(), process.exit(1)));

let code = 1;
try {
  const port = docker('port', name, '3306/tcp').stdout.trim().split(':').pop();
  const { default: mysql } = await import('mysql2/promise');
  const until = Date.now() + 90_000;
  for (;;) {
    try {
      await (await mysql.createConnection({ host: '127.0.0.1', port: Number(port), user: 'root', password, connectTimeout: 3000, allowPublicKeyRetrieval: true })).end();
      break;
    } catch (e) {
      if (Date.now() > until) throw e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  console.log(`test:db: ${image} on port ${port}`);
  const args = process.argv.slice(2);
  const env = { ...process.env, TEST_DB_HOST: '127.0.0.1', TEST_DB_PORT: port, TEST_DB_USER: 'root', TEST_DB_PASSWORD: password };
  code = spawnSync('npx', ['vitest', 'run', ...(args.length ? args : ['tests/storage', 'tests/api', 'tests/push'])], { stdio: 'inherit', env }).status ?? 1;
} catch (e) {
  console.error('test:db:', e);
} finally {
  stop();
}
process.exit(code);
