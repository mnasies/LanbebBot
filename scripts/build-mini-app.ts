import { execFileSync } from 'node:child_process';
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const compiler = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url));
const project = fileURLToPath(new URL('../tsconfig.mini-app.json', import.meta.url));
const output = new URL('../dist/mini-app/app/', import.meta.url);

execFileSync(process.execPath, [compiler, '--project', project], { stdio: 'inherit' });
await mkdir(output, { recursive: true });
for (const filename of ['index.html', 'styles.css']) {
  await copyFile(new URL(`../src/mini-app/${filename}`, import.meta.url), new URL(filename, output));
}
