import { readFile } from 'node:fs/promises';

// The bundled faces use a fixed cell and one MSB-first byte per pixel row.
export async function packFont(path) {
  const source = await readFile(path, 'utf8');
  const [, box, w, h] = source.match(/^FONTBOUNDINGBOX ((\d+) (\d+) -?\d+ -?\d+)$/m);
  const width = Number(w), height = Number(h);
  const codes = [], rows = [];
  for (const [, glyph] of source.matchAll(/^STARTCHAR [^\n]+\n([\s\S]*?)^ENDCHAR$/gm)) {
    const code = Number(glyph.match(/^ENCODING (-?\d+)$/m)[1]);
    if (code < 0) continue;
    const bitmap = glyph.split('BITMAP\n')[1].trim().split('\n');
    if (width > 8 || !glyph.includes('BBX ' + box + '\n') ||
        !glyph.includes('DWIDTH ' + width + ' 0\n') || bitmap.length !== height ||
        !bitmap.every(row => /^[0-9a-f]{2}$/i.test(row))) {
      throw Error('Unsupported glyph metrics in ' + path);
    }
    codes.push(code);
    rows.push(...bitmap.map(row => parseInt(row,16)));
  }
  return { width, height, codes, bitmap:Buffer.from(rows).toString('base64') };
}
