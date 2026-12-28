'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const TYPES = new Set(['js', 'css', 'png', 'svg', 'webmanifest']);
const PRIVATE = /^(?:api|auth|oauth2?|login|logout|sign[-_]?in|sign[-_]?out|callback|session|user(?:s)?|private|data|sw)$/i;
const SLOT = '/* __SHISHI_MANIFEST__ */ null';

function listPublic(root, names = []) {
  const found = [];
  for (const entry of fs.readdirSync(path.join(root, ...names), {withFileTypes: true})) {
    if (entry.name.startsWith('.') || entry.isSymbolicLink() ||
        PRIVATE.test(entry.name.split('.')[0])) continue;
    const segments = [...names, entry.name];
    if (entry.isDirectory()) {
      found.push(...listPublic(root, segments));
    } else if (entry.isFile()) {
      const type = path.extname(entry.name).slice(1).toLowerCase();
      if (!TYPES.has(type)) continue;
      const url = '/' + segments.map(encodeURIComponent).join('/');
      found.push([url, type, path.join(root, ...segments)]);
    }
  }
  return found;
}

function digest(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function generate(directory) {
  const publicDir = path.resolve(directory, 'public');
  const template = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
  const files = listPublic(publicDir).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  files.unshift(['/', 'html', path.resolve(directory, 'ui', 'index.html')]);
  const hashes = files.map(([url, type, file]) => [url, type, digest(fs.readFileSync(file))]);
  const manifest = {
    revision: digest(JSON.stringify([digest(template), hashes])),
    assets: hashes.map(([url, type]) => [url, type]),
  };
  if (!template.includes(SLOT)) throw new Error('sw.js 清单占位符缺失');
  const source = template.replace(SLOT, () => JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(publicDir, 'sw.js'), source, {encoding:'utf8'});
  return manifest;
}

module.exports = {generate};
if (require.main === module) {
  if (process.argv.length !== 3) throw new Error('用法：node generate.cjs <部署目录>');
  const {revision, assets} = generate(process.argv[2]);
  process.stdout.write('拾时离线清单 ' + revision.slice(0, 12) + '，共 ' + assets.length + ' 项\n');
}
