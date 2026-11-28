import { drawText, measureText } from './text.js';
import { lua, lauxlib, lualib, to_luastring as bytes, to_jsstring as string } from 'fengari';
import runtime from './runtime.lua';

const L = lauxlib.luaL_newstate();
lualib.luaL_openlibs(L);
let started, painting, requested;
const surfaces = [];
const resources = new Map();

function fail(status) {
  if (status !== lua.LUA_OK) throw Error(lua.lua_tojsstring(L, -1) || 'Lua execution failed');
}
function push(value) {
  if (value == null) lua.lua_pushnil(L);
  else if (typeof value === 'number') lua.lua_pushnumber(L, value);
  else if (typeof value === 'boolean') lua.lua_pushboolean(L, value);
  else if (typeof value === 'string') lua.lua_pushstring(L, bytes(value));
  else {
    lua.lua_newtable(L);
    for (const [key, item] of Object.entries(value)) {
      push(item);
      lua.lua_setfield(L, -2, bytes(key));
    }
  }
}
function read(index, depth = 0) {
  const type = lua.lua_type(L, index);
  if (type === lua.LUA_TNIL) return null;
  if (type === lua.LUA_TBOOLEAN) return lua.lua_toboolean(L, index);
  if (type === lua.LUA_TNUMBER) return lua.lua_tonumber(L, index);
  if (type === lua.LUA_TSTRING) return string(lua.lua_tostring(L, index));
  if (type !== lua.LUA_TTABLE || depth > 5) throw Error('Invalid Lua value');
  const table = Object.create(null);
  index = lua.lua_absindex(L, index);
  lua.lua_pushnil(L);
  while (lua.lua_next(L, index)) {
    table[read(-2, depth + 1)] = read(-1, depth + 1);
    lua.lua_pop(L, 1);
  }
  return table;
}
function bind(fn) {
  lua.lua_pushjsfunction(L, () => {
    try {
      const results = fn(...Array.from({length: lua.lua_gettop(L)}, (_, i) => read(i + 1)));
      if (!Array.isArray(results)) return 0;
      for (const value of results) push(value);
      return results.length;
    } catch (error) {
      return lauxlib.luaL_error(L, bytes('%s'), bytes(error.message));
    }
  });
}
function registerPaint(pen) {
  function line(x, y, endX, endY) {
    const dx = Math.abs(endX - x), dy = -Math.abs(endY - y);
    const sx = x < endX ? 1 : -1, sy = y < endY ? 1 : -1;
    let error = dx + dy;
    for (;;) {
      pen.fillRect(x, y, 1, 1);
      if (x === endX && y === endY) break;
      const twice = 2 * error;
      if (twice >= dy) { error += dy; x += sx; }
      if (twice <= dx) { error += dx; y += sy; }
    }
  }
  function circle(cx, cy, r, filled) {
    for (let y = Math.max(-r, -cy); y <= Math.min(r, pen.canvas.height - 1 - cy); y++) {
      const span = Math.floor(Math.sqrt(r*r - y*y));
      const inner = Math.abs(y) < r ? Math.floor(Math.sqrt((r-1)*(r-1) - y*y)) : -1;
      if (filled || inner < 0) pen.fillRect(cx-span, cy+y, 2*span+1, 1);
      else {
        pen.fillRect(cx-span, cy+y, span-inner, 1);
        pen.fillRect(cx+inner+1, cy+y, span-inner, 1);
      }
    }
  }
  const primitives = {
    clear: () => pen.fillRect(0, 0, pen.canvas.width, pen.canvas.height),
    pixel: (x,y) => pen.fillRect(x,y,1,1), line,
    fill_rect: (x,y,w,h) => pen.fillRect(x,y,w,h),
    rect: (x,y,w,h) => {
      if (w <= 0 || h <= 0) return;
      pen.fillRect(x,y,w,1); pen.fillRect(x,y+h-1,w,1);
      pen.fillRect(x,y,1,h); pen.fillRect(x+w-1,y,1,h);
    },
    circle: (x,y,r) => circle(x,y,r,false), fill_circle: (x,y,r) => circle(x,y,r,true),
  };

  lua.lua_newtable(L);
  for (const [name, draw] of Object.entries(primitives)) {
    bind((...args) => {
      const color = args.pop();
      if (!painting || args.length !== draw.length || !args.every(Number.isSafeInteger) || !/^#[\da-f]{6}$/i.test(color)) {
        throw Error('Invalid paint.' + name + ' call');
      }
      pen.fillStyle = color;
      draw(...args);
    });
    lua.lua_setfield(L, -2, bytes(name));
  }
  bind((id, x, y) => {
    if (!painting) throw Error('paint.image requires draw(ctx)');
    if (!resources.has(id)) throw Error('Unknown image: ' + id);
    pen.drawImage(resources.get(id), x, y);
  });
  lua.lua_setfield(L, -2, bytes('image'));
  bind((text,x,y,options) => {
    if (!painting) throw Error('paint.text requires draw(ctx)');
    drawText(pen,text,x,y,options ?? {});
  });
  lua.lua_setfield(L, -2, bytes('text'));
  bind((text,options) => measureText(text,options ?? {}));
  lua.lua_setfield(L, -2, bytes('measure_text'));
}
function configure() {
  bind((key, value) => postMessage({event:'store', key, value}));
  lua.lua_setglobal(L, bytes('persist'));
  bind(delay => {
    if (!Number.isFinite(delay) || delay < 0) throw Error('Invalid draw delay');
    requested = Math.min(requested, Date.now() + delay);
  });
  lua.lua_setglobal(L, bytes('request'));
}
onmessage = ({data}) => {
  try {
    requested = Infinity;
    if (data.op === 'load') {
      configure();
      push(data.source); lua.lua_setglobal(L, bytes('source'));
      push(data.saved); lua.lua_setglobal(L, bytes('saved'));
      fail(lauxlib.luaL_loadbuffer(L, bytes(runtime), null, bytes('@runtime')));
      fail(lua.lua_pcall(L, 0, 1, 0));
      const spec = read(-1);
      lua.lua_pop(L, 1);
      if (spec.displays > 16) throw Error('Preview supports up to 16 displays');
      lua.lua_newtable(L);
      for (let i = 0; i < spec.displays; i++) {
        const surface = new OffscreenCanvas(1, 1);
        surfaces.push(surface);
        registerPaint(surface.getContext('2d', {alpha:false}));
        lua.lua_rawseti(L, -2, i + 1);
      }
      lua.lua_setglobal(L, bytes('paints'));
      started = performance.now();
      postMessage({spec});
      return;
    }
    if (data.asset) {
      resources.get(data.asset.id)?.close();
      resources.set(data.asset.id, data.asset.bitmap);
    }
    if (data.op === 'attach') {
      postMessage({});
      return;
    }
    const ctx = data.ctx;
    const now = new Date();
    ctx.time = {hour:now.getHours(), min:now.getMinutes(), sec:now.getSeconds()};
    ctx.elapsed_ms = Math.floor(performance.now() - started);
    painting = data.op === 'draw';
    if (painting) {
      for (const surface of surfaces) {
        if (surface.width !== ctx.width) surface.width = ctx.width;
        if (surface.height !== ctx.height) surface.height = ctx.height;
      }
    }
    lua.lua_getglobal(L, bytes('dispatch'));
    push(data.op); push(ctx); push(data.id);
    fail(lua.lua_pcall(L, 3, 0, 0));
    const bitmaps = painting ? surfaces.map(surface => surface.transferToImageBitmap()) : [];
    painting = false;
    postMessage({bitmaps, requested}, bitmaps);
  } catch (error) {
    painting = false;
    lua.lua_settop(L, 0);
    postMessage({error:error.message});
  }
};
