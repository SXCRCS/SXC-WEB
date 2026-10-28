import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const filePath = path.join(__dirname, '../src/assets/settings/3d.json');

/** 将逐格 [x,y,x,y] 合并为与 stock 相同的矩形范围 [x0,y0,x2,y2] */
function mergeRanges(ranges) {
  const set = new Set();
  for (const [x0, y0, x2, y2] of ranges) {
    for (let x = x0; x <= x2; x++) {
      for (let y = y0; y <= y2; y++) {
        set.add(`${x},${y}`);
      }
    }
  }
  const has = (x, y) => set.has(`${x},${y}`);
  const result = [];
  while (set.size) {
    const [x0, y0] = [...set]
      .map((key) => key.split(',').map(Number))
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])[0];
    let y2 = y0;
    while (has(x0, y2 + 1)) {
      y2++;
    }
    let x2 = x0;
    outer: while (true) {
      for (let y = y0; y <= y2; y++) {
        if (!has(x2 + 1, y)) {
          break outer;
        }
      }
      x2++;
    }
    result.push([x0, y0, x2, y2]);
    for (let x = x0; x <= x2; x++) {
      for (let y = y0; y <= y2; y++) {
        set.delete(`${x},${y}`);
      }
    }
  }
  return result.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
}

const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
const scope = data[0];
const before = scope.track.map((layer) => layer.length);
scope.track = scope.track.map(mergeRanges);
const after = scope.track.map((layer) => layer.length);
fs.writeFileSync(filePath, `${JSON.stringify(data)}\n`, 'utf8');
console.log(`track ranges: ${before.join('/')} -> ${after.join('/')}`);
