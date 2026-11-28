import { strToU8, Zip, ZipPassThrough } from 'fflate';

export async function downloadFace(source, assets, title) {
  const parts = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    parts.push(chunk);
  });
  function add(name, data) {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    entry.push(data, true);
  }
  add('clockface.lua', strToU8(source));
  for (const [name, file] of assets) {
    add(name, new Uint8Array(await file.arrayBuffer()));
  }
  zip.end();
  const url = URL.createObjectURL(new Blob(parts, {type:'application/zip'}));
  const link = document.createElement('a');
  const basename = title?.replace(/[<>:"/\\|?*\p{Cc}]/gu,'_').trim().replace(/[. ]+$/,'');
  link.download = (basename || 'clockface') + '.zip';
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
