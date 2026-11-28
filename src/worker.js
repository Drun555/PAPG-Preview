import { Display, attachImage } from './renderer.js';
import { lua, lauxlib, lualib, to_luastring as bytes, to_jsstring as string } from 'fengari';
import runtime from '../../Engine/src/runtime.lua';

const L = lauxlib.luaL_newstate();
lualib.luaL_openlibs(L);
let started, painting, requested;
const surfaces = [];
let deferred;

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
function registerPaint(display) {
  lua.lua_newtable(L);
  for (const [name,fn] of Object.entries(display.paintFunctions())) {
    bind((...args) => {
      if (!painting && name !== 'measure_text') throw Error('paint.' + name + ' requires draw(ctx)');
      if (name === 'image' && typeof args[0]?.base64 === 'string') deferred ??= [];
      if (deferred && name !== 'measure_text') {
        deferred.push(() => fn(...args));
        return;
      }
      return fn(...args);
    });
    lua.lua_setfield(L,-2,bytes(name));
  }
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
onmessage = async ({data}) => {
  try {
    if (data.op === 'validate') {
      const source = bytes(data.source);
      const status = lauxlib.luaL_loadbufferx(L,source,source.length,bytes('@clockface.lua'),bytes('t'));
      const error = status === lua.LUA_OK ? null : lua.lua_tojsstring(L,-1);
      lua.lua_pop(L,1);
      postMessage({revision:data.revision,error});
      return;
    }
    deferred = null;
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
        const surface = new Display(i);
        surfaces.push(surface);
        registerPaint(surface);
        lua.lua_rawseti(L, -2, i + 1);
      }
      lua.lua_setglobal(L, bytes('paints'));
      started = performance.now();
      postMessage({spec});
      return;
    }
    if (data.asset) {
      attachImage(data.asset.id,data.asset.bitmap);
    }
    if (data.op === 'attach') {
      postMessage({});
      return;
    }
    const ctx = data.ctx;
    const now = new Date();
    ctx.time = {
      hour:now.getHours(), min:now.getMinutes(), sec:now.getSeconds(),
      year:now.getFullYear(), month:now.getMonth()+1, day:now.getDate(),
      timestamp:Math.floor(now.getTime()/1000),
    };
    ctx.elapsed_ms = Math.floor(performance.now() - started);
    painting = data.op === 'draw';
    if (painting) {
      for (const surface of surfaces) surface.begin(ctx.width,ctx.height);
    }
    lua.lua_getglobal(L, bytes('dispatch'));
    push(data.op); push(ctx); push(data.id);
    fail(lua.lua_pcall(L, 3, 0, 0));
    if (deferred) for (const paint of deferred) await paint();
    const bitmaps = painting ? surfaces.map(surface => surface.finish()) : [];
    painting = false;
    postMessage({bitmaps, requested}, bitmaps);
  } catch (error) {
    painting = false;
    lua.lua_settop(L, 0);
    postMessage({error:error.message});
  }
};
