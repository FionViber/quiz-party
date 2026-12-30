// All raster sizes and both ICO files are derived from the same checked-in SVG.
import fs from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const root = new URL('../', import.meta.url);
const source = fs.readFileSync(new URL('assets/icons/quiz-party.svg', root));
const write = (file, data) => fs.writeFileSync(new URL(file, root), data);
const png = width => new Resvg(source, {
  fitTo: { mode: 'width', value: width }, font: { loadSystemFonts: false }
}).render().asPng();

// ICO uses little-endian directory entries with a zero byte for 256 px.
function ico(sizes) {
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  const frames = sizes.map((size, i) => {
    const frame = png(size);
    const entry = 6 + 16 * i;
    header[entry] = header[entry + 1] = size === 256 ? 0 : size;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(frame.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += frame.length;
    return frame;
  });
  return Buffer.concat([header, ...frames]);
}

write('desktop/icon.ico', ico([16, 20, 24, 32, 40, 48, 64, 96, 128, 256]));
write('favicon.ico', ico([16, 32, 48]));
write('assets/icons/apple-touch-icon.png', png(180));
for (const size of [192, 512]) write(`assets/icons/icon-${size}.png`, png(size));
