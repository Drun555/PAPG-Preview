const fonts = new Map();
for (const [id, {width, height, codes, bitmap}] of Object.entries(BITMAP_FONTS)) {
  const offsets = new Map(codes.map((code,i) => [code, i * height]));
  fonts.set(id, {width, height, offsets, rows:atob(bitmap)});
}

function layout(text, options) {
  if (typeof text !== 'string') throw Error('Expected a text string');
  const font = fonts.get(options.font ?? 'fixed-5x7');
  if (!font) throw Error('Unknown bitmap font');
  const scale = options.scale ?? 1;
  if (!Number.isSafeInteger(scale) || scale < 1) throw Error('Expected a positive integer scale');
  const lines = text.replace(/\r\n/g,'\n').split('\n');
  const columns = lines.reduce((max,line) => Math.max(max,Array.from(line).length),0);
  return {font,scale,lines,width:columns*font.width*scale,height:lines.length*font.height*scale};
}

export function measureText(text, options = {}) {
  const {width,height} = layout(text,options);
  return [width,height];
}

export function drawText(pen, text, x, y, options = {}) {
  const {font,scale,lines,width,height} = layout(text,options);
  const color = options.color ?? '#FFFFFF';
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw Error('Expected integer text coordinates');
  if (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)) throw Error('Invalid text color');
  const anchor = options.anchor ?? 'top-left';
  if (anchor === 'center') {
    x -= Math.floor(width/2);
    y -= Math.floor(height/2);
  } else if (anchor !== 'top-left') throw Error('Unknown text anchor');
  pen.fillStyle = color;
  for (const line of lines) {
    let left = x;
    for (const ch of line) {
      const offset = font.offsets.get(ch.codePointAt(0)) ?? font.offsets.get(63);
      for (let row=0; row<font.height; row++) {
        const bits = font.rows.charCodeAt(offset+row);
        for (let col=0; col<font.width; col++) {
          if (bits & (128 >> col)) pen.fillRect(left+col*scale,y+row*scale,scale,scale);
        }
      }
      left += font.width*scale;
    }
    y += font.height*scale;
  }
}
