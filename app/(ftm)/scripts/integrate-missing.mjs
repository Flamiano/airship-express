// Reads the original project; writes only FTM-owned paths in this workspace.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');
const sourceRoot = 'C:/Users/Adrian D. Aseo/Desktop/airship-express-main';
const sourceFtm = path.join(sourceRoot, 'app/(ftm)');
const targetFtm = path.join(root, 'app/(ftm)');
const slash = p => p.replaceAll('\\', '/');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const esmBackendModules = new Set([
 'config/db.js',
 'routes/pickupRoutes.js',
 'services/alertService.js',
 'services/fleetAiService.js',
 'services/fleetTools.js',
 'services/routeOptimizer.js',
]);
const entries = [];
function walk(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => ['__pycache__', '.vercel', 'node_modules', '.next'].includes(e.name) ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]); }
function copy(source, destination) {
 const sourceHash = hash(source);
 const exists = fs.existsSync(destination);
 const entry = { source: slash(path.relative(sourceRoot, source)), destination: slash(path.relative(root, destination)), sourceHash };
 if (exists) {
   entry.destinationHash = hash(destination);
   entry.action = 'skipped';
   entry.reason = sourceHash === entry.destinationHash ? 'already restored; identical' : 'preserved existing adapted implementation';
 } else {
   fs.mkdirSync(path.dirname(destination), { recursive: true });
   fs.copyFileSync(source, destination);
   entry.action = 'copied'; entry.destinationHash = hash(destination);
 }
 entries.push(entry);
}
for (const folder of ['config', 'services', 'routes', 'models']) {
 for (const source of walk(path.join(sourceFtm, 'backend', folder))) {
   const relative = path.relative(path.join(sourceFtm, 'backend'), source);
   const destinationRelative = esmBackendModules.has(slash(relative))
     ? relative.replace(/\.js$/, '.mjs')
     : relative;
   copy(source, path.join(targetFtm, 'lib/server/backend', destinationRelative));
 }
}
for (const source of walk(path.join(sourceFtm, 'web/components/fleet-ai'))) copy(source, path.join(targetFtm, 'components/global/fleet-ai', path.relative(path.join(sourceFtm, 'web/components/fleet-ai'), source)));
copy(path.join(sourceFtm, 'web/lib/supabaseClientFactory.ts'), path.join(targetFtm, 'lib/supabase/supabaseClientFactory.ts'));
for (const name of ['main.py', 'optimize.py', 'ortools_api.py', 'requirements.txt']) copy(path.join(sourceFtm, 'web/python', name), path.join(targetFtm, 'lib/server/python', name));
for (const folder of ['ortools_service', 'ortools-service']) for (const source of walk(path.join(sourceFtm, 'backend', folder))) if (/\.(py|txt|json|md)$/.test(source)) copy(source, path.join(targetFtm, 'lib/server/python-services', folder, path.relative(path.join(sourceFtm, 'backend', folder), source)));
for (const source of walk(path.join(sourceFtm, 'web/public'))) copy(source, path.join(root, 'public/ftm', path.relative(path.join(sourceFtm, 'web/public'), source)));
fs.mkdirSync(path.join(targetFtm, 'docs'), { recursive: true });
fs.writeFileSync(path.join(targetFtm, 'docs/restoration-manifest.json'), JSON.stringify({ sourceRoot, destinationRoot: root, entries }, null, 2) + '\n');
console.log(JSON.stringify(entries.reduce((counts, e) => ({ ...counts, [e.action]: (counts[e.action] || 0) + 1 }), {})));
