import { build } from 'esbuild'
import { readFileSync } from 'fs'

const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8'));

await build({
  entryPoints: ['src/app.ts'],
  outfile: 'dist/server/main.js',
  bundle: true,
  platform: 'node',
  target: 'node26',
  format: 'esm',
  // everything in devDependencies gets bundled.  this includes io-ts, which
  // node can't import directly from an es module.
  external: Object.keys(dependencies),
  sourcemap: true,
});
