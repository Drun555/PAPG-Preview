import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { marked } from 'marked';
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

const targetDir = resolve('../Engine/target');
execFileSync('cargo', ['build','--locked','--release','--target','wasm32-unknown-unknown','--target-dir',targetDir], {
  cwd:resolve('../Engine'), stdio:'inherit',
});
const wasm = await readFile(resolve(targetDir,'wasm32-unknown-unknown/release/papg_engine.wasm'));
const worker = await bundle('src/worker.js', { WASM_BASE64: JSON.stringify(wasm.toString('base64')) });
const app = await bundle('src/app.js', { WORKER_SOURCE: JSON.stringify(worker) });
const styles = await Promise.all([
  'node_modules/codemirror/lib/codemirror.css', 'src/style.css', 'src/docs.css',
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
const luaDocs = await readFile('../LUA_CLOCKFACES.md','utf8');
const providerDocs = await readFile('../HOME_ASSISTANT.md','utf8');
const documentation = marked.parse(luaDocs, {
  walkTokens(token) {
    if (token.type === 'link' && token.href === 'HOME_ASSISTANT.md') {
      token.href = '#home-assistant';
    } else if (['link','image'].includes(token.type) && !/^(?:[a-z][a-z0-9+.-]*:|[/#?])/i.test(token.href)) {
      token.href = '../../' + token.href;
    }
  },
}) + '<section id="home-assistant">' + marked.parse(providerDocs) + '</section>';
await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', template
  .replace('<!-- styles -->', () => '<style>' + styles.join('\n') + '</style>')
  .replace('</head>', () => '<!--\n' + notices.join('\n') + '\n-->\n</head>')
  .replace('<!-- documentation -->', () => documentation)
  .replace('<!-- app -->', () => app.replace(/<\/script/gi, '<\\/script')));
