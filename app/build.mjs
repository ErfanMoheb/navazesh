// node build.mjs [folder]   puts the pages together: one folder of static files that the Mac app loads
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';

const out = process.argv[2] || 'dist';
const { version } = JSON.parse(readFileSync('package.json'));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync('public', out, { recursive: true, filter: (f) => !f.endsWith('.DS_Store') });

const options = { bundle: true, minify: true, target: ['safari18', 'chrome120'], logLevel: 'warning' };
await build({
  ...options,
  format: 'esm',
  entryPoints: ['src/main.jsx'],
  outfile: `${out}/app.js`,
  jsx: 'automatic',
  jsxImportSource: 'preact',
  define: { __VERSION__: JSON.stringify(version) },
});
await build({ ...options, entryPoints: ['src/app.css'], outfile: `${out}/app.css`, external: ['fonts/*'] });
cpSync('node_modules/verovio/dist/verovio-toolkit-wasm.js', `${out}/verovio.js`);
console.log(`built ${out}, version ${version}`);
