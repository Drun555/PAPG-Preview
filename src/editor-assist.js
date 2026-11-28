import 'codemirror/addon/hint/show-hint.js';

const fields = {
  face: {
    meta:'Watch face metadata.', draw:'function(ctx, ...) — render a frame on each display.',
    inputs:'Array of control declarations.', canvas:'Fixed logical width and height.',
    targetFPS:'Target frames per second. Set to 0 for manual redraws.',
    init:'function(ctx) — called once on load.', on_input:'function(ctx, id) — handle a control event.',
    destroy:'function(ctx) — called on unload.',
  },
  meta: {
    title:'Watch face name and ZIP export filename.', author:'Developer name.',
    description:'Short description of the face.', version:'Version string.',
    displays:'Number of displays (positive integer, default 1).',
  },
  canvas: {width:'Logical width in pixels.',height:'Logical height in pixels.'},
  input: {
    id:'Unique string used in ctx.inputs and on_input.',type:'text, select, file, or button.',
    label:'Visible control label.',options:'Array of choices for a select control.',
    default:'Initial control value.',key:'Keyboard shortcut for a button.',
    isSetting:'Place this control in Settings.',
  },
  ctx: {
    width:'Logical canvas width in pixels.',height:'Logical canvas height in pixels.',
    paint:'Pixel drawing commands.',time:'Local time for this frame.',store:'Persistent instance data.',
    inputs:'Current control values by ID.',elapsed_ms:'Milliseconds since initialization.',
    frame_count:'Number of completed frames.',getData:'getData(provider, key, fallback, cacheSeconds)',
  },
  ctxMethods: {request_draw:'request_draw(delay_ms) — schedule one frame.'},
  store: {get:'get(key, fallback) — read a saved value.',set:'set(key, value) — save a value or delete with nil.'},
  time: {hour:'Hour (0–23).',min:'Minute (0–59).',sec:'Second (0–59).'},
  paint: {
    clear:'clear(color)', pixel:'pixel(x, y, color)',line:'line(x1, y1, x2, y2, color)',
    rect:'rect(x, y, width, height, color)',fill_rect:'fill_rect(x, y, width, height, color)',
    circle:'circle(cx, cy, radius, color)',fill_circle:'fill_circle(cx, cy, radius, color)',
    image:'image(resource, x, y)',text:'text(value, x, y, options)',
    measure_text:'measure_text(value, options) — returns width and height.',
  },
};

// Read tokens up to the completion point, retaining delimiters but hiding strings and comments.
function codeBefore(editor,line,ch) {
  const lines = [];
  for (let n=0; n<=line; n++) {
    const tokens = editor.getLineTokens(n);
    const code = tokens.map(t=>/string|comment/.test(t.type ?? '') ? ' '.repeat(t.string.length) : t.string).join('');
    lines.push(n===line ? code.slice(0,ch) : code);
  }
  return lines.join('\n');
}

function candidates(code) {
  const member = /([\w.]+)([.:])\s*$/.exec(code);
  if (member) {
    let path = member[1];
    const aliases = new Map();
    for (const match of code.matchAll(/\blocal\s+([\w, \t]+)\s*=\s*([\w., \t]+)/g)) {
      const values = match[2].split(',').map(v=>v.trim());
      match[1].split(',').forEach((v,i)=>aliases.set(v.trim(),values[i]));
    }
    path = aliases.get(path) ?? path;
    if (/^ctx\d*$/.test(path)) return member[2]===':' ? fields.ctxMethods : fields.ctx;
    const group = /^ctx\d*\.(paint|time|store)$/.exec(path)?.[1];
    if (group && member[2]===(group==='store'?':':'.')) return fields[group];
    return {};
  }
  if (!/[{,;]\s*$/.test(code)) return {};
  const stack = [];
  let previous, beforePrevious;
  for (const [token] of code.matchAll(/[A-Za-z_]\w*|[^\s]/g)) {
    if (token==='{') {
      let group;
      if (previous==='return') group='face';
      else if (previous==='=' && ['canvas','inputs','meta'].includes(beforePrevious)) group=beforePrevious;
      else if (stack.at(-1)==='inputs') group='input';
      stack.push(group);
    } else if (token==='}') stack.pop();
    beforePrevious=previous;
    previous=token;
  }
  return fields[stack.at(-1)] ?? {};
}

function hint(editor) {
  const pos = editor.getCursor();
  if (/string|comment/.test(editor.getTokenTypeAt(pos) ?? '')) return null;
  const line = editor.getLine(pos.line);
  const prefix = line.slice(0,pos.ch).match(/[A-Za-z_0-9]*$/)[0];
  const start = pos.ch-prefix.length;
  const group = candidates(codeBefore(editor,pos.line,start));
  const list = Object.entries(group).filter(([name])=>name.startsWith(prefix)).map(([text,description])=>({
    text,
    render(node) {
      const name = document.createElement('strong');
      name.textContent = text;
      const help = document.createElement('small');
      help.textContent = description;
      node.append(name,help);
    },
  }));
  const suffix = line.slice(pos.ch).match(/^\w*/)[0];
  return list.length ? {list,from:{line:pos.line,ch:start},to:{line:pos.line,ch:pos.ch+suffix.length}} : null;
}

export function setupEditorAssist(editor,workerURL) {
  const complete = () => editor.showHint({hint,completeSingle:false});
  editor.addKeyMap({'Ctrl-Space':complete});
  editor.on('inputRead',(_,change)=>{
    if (change.origin==='+input' && /[\w.:]$/.test(change.text.at(-1)) && !editor.state.completionActive) complete();
  });

  const validator = new Worker(workerURL);
  const message = document.getElementById('syntax-error');
  let version = 0, timer, markedLine;
  function schedule() {
    const revision = ++version;
    clearTimeout(timer);
    if (markedLine) editor.removeLineClass(markedLine,'background','lua-invalid');
    markedLine = null;
    message.textContent = '';
    timer = setTimeout(()=>validator.postMessage({op:'validate',source:editor.getValue(),revision}),250);
  }
  validator.onmessage = ({data}) => {
    if (data.revision !== version || !data.error) return;
    const match = /^clockface\.lua:(\d+):\s*([\s\S]*)$/.exec(data.error);
    message.textContent = match ? 'Line ' + match[1] + ': ' + match[2] : data.error;
    if (match) markedLine = editor.addLineClass(Math.min(Number(match[1])-1,editor.lastLine()),'background','lua-invalid');
  };
  editor.on('change',schedule);
  schedule();
}
