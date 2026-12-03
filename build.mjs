import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { marked } from 'marked';
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const bundle = async (entry, define = {}, format = 'iife') => {
  const result = await build({
    entryPoints: [entry], format, bundle: true, minify: true, write: false,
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
const workerDefinition = { WORKER_SOURCE: JSON.stringify(worker) };
const pages = new Set(['LUA_CLOCKFACES.md']);
const documentation = Object.create(null);
const escapeHTML = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
for (const page of pages) {
  const source = await readFile(resolve(page),'utf8');
  const html = page.endsWith('.md') ? marked.parse(source, {
    walkTokens(token) {
      if (!['link','image'].includes(token.type) || /^(?:[a-z][a-z0-9+.-]*:|[/#?])/i.test(token.href)) return;
      const [file, anchor] = token.href.split('#');
      const target = join(dirname(page), file);
      if (token.type === 'image') {
        const bytes = readFileSync(resolve(target));
        token.href = 'data:image/png;base64,' + bytes.toString('base64');
      } else {
        pages.add(target);
        token.href = '?view=documentation&page=' + encodeURIComponent(target) + (anchor ? '#' + anchor : '');
      }
    },
  }) : '<pre>' + escapeHTML(source) + '</pre>';
  documentation[page] = html;
}
const hostedDir = process.argv[2];
if (hostedDir) {
  await mkdir(hostedDir, {recursive: true});
  const styles = await readFile('src/style.css', 'utf8');
  const hints = await readFile('node_modules/codemirror/addon/hint/show-hint.css', 'utf8');
  const docsCSS = await readFile('src/docs.css', 'utf8');
  const editor = await bundle('src/hosted.js', { ...workerDefinition, DOC_PAGES: JSON.stringify(documentation) }, 'esm');
  await Promise.all([
    writeFile(join(hostedDir, 'editor.min.js'), editor.replace(/^[ \t]+$/gm, '')),
    writeFile(join(hostedDir, 'editor.css'), hints + '\n@scope (#papg-editor) {\n' +
      styles.replaceAll(':root', ':scope').replace('body{margin:0}', '') + '\n' + docsCSS + '\n}\n'),
  ]);
  process.exit(0);
}
const app = await bundle('src/standalone.js', workerDefinition);
const styles = await Promise.all([
  'node_modules/codemirror/lib/codemirror.css', 'node_modules/codemirror/addon/hint/show-hint.css', 'src/style.css', 'src/docs.css',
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
const templates = Object.entries(documentation).map(([page, html]) =>
  '<template id="doc-' + encodeURIComponent(page) + '"><article class="documentation">' + html + '</article></template>'
).join('\n');
await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', template
  .replace('<!-- styles -->', () => '<style>' + styles.join('\n') + '</style>')
  .replace('</head>', () => '<!--\n' + notices.join('\n') + '\n-->\n</head>')
  .replace('<!-- documentation -->', () => templates)
  .replace('<!-- app -->', () => app.replace(/<\/script/gi, '<\\/script')));
