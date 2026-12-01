// Builds the browser app: client/main.ts (+ its CSS imports) → public/app.js + public/app.css.
//   npm run build            minified, with source maps
//   npm run build -- --watch rebuild on change (development)
import path from 'node:path';
import * as esbuild from 'esbuild';

const root = path.join(import.meta.dirname, '..');
const watch = process.argv.includes('--watch');

const options: esbuild.BuildOptions = {
  entryPoints: { app: path.join(root, 'client', 'main.ts') },
  outdir: path.join(root, 'public'),
  bundle: true,
  format: 'esm',
  target: ['es2022', 'safari15'],
  minify: true,
  sourcemap: true,
  legalComments: 'none',
  // Fonts are referenced as absolute /fonts/… URLs and served as-is, not bundled.
  external: ['/fonts/*'],
  logLevel: 'info',
};

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  const result = await esbuild.build({ ...options, metafile: true });
  const outputs = Object.entries(result.metafile!.outputs)
    .filter(([file]) => !file.endsWith('.map'))
    .map(([file, o]) => `${path.relative(root, file)} ${(o.bytes / 1024).toFixed(1)} KB`);
  console.log(`✓ built ${outputs.join(' · ')}`);
}
