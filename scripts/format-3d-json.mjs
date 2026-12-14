import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const filePath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(__dirname, '../src/assets/settings/3d.json');

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isNumericTuple(v) {
  return Array.isArray(v) && v.length > 0 && v.every((n) => typeof n === 'number');
}

function stringifyInline(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stringifyInline).join(', ')}]`;
  }
  if (isPlainObject(value)) {
    const parts = Object.keys(value).map((key) => `"${key}": ${stringifyInline(value[key])}`);
    return `{ ${parts.join(', ')} }`;
  }
  return JSON.stringify(value);
}

function formatValue(value, indent, key) {
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (isNumericTuple(value)) {
      return `[${value.join(', ')}]`;
    }
    if (key === 'charging' && value.every((layer) => Array.isArray(layer) && layer.every(isNumericTuple))) {
      const inner = value.map((layer) => `${' '.repeat(indent + 2)}${stringifyInline(layer)}`).join(',\n');
      return `[\n${inner}\n${' '.repeat(indent)}]`;
    }
    if ((key === 'device' || key === 'infra') && value.every((item) => isPlainObject(item))) {
      const inner = value.map((item) => `${' '.repeat(indent + 2)}${stringifyInline(item)}`).join(',\n');
      return `[\n${inner}\n${' '.repeat(indent)}]`;
    }
    const inner = value
      .map((item) => `${' '.repeat(indent + 2)}${formatValue(item, indent + 2)}`)
      .join(',\n');
    return `[\n${inner}\n${' '.repeat(indent)}]`;
  }

  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length === 0) return '{}';
    const inner = keys
      .map((k) => {
        const formatted = formatValue(value[k], indent + 2, k);
        return `${' '.repeat(indent + 2)}"${k}": ${formatted}`;
      })
      .join(',\n');
    return `{\n${inner}\n${' '.repeat(indent)}}`;
  }

  return JSON.stringify(value);
}

const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
const formatted = formatValue(data, 0);
fs.writeFileSync(filePath, `${formatted}\n`, 'utf8');

console.log(`Formatted ${filePath}`);
console.log(`Lines: ${formatted.split('\n').length}`);
