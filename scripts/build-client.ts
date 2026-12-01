// Builds the browser app: client/main.ts (and its CSS) into public/assets/app-<hash>.js and
// app-<hash>.css, then public/index.html from client/index.html with those names. A name
// changes with the content, so a browser never mixes a new page with an old cached style sheet.
//   npm run build            minified, with source maps
//   npm run build -- --watch rebuild on change (development)
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { renderIndex } from './assets.ts';

const root = path.join(import.meta.dirname, '..');
const publicDir = path.join(root, 'public');
const assetsDir = path.join(publicDir, 'assets');
const template = path.join(root, 'client', 'index.html');
const watch = process.argv.includes('--watch');

// Earlier builds' files, including those of the former fixed names.
fs.rmSync(assetsDir, { recursive: true, force: true });
for (const old of ['app.js', 'app.css', 'app.js.map', 'app.css.map', 'index.html']) fs.rmSync(path.join(publicDir, old), { force: true });

// After each build (and rebuild): the page points at the new files, the previous ones go.
const writeIndex: esbuild.Plugin = {
  name: 'index-html',
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length || !result.metafile) return;
      const built = Object.keys(result.metafile.outputs).map((file) => path.basename(file));
      const url = (ext: string): string => {
        const name = built.find((file) => file.endsWith(ext));
        if (!name) throw new Error(`the build made no ${ext} file`);
        return `/assets/${name}`;
      };
      fs.writeFileSync(path.join(publicDir, 'index.html'), renderIndex(fs.readFileSync(template, 'utf8'), { css: url('.css'), js: url('.js') }));
      for (const file of fs.readdirSync(assetsDir)) if (!built.includes(file)) fs.rmSync(path.join(assetsDir, file));
      const sizes = Object.entries(result.metafile.outputs).filter(([file]) => !file.endsWith('.map'))
        .map(([file, o]) => `${path.relative(root, file)} ${(o.bytes / 1024).toFixed(1)} KB`);
      console.log(`✓ built ${sizes.join(' · ')} · public/index.html`);
    });
  },
};

const options: esbuild.BuildOptions = {
  absWorkingDir: root,
  entryPoints: { app: path.join(root, 'client', 'main.ts') },
  outdir: assetsDir,
  entryNames: '[name]-[hash]',
  bundle: true,
  format: 'esm',
  target: ['es2022', 'safari15'],
  minify: true,
  sourcemap: true,
  metafile: true,
  legalComments: 'none',
  // Fonts are referenced as absolute /fonts/… URLs and served as-is, not bundled.
  external: ['/fonts/*'],
  logLevel: watch ? 'info' : 'warning',
  plugins: [writeIndex],
};

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
}
