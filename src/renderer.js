// Browser adapter for Engine's pixel-buffer ABI. All rasterization runs in Rust.
const wasm = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(WASM_BASE64), c => c.charCodeAt(0)))).exports;
const images = new Map();
const fonts = new Map([['fixed-5x7',0], ['fixed-bold-6x13',1], ['spleen-8x16',2]]);
const encoder = new TextEncoder();

function upload(bytes) {
  const ptr = wasm.scratch(bytes.length);
  new Uint8Array(wasm.memory.buffer,ptr,bytes.length).set(bytes);
}

function color(value) {
  if (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)) throw Error('Expected a #RRGGBB color');
  return parseInt(value.slice(1),16);
}

function integer(value) {
  if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) {
    throw Error('Expected a signed 32-bit pixel coordinate');
  }
  return value;
}

function prepareText(text,options) {
  if (typeof text !== 'string') throw Error('Expected a text string');
  const font = fonts.get(options.font ?? 'fixed-5x7');
  if (font === undefined) throw Error('Unknown bitmap font');
  const scale = options.scale ?? 1;
  if (!Number.isInteger(scale) || scale < 1 || scale > 0xffffffff) throw Error('Expected a positive integer scale');
  upload(encoder.encode(text));
  return [font,scale];
}

export function attachImage(name,bitmap) {
  try {
    const staging = new OffscreenCanvas(bitmap.width,bitmap.height);
    const ctx = staging.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0);
    upload(ctx.getImageData(0,0,bitmap.width,bitmap.height).data);
    const index = images.get(name) ?? images.size;
    wasm.register_image(index,bitmap.width,bitmap.height);
    images.set(name,index);
  } finally { bitmap.close(); }
}

const inlineImage = Symbol('inline image');
let lastBase64;
async function drawBase64(encoded, draw) {
  if (encoded !== lastBase64) {
    if (encoded.length > 8 * 1024 * 1024) throw Error('Image too large');
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes]));
    attachImage(inlineImage, bitmap);
    lastBase64 = encoded;
  }
  draw(images.get(inlineImage));
}

export class Display {
  constructor(index) {
    this.index = index;
    this.output = new OffscreenCanvas(1,1);
    this.presenter = this.output.getContext('2d',{alpha:false});
  }
  begin(width,height) {
    if (this.output.width !== width) this.output.width = width;
    if (this.output.height !== height) this.output.height = height;
    wasm.begin_frame(this.index,width,height);
  }
  finish() {
    const {width,height} = this.output;
    const data = new Uint8ClampedArray(wasm.memory.buffer,wasm.pixels(this.index),width*height*4);
    this.presenter.putImageData(new ImageData(data,width,height),0,0);
    return this.output.transferToImageBitmap();
  }
  paintFunctions() {
    const commands = {};
    for (const [name,arity] of Object.entries({clear:0,pixel:2,line:4,rect:4,fill_rect:4,circle:3,fill_circle:3})) {
      commands[name] = (...args) => {
        if (args.length !== arity+1) throw Error('Invalid paint.' + name + ' call');
        const rgb = color(args.pop());
        wasm[name](this.index,...args.map(integer),rgb);
      };
    }
    commands.image = (name,x,y,width,height) => {
      const left = integer(x), top = integer(y);
      let draw;
      if (width == null && height == null) {
        draw = id => wasm.image(this.index,id,left,top);
      } else {
        const w = integer(width), h = integer(height);
        if (w <= 0 || h <= 0) throw Error('Image size requires positive width and height');
        draw = id => wasm.image_cover(this.index,id,left,top,w,h);
      }
      if (typeof name?.base64 === 'string') return drawBase64(name.base64, draw);
      if (!images.has(name)) throw Error('Unknown image: ' + name);
      draw(images.get(name));
    };
    commands.text = (text,x,y,options) => {
      options ??= {};
      const [font,scale] = prepareText(text,options);
      const anchor = options.anchor ?? 'top-left';
      if (anchor !== 'center' && anchor !== 'top-left') throw Error('Unknown text anchor');
      wasm.text(this.index,integer(x),integer(y),font,scale,color(options.color ?? '#FFFFFF'),anchor === 'center');
    };
    commands.measure_text = (text,options) => {
      const ptr = wasm.measure_text(...prepareText(text,options ?? {}));
      const result = new DataView(wasm.memory.buffer,ptr,16);
      return [result.getFloat64(0,true),result.getFloat64(8,true)];
    };
    return commands;
  }
}
