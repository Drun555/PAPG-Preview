import { setupEditorAssist } from './editor-assist.js';
import { readClockface } from './import.js';
import { downloadFace, makeArchive } from './export.js';
import { openAssets, restoreAssets, saveAssets, replaceAssets, deleteAsset, makeFileDraggable, bindAssetDrop } from './assets.js';
import CodeMirror from 'codemirror';
import 'codemirror/mode/lua/lua.js';
import example from './example.lua';

import { createElement } from 'react';
import { FaceControls, mountPreview } from './ui.jsx';

export function mountEditor(root, {saveInstalled, documentation} = {}) {
  const controlsRoot = mountPreview(root, exportFace, capturePreview, openLocalFace, saveInstalled ? saveToHost : null, documentation);
  const $ = id => root.querySelector('#' + id);
  const canvas = root.querySelector('canvas');
  const screens = [canvas];
  const key = 'papg.preview.v1';
  let state = {};
  if (!saveInstalled) {
    try { state = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
  }
  const saved = new Map(Object.entries(state.store || {}));
  const settings = new Map(Object.entries(state.inputs || {}));
  function save() {
    state.store = Object.fromEntries(saved);
    state.inputs = Object.fromEntries(settings);
    if (saveInstalled) return;
    try { localStorage.setItem(key, JSON.stringify(state)); }
    catch { showError('Browser storage is unavailable or full. Changes will last for this session.'); }
  }
  function showError(message) {
    $('error').hidden = !message;
    $('error').textContent = message;
  }
  const validDimension = n => Number.isInteger(n) && n >= 1 && n <= 1024;
  for (const axis of ['width','height']) {
    if (validDimension(state[axis])) canvas[axis] = state[axis];
    $(axis).value = canvas[axis];
  }
  const editor = CodeMirror.fromTextArea($('code'), {
    mode:'lua', lineNumbers:true, indentUnit:2, tabSize:2, lineWrapping:true,
    screenReaderLabel:'Lua source code', extraKeys:{'Ctrl-Enter':run,'Cmd-Enter':run},
  });
  editor.on('keydown', (cm, event) => {
    if (!event.ctrlKey || event.altKey || event.metaKey || event.isComposing || event.defaultPrevented) return;
    if (event.code !== 'KeyZ' && event.key?.toLowerCase() !== 'z') return;
    event.preventDefault();
    cm.execCommand(event.shiftKey ? 'redo' : 'undo');
  });
  // Earlier Orbit drafts may still contain the sample digital clock.
  if (!saveInstalled && !state.orbitTimeRemoved && typeof state.source === 'string' &&
      state.source.includes('meta = { title = "Orbit" }')) {
    const oldClock = '    p.text(string.format("%02d:%02d", t.hour, t.min), cx, cy + r // 2,\n' +
      '      { anchor = "center", color = "#cccccc" })\n';
    state.source = state.source.replace(oldClock, '');
    state.orbitTimeRemoved = true;
    save();
  }
  editor.setValue(saveInstalled ? example : state.source ?? example);
  editor.clearHistory();
  let saveTimer;
  editor.on('change', () => {
    clearTimeout(saveTimer);
    state.source = editor.getValue();
    saveTimer = setTimeout(save, 300);
  });
  const assets = new Map();
  const pendingDeletes = new Set();
  async function removeFile(name) {
    if (name === 'clockface.lua' || !assets.has(name)) return;
    if (assetDB) await deleteAsset(assetDB,name);
    assets.delete(name);
    renderFiles();
  }

  function renderFiles() {
    const rows = ['clockface.lua', ...assets.keys()].map(name => {
      const row = document.createElement('li');
      if (name !== 'clockface.lua') {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = '×';
        remove.setAttribute('aria-label','Delete ' + name);
        remove.title = 'Delete ' + name;
        remove.onclick = () => {
          remove.disabled = true;
          const done = removeFile(name).catch(error => {
            showError('Delete failed: ' + error.message);
            remove.disabled = false;
          });
          pendingDeletes.add(done);
          done.finally(() => pendingDeletes.delete(done));
        };
        row.append(remove);
      }
      const filename = document.createElement('span');
      filename.textContent = name;
      makeFileDraggable(filename,name);
      row.append(filename);
      return row;
    });
    $('files').replaceChildren(...rows);
  }
  renderFiles();
  let assetDB;
  const assetReady = (async () => {
    try {
      if (saveInstalled) return;
      assetDB = await openAssets();
      for (const [name,file] of await restoreAssets(assetDB)) assets.set(name,file);
      renderFiles();
    } catch {
      assetDB = null;
      showError('Asset storage is unavailable. Dropped files will last for this session.');
    }
  })();
  const waitForDrops = bindAssetDrop(editor, $('files-section'), assets, assetReady, async entries => {
    if (assetDB) await saveAssets(assetDB,entries);
    for (const [name,file] of entries) assets.set(name,file);
    renderFiles();
  },showError);
  function fitScreen(canvas) {
    const stage = canvas.parentElement;
    const padding = parseFloat(getComputedStyle(stage).paddingLeft);
    const ratio = Math.min((stage.clientWidth-2*padding)/canvas.width, (stage.clientHeight-2*padding)/canvas.height);
    const scale = ratio >= 1 ? Math.floor(ratio) : ratio;
    canvas.style.width = canvas.width * scale + 'px';
    canvas.style.height = canvas.height * scale + 'px';
  }
  function fit() { screens.forEach(fitScreen); }
  const observer = new ResizeObserver(fit);
  observer.observe(canvas.parentElement);
  function setScreens(count) {
    while (screens.length > count) {
      const stage = screens.pop().parentElement;
      observer.unobserve(stage);
      stage.remove();
    }
    while (screens.length < count) {
      const stage = canvas.parentElement.cloneNode(true);
      const screen = stage.querySelector('canvas');
      screen.setAttribute('aria-label', 'Rendered watch face, display ' + (screens.length + 1));
      screens.at(-1).parentElement.after(stage);
      screens.push(screen);
      observer.observe(stage);
    }
    fit();
  }

  const workerURL = URL.createObjectURL(new Blob([WORKER_SOURCE], {type:'text/javascript'}));
  setupEditorAssist(editor, workerURL, $('syntax-error'));
  class Runtime {
    constructor() {
      this.worker = new Worker(workerURL);
      this.queue = Promise.resolve();
      this.worker.onmessage = ({data}) => {
        if (data.event === 'store') {
          if (data.value == null) saved.delete(data.key); else saved.set(data.key,data.value);
          save();
        } else if (this.reply) {
          data.error ? this.reply.reject(Error(data.error)) : this.reply.resolve(data);
        }
      };
      this.worker.onerror = e => this.reply?.reject(Error(e.message));
    }
    call(message) {
      const task = this.queue.then(async () => {
        let timer;
        try {
          return await new Promise((resolve,reject) => {
            if (this.dead) return reject(Error('Runtime stopped'));
            this.reply = {resolve,reject};
            timer = setTimeout(() => { this.stop(); reject(Error('Lua execution timed out')); }, 2000);
            this.worker.postMessage(message, message.asset ? [message.asset.bitmap] : []);
          });
        } finally { clearTimeout(timer); this.reply = null; }
      });
      this.queue = task.catch(() => {});
      return task;
    }
    stop() { this.dead = true; this.worker.terminate(); }
  }
  let pendingCapture = Promise.resolve();
  let captureFeedbackTimer;
  function capturePreview(event) {
    const button = event.currentTarget;
    button.disabled = true;
    clearTimeout(captureFeedbackTimer);
    delete button.dataset.saved;
    pendingCapture = savePreviewImage()
      .then(() => {
        button.dataset.saved = 'true';
        captureFeedbackTimer = setTimeout(() => { delete button.dataset.saved; }, 1600);
      })
      .catch(error => showError('Preview image failed: ' + error.message))
      .finally(() => { button.disabled = false; });
  }

  async function savePreviewImage() {
    const snapshot = document.createElement('canvas');
    snapshot.width = Math.max(...screens.map(screen => screen.width));
    snapshot.height = screens.reduce((sum,screen) => sum + screen.height,0);
    const context = snapshot.getContext('2d');
    let y = 0;
    for (const screen of screens) {
      context.drawImage(screen,0,y);
      y += screen.height;
    }
    const blob = await new Promise((resolve,reject) => {
      snapshot.toBlob(blob => blob ? resolve(blob) : reject(Error('PNG encoding failed')), 'image/png');
    });
    await assetReady;
    await waitForDrops();
    const name = 'preview.png';
    const file = new File([blob],name,{type:'image/png'});
    if (assetDB) await saveAssets(assetDB,[[name,file]],true);
    assets.set(name,file);
    renderFiles();
  }

  async function exportFace(event) {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await assetReady;
      await waitForDrops();
      await pendingCapture;
      await Promise.all(pendingDeletes);
      const source = editor.getValue();
      const files = new Map(assets);
      let title;
      const runtime = new Runtime();
      try {
        const {spec} = await runtime.call({op:'load',source,saved:{}});
        title = spec.title;
      } catch {
        // An unfinished script can still be exported with the default name.
      } finally { runtime.stop(); }
      const missing = [];
      if (!files.has('preview.png')) missing.push('preview.png');
      if (!title?.trim()) missing.push('meta.title');
      if (missing.length && !window.confirm('Missing: ' + missing.join(' and ') + '. Export anyway?')) return;
      await downloadFace(source,files,title);
    } catch (error) {
      showError('Export failed: ' + error.message);
    } finally { button.disabled = false; }
  }

  let resetInstance = false;
  let installed;
  let baseline = {source: editor.getValue(), files: new Map()};
  function rememberArchive() {
    baseline = {source: editor.getValue(), files: new Map(assets)};
  }
  function hasChanges() {
    return baseline.source !== editor.getValue() || baseline.files.size !== assets.size ||
      [...assets].some(([name, file]) => baseline.files.get(name) !== file);
  }
  async function openFace(file, target) {
    const main = root.querySelector('main');
    if (main.inert) throw Error('Wait for the current editor operation to finish');
    if (saveInstalled && hasChanges() && !window.confirm('Discard unsaved editor changes?')) return;
    main.inert = true;
    try {
      const imported = await readClockface(file);
      await assetReady;
      await waitForDrops();
      await pendingCapture;
      await Promise.all(pendingDeletes);
      if (assetDB) await replaceAssets(assetDB,imported.files);
      assets.clear();
      for (const [name,asset] of imported.files) assets.set(name,asset);
      editor.setValue(imported.source);
      editor.clearHistory();
      renderFiles();
      resetInstance = true;
      await run();
      installed = target;
      rememberArchive();
      if (saveInstalled) {
        $('save-installed').hidden = !installed;
        $('archive-name').hidden = !installed;
        $('archive-name').textContent = installed?.name ?? '';
      }
      return true;
    } finally { main.inert = false; }
  }

  async function openLocalFace(file) {
    try { await openFace(file); }
    catch (error) { showError('Open failed: ' + error.message); }
  }

  async function saveToHost(event) {
    if (!installed) return;
    const button = event.currentTarget;
    const current = installed;
    const main = root.querySelector('main');
    button.disabled = true;
    main.inert = true;
    try {
      showError('');
      await waitForDrops();
      await pendingCapture;
      await Promise.all(pendingDeletes);
      const archive = await makeArchive(editor.getValue(), new Map(assets), true);
      installed = await saveInstalled(current, archive);
      rememberArchive();
      $('status').textContent = 'Saved';
    } catch (error) {
      showError('Save failed: ' + error.message);
    } finally {
      button.disabled = false;
      main.inert = false;
    }
  }

  const namedKeys = new Set(['Space', 'Enter', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
  function shortcutId(key) {
    if (key === ' ') return 'Space';
    return [...key].length === 1 ? key.toLowerCase() : key;
  }

  let active;
  document.addEventListener('keydown', event => {
    if (root.closest('[hidden]') || !active?.ready || active.closed || active.failed || event.defaultPrevented ||
        event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target;
    if (target.isContentEditable || target.closest('input,textarea,select,.CodeMirror,[role="combobox"],[role="listbox"],[role="option"]')) return;
    // Let a focused button retain its native keyboard activation.
    if (target.closest('button') && (event.key === 'Enter' || event.key === ' ')) return;
    const def = active.shortcuts.get(shortcutId(event.key));
    if (!def) return;
    event.preventDefault();
    if (!event.repeat) {
      const face = active;
      face.input(def).catch(error => face.fail(error));
    }
  });
  class Face {
    runtime = new Runtime();
    inputs = new Map();
    shortcuts = new Map();
    frames = 0;
    deadline = Infinity;
    ctx() {
      return {
        width:this.spec.canvas?.width ?? canvas.width, height:this.spec.canvas?.height ?? canvas.height,
        inputs:Object.fromEntries(this.inputs), frame_count:this.frames,
      };
    }
    fits() {
      return !this.spec?.canvas || (this.spec.canvas.width <= canvas.width && this.spec.canvas.height <= canvas.height);
    }
    async callback(op, id, asset) {
      const result = await this.runtime.call({op, ctx:this.ctx(), id, asset});
      if (Number.isFinite(result.requested)) this.request(result.requested);
      return result;
    }
    request(at = Date.now()) {
      if (this.closed || this.failed) return;
      this.deadline = Math.min(this.deadline,at);
      this.arm();
    }
    arm() {
      clearTimeout(this.timer);
      if (!this.ready || this.busy || this.closed || this.failed || !this.fits() || !Number.isFinite(this.deadline)) return;
      this.timer = setTimeout(() => this.draw().catch(e => this.fail(e)), Math.min(2147483647, Math.max(0,this.deadline-Date.now())));
    }
    async draw() {
      if (Date.now() < this.deadline) return this.arm();
      this.deadline = Infinity;
      this.busy = true;
      const start = Date.now();
      const {bitmaps} = await this.callback('draw');
      try {
        await new Promise(requestAnimationFrame);
        if (this.closed || this.failed) return;
        if (this.fits() && this.ctx().width === bitmaps[0].width && this.ctx().height === bitmaps[0].height) {
          bitmaps.forEach((bitmap,index) => {
            const screen = screens[index];
            const display = screen.getContext('2d', {alpha:false});
            const scale = Math.floor(Math.min(screen.width/bitmap.width,screen.height/bitmap.height));
            const w = bitmap.width*scale, h = bitmap.height*scale;
            display.fillStyle = '#000'; display.fillRect(0,0,screen.width,screen.height);
            display.imageSmoothingEnabled = false;
            display.drawImage(bitmap, Math.floor((screen.width-w)/2), Math.floor((screen.height-h)/2),w,h);
          });
          this.frames++;
        }
      } finally { bitmaps.forEach(bitmap => bitmap.close()); this.busy = false; }
      if (this.spec.fps == null) this.request(Date.now() + 1000 - Date.now()%1000);
      else if (this.spec.fps > 0) this.request(start + 1000/this.spec.fps);
      this.arm();
    }
    async load(source) {
      const {spec} = await this.runtime.call({op:'load',source,saved:Object.fromEntries(saved)});
      this.spec = spec;
      setScreens(spec.displays);
      this.controls = Object.values(spec.inputs);
      for (const def of this.controls) {
        if (def.key != null) {
          const key = shortcutId(def.key);
          if (!(/^\P{C}$/u.test(def.key) || namedKeys.has(key) || /^F(?:[1-9]|1[0-2])$/.test(key))) {
            throw Error('Unsupported button key: ' + def.key);
          }
          if (this.shortcuts.has(key)) throw Error('Duplicate button key: ' + def.key);
          this.shortcuts.set(key,def);
        }
        const value = settings.get(def.id);
        if (def.type === 'file' && typeof value === 'string' && value.startsWith('data:')) {
          const bitmap = await decodeImage(value);
          this.inputs.set(def.id,"input:" + def.id);
          await this.callback('attach',undefined,{id:'input:' + def.id,bitmap});
        } else if (def.type === 'text') {
          this.inputs.set(def.id,typeof value === 'string' ? value : def.default ?? '');
        } else if (def.type === 'select') {
          const options = Object.values(def.options);
          this.inputs.set(def.id,options.includes(value) ? value : options.includes(def.default) ? def.default : options[0]);
        }
      }
      await assetReady;
      for (const [name,file] of assets) {
        if (!file.type.startsWith('image/') && !/\.(png|jpe?g|gif|webp|bmp|svg|avif|ico)$/i.test(name)) continue;
        const url = URL.createObjectURL(file);
        try {
          const bitmap = await decodeImage(url);
          await this.callback('attach',undefined,{id:'./' + name,bitmap});
        } catch (error) {
          throw Error('Cannot load ' + name + ': ' + error.message);
        } finally { URL.revokeObjectURL(url); }
      }
      await this.callback('init');
      this.ready = true;
      renderControls(this);
      this.resized();
      if (spec.fps !== 0) this.request();
      this.arm();
    }
    resized() {
      $('status').textContent = this.fits() ? (this.spec.fps === 0 ? 'Manual' : '') : 'Canvas too small';
      if (this.spec.fps == null) this.request();
      this.arm();
    }
    async input(def,value,asset) {
      if (this.failed || this.closed) return;
      if (def.type !== 'button') {
        settings.set(def.id,value);
        this.inputs.set(def.id,asset ? asset.id : value);
        save();
      }
      await this.callback('on_input',def.id,asset);
      if (this.spec.fps == null) this.request();
    }
    fail(error) {
      if (this.closed) return;
      clearTimeout(this.timer);
      this.failed = true;
      $('status').textContent = 'Stopped';
      showError(error.message);
    }
    async close() {
      this.closed = true;
      clearTimeout(this.timer);
      try { if (this.spec && !this.runtime.dead) await this.callback('destroy'); }
      finally { this.runtime.stop(); }
    }
  }
  async function decodeImage(url) {
    const img = new Image();
    img.src = url;
    await img.decode();
    return createImageBitmap(img);
  }
  function renderControls(face) {
    async function onInput(def, value, file) {
      if (def.type !== 'file') return face.input(def,value);
      if (!file) return;
      const url = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const bitmap = await decodeImage(url);
      await face.input(def,url,{id:'input:' + def.id,bitmap});
    }
    controlsRoot.render(createElement(FaceControls,{face,onInput}));
  }
  let loading = false;
  let rerunRequested = false;
  async function run() {
    if (loading) {
      rerunRequested = true;
      return;
    }
    loading = true;
    try {
      if (active) await active.close().catch(e => showError(e.message));
      if (resetInstance) {
        saved.clear();
        settings.clear();
        state.source = editor.getValue();
        state.orbitTimeRemoved = true;
        save();
        resetInstance = false;
      }
      showError('');
      $('status').textContent = 'Starting';
      controlsRoot.render(null);
      setScreens(1);
      canvas.getContext('2d', {alpha:false}).clearRect(0,0,canvas.width,canvas.height);
      active = new Face();
      await active.load(editor.getValue());
    } catch (error) { if (active) active.fail(error); else showError(error.message); }
    finally {
      loading = false;
      if (rerunRequested) {
        rerunRequested = false;
        await run();
      }
    }
  }
  for (const axis of ['width','height']) {
    $(axis).onchange = () => {
      const value = $(axis).valueAsNumber;
      if (!validDimension(value)) {
        $(axis).reportValidity();
        $(axis).value = canvas[axis];
        return;
      }
      state[axis] = value;
      for (const screen of screens) screen[axis] = value;
      save(); fit();
      if (active?.ready && !active.failed) active.resized();
    };
  }
  if (saveInstalled) window.addEventListener('beforeunload', event => {
    if (hasChanges()) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  run();
  return {
    openInstalled: openFace,
    refresh() { editor.refresh(); fit(); },
  };
}
