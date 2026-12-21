import { copyFile, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { build, context } from 'esbuild';

const installFiles = ['manifest.json', 'styles.css'];

const options = {
  entryPoints: ['src/main.ts'],
  outfile: 'dist/main.js',
  bundle: true,
  format: 'cjs',
  target: 'es2020',
  external: ['obsidian'],
  plugins: [{
    name: 'inktrace-install-files',
    setup(build) {
      build.onLoad({ filter: /[\\/]src[\\/]main\.ts$/ }, async ({ path }) => ({
        contents: await readFile(path, 'utf8'),
        loader: 'ts',
        resolveDir: dirname(path),
        watchFiles: installFiles.map((file) => resolve(file))
      }));
      build.onEnd(async (result) => {
        if (result.errors.length) return;
        await Promise.all(installFiles.map((file) => copyFile(file, `dist/${file}`)));
      });
    }
  }]
};

if (process.argv.includes('--watch')) {
  const watcher = await context({ ...options, sourcemap: 'inline' });
  await watcher.watch();
} else {
  await build(options);
}
