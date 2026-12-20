import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');
const oldRoot = 'C:/Users/Adrian D. Aseo/Desktop/airship-express-main';
const oldFtm = path.join(oldRoot, 'app/(ftm)');
const ftm = path.join(root, 'app/(ftm)');
const slash = p => p.replaceAll('\\', '/');
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function walk(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => ['node_modules', '.next', '.git', '.vercel', '__pycache__', '_migration-cache'].includes(e.name) ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]); }
const owned = file => slash(path.relative(root, file)).startsWith('app/(ftm)/') || slash(path.relative(root, file)).startsWith('app/(auth)/ftmAuth/') || slash(path.relative(root, file)).startsWith('public/ftm/') || slash(path.relative(root, file)).startsWith('python/');
const baselineFile = path.join(ftm, 'docs/restoration-baseline.json');
if (process.argv.includes('--baseline')) {
 const current = Object.fromEntries(walk(root).filter(f => !slash(f).includes('/ftm-restoration-work/') && !slash(f).includes('/app/(ftm)/docs/')).map(f => [slash(path.relative(root, f)), hash(f)]));
 const old = Object.fromEntries(walk(oldRoot).map(f => [slash(path.relative(oldRoot, f)), hash(f)]));
 fs.mkdirSync(path.dirname(baselineFile), { recursive: true });
 fs.writeFileSync(baselineFile, JSON.stringify({ current, old }, null, 2) + '\n');
 console.log('Saved hashes without reading credential values into output.');
} else {
 const baseline = JSON.parse(fs.readFileSync(baselineFile));
 const changedProtected = Object.entries(baseline.current).filter(([rel, before]) => !owned(path.join(root, rel)) && (!fs.existsSync(path.join(root, rel)) || hash(path.join(root, rel)) !== before)).map(([rel]) => rel);
 const changedOld = Object.entries(baseline.old).filter(([rel, before]) => !fs.existsSync(path.join(oldRoot, rel)) || hash(path.join(oldRoot, rel)) !== before).map(([rel]) => rel);
 changedOld.push(...walk(oldRoot).map(f => slash(path.relative(oldRoot, f))).filter(rel => !(rel in baseline.old)));
 changedProtected.push(...walk(root).filter(f => !owned(f) && !slash(f).includes('/ftm-restoration-work/') && !(slash(path.relative(root, f)) in baseline.current)).map(f => slash(path.relative(root, f))));
 const changes = walk(root).filter(owned).filter(f => !slash(f).includes('/docs/')).map(f => ({ file: slash(path.relative(root, f)), hash: hash(f) })).filter(x => baseline.current[x.file] !== x.hash).map(x => ({ ...x, action: baseline.current[x.file] ? 'modified' : 'created' }));
 const report = { changedProtected, changedOld, changes };
 fs.writeFileSync(path.join(ftm, 'docs/restoration-changes.json'), JSON.stringify(report, null, 2) + '\n');
 console.log(JSON.stringify({ changedProtected, changedOld, changes: changes.length }));
 if (changedProtected.length || changedOld.length) process.exitCode = 1;
}
