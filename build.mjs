import { packFont } from './bitmap-fonts.mjs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const bundle = async (entry, define = {}) => {
  const result = await build({
    entryPoints: [entry], bundle: true, minify: true, write: false,
    jsx: 'automatic', alias: { '@': resolve('src/vendor/pixelact') },
    loader: { '.lua': 'text', '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"', 'process.env.FENGARICONF': 'undefined', process: 'undefined', ...define },
    external: ['fs', 'path', 'os', 'child_process', 'tmp', 'readline-sync'],
  });
  return result.outputFiles[0].text;
};

const faces = {
  'fixed-5x7': '../Fonts/misc-fixed/5x7.bdf',
  'fixed-bold-6x13': '../Fonts/misc-fixed/6x13B.bdf',
  'spleen-8x16': '../Fonts/spleen/spleen-8x16.bdf',
};
const fonts = {};
for (const [id,path] of Object.entries(faces)) fonts[id] = await packFont(path);
const worker = await bundle('src/worker.js', { BITMAP_FONTS: JSON.stringify(fonts) });
const app = await bundle('src/app.js', { WORKER_SOURCE: JSON.stringify(worker) });
const styles = await Promise.all([
  'node_modules/codemirror/lib/codemirror.css', 'src/style.css',
].map(path => readFile(path, 'utf8')));
const pixelCSS = execFileSync('node_modules/.bin/tailwindcss', ['-i', 'src/pixel.css', '--minify'], {encoding:'utf8'});
const fontDir = 'node_modules/@fontsource/press-start-2p';
let fontCSS = await readFile(fontDir + '/400.css','utf8');
for (const [,path] of fontCSS.matchAll(/url\(\.\/(files\/[^)]+)\)/g)) {
  const data = await readFile(fontDir + '/' + path);
  fontCSS = fontCSS.replace('./' + path, 'data:font/' + path.split('.').pop() + ';base64,' + data.toString('base64'));
}
styles.unshift(pixelCSS,fontCSS);
const template = await readFile('src/template.html', 'utf8');
const notices = await Promise.all([
  '../Fonts/spleen/LICENSE', '../Fonts/misc-fixed/COPYING',
  'src/vendor/pixelact/LICENSE.md', 'node_modules/@fontsource/press-start-2p/LICENSE',
].map(path => readFile(path, 'utf8')));
await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', template
  .replace('<!-- styles -->', () => '<style>' + styles.join('\n') + '</style>')
  .replace('</head>', () => '<!--\n' + notices.join('\n') + '\n-->\n</head>')
  .replace('<!-- app -->', () => '<script>' + app.replace(/<\/script/gi, '<\\/script') + '</script>'));
