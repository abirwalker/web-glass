import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const output = resolve('test-results/package');
mkdirSync(output, { recursive: true });

function npm(cwd: string, ...args: string[]) {
  return execFileSync(process.execPath, [process.env.npm_execpath!, ...args], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
  });
}

function pack(root: string, destination: string) {
  const [pkg] = JSON.parse(npm(root, 'pack', '--silent', '--json', '--pack-destination', destination)) as {
    filename: string; size: number; unpackedSize: number; files: { path: string }[];
  }[];
  assert(pkg);
  const paths = pkg.files.map(file => file.path);
  for (const path of ['lib/index.js', 'lib/index.d.ts', 'LICENSE-MIT', 'LICENSE-APACHE']) {
    assert(paths.includes(path), `Missing from package: ${path}`);
  }
  assert(!paths.some(path => /\.test\.(js|d\.ts)$/.test(path)), 'Package contains test files');
  const js = paths.filter(path => path.endsWith('.js')).sort();
  const code = Buffer.concat(js.map(path => readFileSync(join(root, path))));
  return {
    archive: join(destination, pkg.filename),
    sizes: { Tarball: pkg.size, Unpacked: pkg.unpackedSize, JavaScript: code.length, 'JavaScript (gzip)': gzipSync(code).length },
  };
}

const current = pack(process.cwd(), output);
const base = process.argv[2];
let previous: typeof current.sizes | undefined;
const consumer = mkdtempSync(join(tmpdir(), 'web-glass-consumer-'));
try {
  // Resolve imports outside the checkout so package self-references cannot hide missing files.
  writeFileSync(join(consumer, 'package.json'), '{"private":true,"type":"module"}');
  npm(consumer, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', current.archive);
  // TypeScript can fall back to adjacent declarations even when the explicit types path is broken.
  const installed = join(consumer, 'node_modules/@abirwalker/web-glass');
  const entry = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')).exports['.'];
  assert.equal(entry.types, './lib/index.d.ts', 'Unexpected declaration entry point');
  assert.equal(entry.default, './lib/index.js', 'Unexpected JavaScript entry point');
  writeFileSync(join(consumer, 'test.ts'), `
import { Button, Corner, Material, Renderer } from '@abirwalker/web-glass';
import { createGlassLayer, attachGlass, Lenses, Alert, Toast, darkGlassTheme, darkGlassStyleThemes, GLASS_STYLE_TINT, type GlassStyle } from '@abirwalker/web-glass/dom';
const style: GlassStyle = 'frosted';
if (!darkGlassTheme.includes('--wg-panel') || !darkGlassTheme.includes('--wg-danger')) throw Error('Missing DOM theme');
if (!darkGlassStyleThemes.clear.includes('--wg-panel') || !darkGlassStyleThemes[style].includes('blur(28px)')) throw Error('Missing DOM style presets');
if (GLASS_STYLE_TINT.clear !== 0 || GLASS_STYLE_TINT.frosted <= GLASS_STYLE_TINT.regular) throw Error('Invalid glass style tints');
if (typeof Alert.prototype.open !== 'function') throw Error('Missing DOM Alert');
if (typeof Toast.prototype.show !== 'function') throw Error('Missing DOM Toast');
if (typeof Lenses.prototype.dispose !== 'function') throw Error('Missing standalone lens API');
function lensPass(lenses: Lenses): string {
  const filter = lenses.lens(80, 40, Corner.CAPSULE, Material.LENS);
  lenses.sweep();
  return filter;
}
if (typeof createGlassLayer !== 'function' || typeof attachGlass !== 'function') throw Error('Missing DOM exports');
if (new Button('OK').label !== 'OK' || typeof Renderer.create !== 'function') throw Error('Invalid package exports');
`);
  writeFileSync(join(consumer, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, module: 'nodenext', target: 'es2023', lib: ['es2023', 'dom'], types: [], skipLibCheck: false },
    files: ['test.ts'],
  }));
  execFileSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '-p', consumer], { stdio: 'inherit' });
  execFileSync(process.execPath, ['test.js'], { cwd: consumer, stdio: 'inherit' });
  if (base) previous = pack(resolve(base), consumer).sizes;
} finally {
  rmSync(consumer, { recursive: true, force: true });
}

const rows = ['## Package size', '', '| Contents | Bytes | Change from base |', '|---|---:|---:|'];
for (const key of Object.keys(current.sizes) as (keyof typeof current.sizes)[]) {
  const size = current.sizes[key];
  const delta = previous ? size - previous[key] : null;
  rows.push(`| ${key} | ${size} | ${delta === null ? 'n/a' : (delta > 0 ? '+' : '') + delta} |`);
}
rows.push('', 'JavaScript includes all shipped modules before bundling or tree shaking.', '');
const report = rows.join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
