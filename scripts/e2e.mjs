/* End-to-end test runner (MOCK/TEST build only — never production).
   Builds the storefront with the in-browser mock backend into dist-e2e/, serves it
   locally, then runs the Playwright flows in tests/e2e/ against it.

   Requirements on the test machine (not npm dependencies of this repo):
     PLAYWRIGHT_PATH  path to an installed `playwright` module (node_modules/playwright)
     CHROME_PATH      path to a Chrome/Chromium executable (optional if Playwright's browser is installed)
   Usage:
     node scripts/e2e.mjs            # all three flows
     node scripts/e2e.mjs customer   # one flow: customer | auth | admin
*/
import { spawn, spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.ASH_TEST_PORT || '4180';
const base = `http://localhost:${port}`;
const outDir = path.join(root, 'dist-e2e');
const FLOWS = { customer: 'flow-customer.cjs', auth: 'flow-auth.cjs', admin: 'flow-admin.cjs', smoke: 'smoke.cjs', a11y: 'a11y.cjs' };
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const defaultFlows = ['customer', 'auth', 'admin', 'smoke'];
if (process.env.AXE_PATH) defaultFlows.push('a11y');
const selected = wanted.length ? wanted : defaultFlows;
for (const name of selected) if (!FLOWS[name]) { console.error('Unknown flow: ' + name); process.exit(2); }

const build = spawnSync(process.execPath, ['scripts/build.mjs', '--mock', '--out=' + outDir], { cwd: root, stdio: 'inherit' });
if (build.status !== 0) { console.error('Mock build failed.'); process.exit(build.status || 1); }

const server = spawn(process.execPath, ['scripts/serve.mjs', '--dir=' + outDir, '--port=' + port], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

async function waitForServer() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(base + '/index.html');
      if (res.ok) return true;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

let exitCode = 0;
try {
  if (!(await waitForServer())) throw new Error('Local test server did not start on ' + base + '\n' + serverLog);
  console.log(`\nMock test build served at ${base} (test-only — never deploy dist-e2e/)\n`);
  for (const name of selected) {
    console.log(`\n=== E2E flow: ${name} (${FLOWS[name]}) ===`);
    const res = spawnSync(process.execPath, [path.join('tests', 'e2e', FLOWS[name])], {
      cwd: root, stdio: 'inherit',
      env: { ...process.env, ASH_TEST_BASE: base }
    });
    if (res.status !== 0) { exitCode = res.status || 1; console.error(`Flow ${name} FAILED (exit ${res.status})`); }
    else console.log(`Flow ${name} passed.`);
  }
} catch (err) {
  console.error(err.message || err);
  exitCode = 1;
} finally {
  server.kill();
  await new Promise((r) => setTimeout(r, 250));
  await rm(outDir, { recursive: true, force: true }).catch(() => {});
}
process.exit(exitCode);
