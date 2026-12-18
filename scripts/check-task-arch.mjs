import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = [
  path.join(root, 'src/app/routes/device/device-core'),
  path.join(root, 'src/app/routes/device/task-center')
];

function walkTs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, out);
    else if (entry.isFile() && full.endsWith('.ts')) out.push(full);
  }
  return out;
}

const importRe = /^\s*import\s+(?:type\s+)?[\s\S]*?\sfrom\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm;
const violations = [];

for (const baseDir of targets) {
  for (const file of walkTs(baseDir)) {
    const rel = path.relative(root, file).replace(/\\/g, '/');
    const code = fs.readFileSync(file, 'utf8');
    let match;
    while ((match = importRe.exec(code)) !== null) {
      const spec = match[1] || match[2];
      if (!spec) continue;

      // Resolve relative specifiers for unambiguous layer checking
      let resolvedRel = spec;
      if (spec.startsWith('.')) {
        resolvedRel = path.relative(root, path.resolve(path.dirname(file), spec)).replace(/\\/g, '/');
      }

      // Rule 4: Zero Three.js / WebGL monitor canvas dependency in task-center or device-core
      if (
        spec === 'three' ||
        spec.startsWith('three/') ||
        resolvedRel.includes('monitor.canvas') ||
        resolvedRel.includes('monitor.plan3d')
      ) {
        violations.push(`[No-ThreeJS] ${rel} imports '${spec}'`);
      }

      // Rule 1: task-center/models must stay pure TS (no Angular, api, stores, ui, pages, device-core)
      if (rel.includes('task-center/models/')) {
        if (
          spec.startsWith('@angular/') ||
          resolvedRel.includes('/api/') ||
          resolvedRel.includes('/stores/') ||
          resolvedRel.includes('/ui/') ||
          resolvedRel.includes('/pages/') ||
          resolvedRel.includes('device-core')
        ) {
          violations.push(`[Pure-Models] ${rel} imports '${spec}'`);
        }
      }

      // Rule 2: task-center/ui must not inject or import api/ or stores/
      if (rel.includes('task-center/ui/')) {
        if (resolvedRel.includes('task-center/api/') || resolvedRel.includes('task-center/stores/')) {
          violations.push(`[Pure-UI] ${rel} imports '${spec}'`);
        }
      }

      // Rule 3: task-center/pages must not bypass stores to import api/, HttpClient, or HttpService
      if (rel.includes('task-center/pages/')) {
        if (
          resolvedRel.includes('task-center/api/') ||
          spec === '@angular/common/http' ||
          spec.includes('http.service')
        ) {
          violations.push(`[Thin-Page] ${rel} imports '${spec}'`);
        }
      }
    }
  }
}

if (violations.length) {
  console.error('Architecture boundary violations found:');
  for (const v of violations) console.error('  -', v);
  process.exit(1);
}

console.log('Architecture check passed: 0 violations across device-core and task-center.');
