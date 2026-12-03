import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';

export async function makeArchive(source, assets, compress = false) {
  const parts = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    parts.push(chunk);
  });
  function add(name, data) {
    const entry = compress ? new ZipDeflate(name, {level: 3}) : new ZipPassThrough(name);
    zip.add(entry);
    entry.push(data, true);
  }
  add('clockface.lua', strToU8(source));
  for (const [name, file] of assets) {
    add(name, new Uint8Array(await file.arrayBuffer()));
  }
  zip.end();
  return new Blob(parts, {type:'application/zip'});
}

export async function downloadFace(source, assets, title) {
  const url = URL.createObjectURL(await makeArchive(source, assets));
  const link = document.createElement('a');
  const basename = title?.replace(/[<>:"/\\|?*\p{Cc}]/gu,'_').trim().replace(/[. ]+$/,'');
  link.download = (basename || 'clockface') + '.zip';
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
