// Launch the existing root app with FTM configuration confined to this process.
import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');
const docs = path.resolve(__dirname, '../docs');
const localFile = ['.env.local', '.env'].map(n => path.resolve(__dirname, '..', n)).find(f => fs.existsSync(f));
const local = localFile ? parseEnv(fs.readFileSync(localFile, 'utf8')) : {};
const privateValues = Object.values(local).filter(v => v.length >= 4).sort((a, b) => b.length - a.length);
const redact = text => privateValues.reduce((result, value) => result.split(value).join('[redacted]'), text);
const logFile = path.join(docs, 'localhost-server.log');
const referenceFile = path.join(root, 'next-env.d.ts');
const originalReference = fs.readFileSync(referenceFile, 'utf8');
const normalizedReference = text => text.replaceAll('\r\n', '\n').replaceAll('.next/dev/types/routes.d.ts', '.next/types/routes.d.ts');
const httpsCert = process.env.FTM_DEV_HTTPS_CERT;
const httpsKey = process.env.FTM_DEV_HTTPS_KEY;
if (Boolean(httpsCert) !== Boolean(httpsKey)) throw new Error('Both FTM_DEV_HTTPS_CERT and FTM_DEV_HTTPS_KEY are required for HTTPS.');
const httpsArgs = httpsCert
  ? ['--experimental-https', '--experimental-https-cert', path.resolve(httpsCert), '--experimental-https-key', path.resolve(httpsKey)]
  : [];
// Next dev regenerates this shared declaration. Preserve the user's original
// reference only if its sole change is the known generated route-type path.
function preserveReference() {
  const current = fs.readFileSync(referenceFile, 'utf8');
  if (current !== originalReference && normalizedReference(current) === normalizedReference(originalReference)) fs.writeFileSync(referenceFile, originalReference);
}
fs.mkdirSync(docs, { recursive: true });
fs.writeFileSync(logFile, `Local review of the existing root app over ${httpsCert ? 'HTTPS' : 'HTTP'}; FTM environment values redacted.\n`);
const childEnvironment = { ...process.env, ...local, NEXT_TELEMETRY_DISABLED: '1' };
if (httpsCert && !childEnvironment.NODE_OPTIONS?.includes('--use-system-ca')) {
  childEnvironment.NODE_OPTIONS = `${childEnvironment.NODE_OPTIONS || ''} --use-system-ca`.trim();
}
const child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3000', ...httpsArgs], {
  cwd: root,
  env: childEnvironment,
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
for (const stream of [child.stdout, child.stderr]) {
  let pending = '';
  stream.on('data', chunk => {
    pending += chunk.toString();
    const lines = pending.split('\n'); pending = lines.pop();
    for (const line of lines) {
      const safe = redact(line);
      fs.appendFileSync(logFile, safe + '\n');
      process.stdout.write(safe + '\n');
      if (line.includes('Ready in')) preserveReference();
    }
  });
}
child.on('error', error => { console.error(redact(error.message)); preserveReference(); });
child.on('exit', code => { preserveReference(); process.exitCode = code || 0; });
process.on('SIGINT', () => { child.kill(); preserveReference(); });
process.on('SIGTERM', () => { child.kill(); preserveReference(); });
