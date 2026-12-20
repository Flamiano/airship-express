import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');
const ftm = path.join(root, 'app/(ftm)');
const slash = p => p.replaceAll('\\', '/');
function walk(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => ['node_modules', '.next', '.git', '__pycache__'].includes(e.name) ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]); }
const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
const options = ts.parseJsonConfigFileContent(config.config, ts.sys, root).options;
const code = [...walk(ftm), ...walk(path.join(root, 'app/(auth)/ftmAuth'))].filter(f => /\.(tsx?|js|cjs|mjs)$/.test(f));
const missing = [];
let imports = 0;
for (const file of code) {
  const ast = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  function visit(node) {
    let spec;
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) spec = node.moduleSpecifier.text;
    if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0]) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(ast) === 'require')) spec = node.arguments[0].text;
    if (spec && !spec.startsWith('node:')) {
      imports++;
      const existsAsset = spec.startsWith('.') && fs.existsSync(path.resolve(path.dirname(file), spec));
      const resolved = ts.resolveModuleName(spec, file, options, ts.sys).resolvedModule;
      let runtimeResolved = false;
      try { createRequire(file).resolve(spec); runtimeResolved = true; } catch {}
      if (!existsAsset && !resolved && !runtimeResolved) missing.push({ file: slash(path.relative(root, file)), spec });
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
}
const backendFiles = walk(path.join(ftm, 'lib/server/backend')).filter(f => /\.(js|mjs)$/.test(f));
const syntax = backendFiles.map(file => {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8', windowsHide: true });
  return { file: slash(path.relative(root, file)), passed: result.status === 0, error: result.stderr || undefined };
});
// Detect filesystem route conflicts without running a build or rewriting .next.
const routes = new Map();
for (const file of walk(path.join(root, 'app')).filter(f => /(?:^|[\\/])(page|route)\.(tsx?|jsx?)$/.test(f))) {
  const rel = slash(path.relative(path.join(root, 'app'), file));
  if (rel.split('/').some(part => part.startsWith('_'))) continue;
  const url = '/' + rel.split('/').slice(0, -1).filter(part => !/^\(.*\)$/.test(part)).join('/');
  routes.set(url, [...(routes.get(url) || []), slash(path.relative(root, file))]);
}
const collisions = [...routes].filter(([, files]) => files.length > 1 && files.some(f => f.startsWith('app/(ftm)/'))).map(([url, files]) => ({ url, files }));
const report = { filesChecked: code.length, importsChecked: imports, missing, backendSyntax: syntax, collisions };
fs.writeFileSync(path.join(ftm, 'docs/import-verification.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ filesChecked: code.length, importsChecked: imports, missing, backendSyntaxPassed: syntax.filter(x => x.passed).length, backendSyntaxTotal: syntax.length, collisions }));
if (missing.length || syntax.some(x => !x.passed)) process.exitCode = 1;
