import { unzipSync } from 'fflate';

const imageTypes = new Map(Object.entries({
  png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp',
  svg:'image/svg+xml', bmp:'image/bmp', avif:'image/avif', ico:'image/x-icon',
}));

export async function readClockface(file) {
  const names = new Set();
  const contents = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter({name}) {
      if (name.endsWith('/')) return false;
      if (name.split('/').some(part => !part || part === '.' || part === '..') || name.includes('\\')) {
        throw Error('Invalid asset path: ' + name);
      }
      if (names.has(name)) throw Error('Duplicate file: ' + name);
      names.add(name);
      return true;
    },
  });
  if (!names.has('clockface.lua')) throw Error('The ZIP must contain clockface.lua at its root.');
  const source = new TextDecoder('utf-8',{fatal:true}).decode(contents['clockface.lua']);
  const files = new Map();
  for (const name of names) {
    if (name === 'clockface.lua') continue;
    const type = imageTypes.get(name.split('.').pop().toLowerCase()) ?? 'application/octet-stream';
    files.set(name,new File([contents[name]],name,{type}));
  }
  return {source,files};
}
