// Read-only TypeScript check; reports are confined to FTM-owned docs.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');
const scope = process.argv[2] || 'ftm';
const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const normalized = file => file.replaceAll('\\', '/');
const isFtm = file => /app\/\(ftm\)\//.test(normalized(file)) || /app\/\(auth\)\/ftmAuth\//.test(normalized(file));
const files = scope.startsWith('root') ? parsed.fileNames : [path.join(root, 'next-env.d.ts'), ...parsed.fileNames.filter(isFtm)];
const program = ts.createProgram(files, { ...parsed.options, noEmit: true, incremental: false });
const diagnostics = ts.getPreEmitDiagnostics(program).map(d => ({
  file: d.file ? normalized(path.relative(root, d.file.fileName)) : null,
  line: d.file ? d.file.getLineAndCharacterOfPosition(d.start || 0).line + 1 : null,
  code: d.code,
  message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
}));
const report = path.resolve(__dirname, '../docs', scope + '-diagnostics.json');
fs.mkdirSync(path.dirname(report), { recursive: true });
fs.writeFileSync(report, JSON.stringify(diagnostics, null, 2) + '\n');
console.log(JSON.stringify({ scope, total: diagnostics.length, ftm: diagnostics.filter(d => d.file && isFtm(d.file)).length, staleNext: diagnostics.filter(d => d.file && d.file.startsWith('.next/')).length }));
process.exitCode = diagnostics.length ? 1 : 0;
