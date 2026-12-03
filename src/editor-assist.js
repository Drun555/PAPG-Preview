import 'codemirror/addon/hint/show-hint.js';

const fields = {
  face: {
    meta:'Watch face metadata.', draw:'function(ctx, ...) — render a frame.',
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
    paint:'Pixel drawing commands.',time:'Local calendar date, time and Unix timestamp for this frame.',store:'Persistent instance data.',
    inputs:'Current control values by ID.',elapsed_ms:'Milliseconds since initialization.',
    frame_count:'Number of completed frames.',getData:'getData("home_assistant", entityId, fallback, cacheSeconds)',
    http:'Background HTTP requests.',
  },
  http: {
    request:'request({url, method, headers, body}) — send once and read with handle:result().',
    poll:'poll({url, method, headers, body}, cacheSeconds) — read a cached GET or HEAD response.',
  },
  ctxMethods: {request_draw:'request_draw(delay_ms) — schedule one frame.'},
  store: {get:'get(key, fallback) — read a saved value.',set:'set(key, value) — save a value or delete with nil.'},
  time: {hour:'Hour (0–23).',min:'Minute (0–59).',sec:'Second (0–59).'},
  paint: {
    clear:'clear(color)', pixel:'pixel(x, y, color)',line:'line(x1, y1, x2, y2, color)',
    rect:'rect(x, y, width, height, color)',fill_rect:'fill_rect(x, y, width, height, color)',
    circle:'circle(cx, cy, radius, color)',fill_circle:'fill_circle(cx, cy, radius, color)',
    image:'image(resource, x, y [, width, height])',text:'text(value, x, y, options)',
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
    const group = /^ctx\d*\.(paint|time|store|http)$/.exec(path)?.[1];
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

function setupHover(editor) {
  const wrapper = editor.getWrapperElement();
  const tip = document.createElement('div');
  tip.className = 'lua-hover';
  tip.setAttribute('role','tooltip');
  let timer;
  function hide() {
    clearTimeout(timer);
    tip.remove();
  }
  wrapper.addEventListener('mousemove', event => {
    hide();
    if (event.buttons || !event.target.closest('.CodeMirror-line') || editor.state.completionActive) return;
    const {clientX:x,clientY:y} = event;
    timer = setTimeout(() => {
      const {line,ch} = editor.coordsChar({left:x,top:y},'window');
      const source = editor.getLine(line);
      // coordsChar returns the nearest caret. Check the glyph on either side.
      for (const index of [ch,ch-1]) {
        if (index < 0 || index >= source.length || !/\w/.test(source[index])) continue;
        const box = editor.charCoords({line,ch:index},'window');
        if (x < box.left || x >= box.right || y < box.top || y >= box.bottom) continue;
        if (/string|comment/.test(editor.getTokenTypeAt({line,ch:index+1}) ?? '')) return;
        const start = index - source.slice(0,index).match(/\w*$/)[0].length;
        const name = source.slice(start).match(/^\w+/)[0];
        const group = candidates(codeBefore(editor,line,start));
        if (!Object.hasOwn(group,name)) return;
        const title = document.createElement('strong');
        title.textContent = name;
        tip.replaceChildren(title,document.createTextNode(group[name]));
        document.body.append(tip);
        tip.style.left = Math.max(4,Math.min(x,innerWidth-tip.offsetWidth-4)) + 'px';
        tip.style.top = (box.bottom+6+tip.offsetHeight <= innerHeight ? box.bottom+6 : Math.max(4,box.top-tip.offsetHeight-6)) + 'px';
        return;
      }
    },250);
  });
  wrapper.addEventListener('mouseleave',hide);
  wrapper.addEventListener('mousedown',hide);
  window.addEventListener('scroll',hide,true);
  window.addEventListener('blur',hide);
  editor.on('change',hide);
}
export function setupEditorAssist(editor,workerURL,message) {
  setupHover(editor);
  const complete = () => editor.showHint({hint,completeSingle:false});
  editor.addKeyMap({'Ctrl-Space':complete});
  editor.on('inputRead',(_,change)=>{
    if (change.origin==='+input' && /[\w.:]$/.test(change.text.at(-1)) && !editor.state.completionActive) complete();
  });

  const validator = new Worker(workerURL);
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
