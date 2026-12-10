import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/fonts', { recursive: true });
const common = { bundle: true, sourcemap: true, logLevel: 'info' };
await build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js', platform: 'node', format: 'cjs', external: ['electron', 'electron-updater'] });
await build({ ...common, entryPoints: ['src/preload/preload.ts'], outfile: 'dist/preload.js', platform: 'node', format: 'cjs', external: ['electron'] });
await build({ ...common, entryPoints: ['src/renderer/app.ts'], outfile: 'dist/renderer.js', platform: 'browser', format: 'iife' });
// pure modules, also built standalone so the unit tests can import them
await build({ ...common, entryPoints: ['src/shared/sheet.ts', 'src/shared/tspl.ts', 'src/shared/batch.ts', 'src/shared/hubapi.ts', 'src/shared/labelsets.ts', 'src/shared/validate.ts', 'src/shared/templates.ts'], outdir: 'dist/shared', platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' } });
cpSync('src/renderer/index.html', 'dist/index.html');
cpSync('src/renderer/styles.css', 'dist/styles.css');
cpSync('assets/logo.png', 'dist/logo.png');
cpSync('assets/logo-header.png', 'dist/logo-header.png');
for (const i of ['electric', 'powerlines', 'level', 'nutbolt', 'south']) cpSync(`assets/icon-${i}.png`, `dist/icon-${i}.png`);
for (const f of ['logo-stacked-ink', 'logo-large', 'logo-mark', 'logo-surveillance', 'logo-vms']) cpSync(`assets/${f}.png`, `dist/${f}.png`);
cpSync('node_modules/@fontsource/roboto-condensed/files/roboto-condensed-latin-900-normal.woff2', 'dist/fonts/roboto-condensed-900.woff2');
for (const w of [600, 700, 800, 900]) {
  cpSync(`node_modules/@fontsource/montserrat/files/montserrat-latin-${w}-normal.woff2`, `dist/fonts/montserrat-${w}.woff2`);
}
