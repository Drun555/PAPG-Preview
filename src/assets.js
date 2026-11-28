// Store the original files separately from the editor's small localStorage draft.
export function openAssets() {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open('papg.preview.assets',1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

export function restoreAssets(db) {
  return new Promise((resolve,reject) => {
    const files = new Map();
    const tx = db.transaction('files');
    const cursor = tx.objectStore('files').openCursor();
    cursor.onsuccess = () => {
      if (!cursor.result) return;
      files.set(cursor.result.key,cursor.result.value);
      cursor.result.continue();
    };
    tx.oncomplete = () => resolve(files);
    tx.onabort = () => reject(tx.error);
  });
}

export function saveAssets(db, entries, replace = false) {
  return new Promise((resolve,reject) => {
    const tx = db.transaction('files','readwrite');
    const store = tx.objectStore('files');
    for (const [name,file] of entries) {
      if (replace) store.put(file,name);
      else store.add(file,name);
    }
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}

export function replaceAssets(db, files) {
  return new Promise((resolve,reject) => {
    const tx = db.transaction('files','readwrite');
    const store = tx.objectStore('files');
    store.clear();
    for (const [name,file] of files) store.add(file,name);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}

export function deleteAsset(db, name) {
  return new Promise((resolve,reject) => {
    const tx = db.transaction('files','readwrite');
    tx.objectStore('files').delete(name);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}

function uniqueName(name, used) {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0,dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let candidate = name;
  for (let i=2; used.has(candidate); i++) candidate = stem + '-' + i + ext;
  used.add(candidate);
  return candidate;
}

function luaPath(name) {
  return '"' + ('./' + name).replace(/[\\"]/g, '\\$&')
    .replace(/[\x00-\x1f\x7f]/g, c => '\\' + String(c.charCodeAt(0)).padStart(3,'0')) + '"';
}

export function bindAssetDrop(editor, filesSection, files, ready, importFiles, reportError) {
  const wrapper = editor.getWrapperElement();
  let pending = Promise.resolve();
  function dragOver(event) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
  }
  function drop(event) {
    const dropped = Array.from(event.dataTransfer.files);
    if (!dropped.length) return;
    event.preventDefault();
    event.stopPropagation();
    const mark = event.currentTarget === wrapper
      ? editor.setBookmark(editor.coordsChar({left:event.clientX,top:event.clientY},'window'))
      : null;
    pending = pending.then(async () => {
      await ready;
      const used = new Set(['clockface.lua', ...files.keys()]);
      const entries = dropped.map(file => [uniqueName(file.name,used),file]);
      await importFiles(entries);
      const at = mark?.find();
      if (at) {
        const refs = entries.map(([name]) => luaPath(name)).join(', ');
        editor.replaceRange(refs,at,at,'+drop');
        editor.setCursor(editor.posFromIndex(editor.indexFromPos(at)+refs.length));
        editor.focus();
      }
    }).catch(error => reportError(error.message)).finally(() => mark?.clear());
  }
  for (const target of [wrapper, filesSection]) {
    target.addEventListener('dragover',dragOver,true);
    target.addEventListener('drop',drop,true);
  }
  return () => pending;
}
