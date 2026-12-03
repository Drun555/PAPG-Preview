import { BookOpen, Check, FileOutput, FolderOpen, Save } from 'lucide-react';
import { useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Button } from '@/components/ui/pixelact-ui/button';
import { Input } from '@/components/ui/pixelact-ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/pixelact-ui/select';

import { Documentation } from './documentation.jsx';

function DocumentationLink({pages}) {
  const dialog = useRef(null);
  const icon = <BookOpen size={14} aria-hidden="true" />;
  if (!pages) return <a href="?view=documentation" target="_blank" rel="noopener">{icon}Documentation</a>;
  return <><button type="button" className="documentation-link" onClick={() => dialog.current.showModal()}>{icon}Documentation</button>
    <Documentation dialog={dialog} pages={pages} />
  </>;
}

function ScreenSize() {
  return <div className="dimensions"><h3>Canvas size</h3>
    {['width', 'height'].map(axis => <label key={axis}>
      {axis === 'width' ? 'Width' : 'Height'}
      <Input id={axis} aria-label={'Canvas ' + axis} type="number" min="1" max="1024" defaultValue="64" />
    </label>)}
  </div>;
}

export function mountPreview(host, onExport, onCapture, onOpen, onSave, documentation) {
  const root = createRoot(host);
  flushSync(() => root.render(<main>
    <section className="source" aria-label="Lua editor">
      {onSave && <div id="archive-name" hidden />}
      <div className="editor"><textarea id="code" aria-label="Lua source code" /></div>
      <div id="syntax-error" role="status" />
      <div className="footer"><DocumentationLink pages={documentation} /><span>Ctrl / ⌘ + Enter to run</span></div>
    </section>
    <section className="preview" aria-label="Watch face preview">
      <div className="preview-content">
        <div className="displays">
          <div className="stage"><canvas width="64" height="64" aria-label="Rendered watch face" /></div>
          <button type="button" id="capture" onClick={onCapture}>make a preview image <Check size={12} aria-hidden="true" /></button>
        </div>
        <output id="status" role="status">Starting</output>
        <ScreenSize />
        <section className="inputs"><h3>Inputs</h3><div id="controls" /></section>
        <section id="files-section" className="inputs"><h3>Files</h3>
          <ul id="files" aria-label="Files"><li>clockface.lua</li></ul>
        </section>
        <pre id="error" role="alert" hidden />
      </div>
      <div className="preview-actions">
        {onSave && <Button hidden id="save-installed" variant="success" onClick={onSave}><Save aria-hidden="true" />Save</Button>}
        <Button id="export" variant="success" onClick={onExport}><FileOutput aria-hidden="true" />Export</Button>
        <Button id="open-face" variant="warning" onClick={() => host.querySelector('#archive-file').click()}>
          <FolderOpen aria-hidden="true" />Open
        </Button>
        <input hidden id="archive-file" type="file" accept=".zip,application/zip" onChange={event => {
          const file = event.target.files[0];
          event.target.value = '';
          if (file) onOpen(file);
        }} />
      </div>
    </section>
  </main>));
  return createRoot(host.querySelector('#controls'));
}

export function FaceControls({face, onInput}) {
  const render = def => {
    const value = face.inputs.get(def.id);
    const submit = (value, file) => onInput(def,value,file).catch(error => face.fail(error));
    if (def.type === 'button') {
      const key = def.key === ' ' ? 'Space' : def.key;
      return <Button key={def.id} aria-keyshortcuts={key} onClick={() => submit()}>
        {def.label}{key && <kbd>{key}</kbd>}
      </Button>;
    }
    if (def.type === 'select') {
      const options = Object.values(def.options);
      return <div className="field" key={def.id}><span>{def.label}</span>
      <Select defaultValue={String(options.indexOf(value) + 1)} onValueChange={id => submit(options[Number(id) - 1])}>
        <SelectTrigger aria-label={def.label}><SelectValue /></SelectTrigger>
        <SelectContent>{options.map((v, i) =>
          <SelectItem key={i} value={String(i + 1)}>{v}</SelectItem>)}</SelectContent>
      </Select>
    </div>;
    }
    return <label key={def.id}>{def.label}
      <Input type={def.type} defaultValue={value && def.type === 'text' ? value : undefined}
        accept={def.type === 'file' ? 'image/*' : undefined}
        onChange={e => submit(e.target.value, e.target.files?.[0])} />
    </label>;
  };
  return <>{face.controls.filter(c => !c.isSetting).map(render)}
    {face.controls.some(c => c.isSetting) && <details><summary>Settings</summary>
      {face.controls.filter(c => c.isSetting).map(render)}
    </details>}</>;
}
