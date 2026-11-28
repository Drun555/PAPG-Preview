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

const referenceType = 'application/x-papg-file-reference';

export function makeFileDraggable(element,name) {
  element.draggable = true;
  element.addEventListener('dragstart', event => {
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData(referenceType,name);
  });
}

export function bindAssetDrop(editor, filesSection, files, ready, importFiles, reportError) {
  const wrapper = editor.getWrapperElement();
  let pending = Promise.resolve();
  function insertReferences(names,at) {
    const refs = names.map(luaPath).join(', ');
    editor.replaceRange(refs,at,at,'+drop');
    editor.setCursor(editor.posFromIndex(editor.indexFromPos(at)+refs.length));
    editor.focus();
  }
  function dragOver(event) {
    const types = event.dataTransfer.types;
    if (!types.includes('Files') && !(event.currentTarget === wrapper && types.includes(referenceType))) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
  }
  function drop(event) {
    if (event.currentTarget === wrapper && event.dataTransfer.types.includes(referenceType)) {
      event.preventDefault();
      event.stopPropagation();
      const name = event.dataTransfer.getData(referenceType);
      if (name === 'clockface.lua' || files.has(name)) {
        insertReferences([name],editor.getCursor());
      }
      return;
    }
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
      if (at) insertReferences(entries.map(([name]) => name),at);
    }).catch(error => reportError(error.message)).finally(() => mark?.clear());
  }
  for (const target of [wrapper, filesSection]) {
    target.addEventListener('dragover',dragOver,true);
    target.addEventListener('drop',drop,true);
  }
  return () => pending;
}
