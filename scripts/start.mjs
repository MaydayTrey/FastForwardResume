// One command to run the app: installs on first use, builds the interface,
// then starts the local server, which opens the browser.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function npm(args) {
  const result = spawnSync(`npm ${args}`, { cwd: root, stdio: 'inherit', shell: true });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (!existsSync(new URL('../node_modules', import.meta.url))) {
  console.log('First run: installing dependencies...');
  npm('install');
}
npm('run build -w @ffr/web --silent');

await import('../apps/server/src/main.ts');
