// Development server for the Film Lab editor, without the app.
// Serves assets/editor and the same /api the app serves, over a local folder.
//
//   node tool/dev_server.mjs ~/Pictures [port]
//
// Thumbnails are the photo files themselves (fine for testing, slow for RAW).

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const editorDir = path.join(here, '..', 'assets', 'editor');
const recipeDir = path.join(here, '..', 'assets', 'recipes');
const root = path.resolve(process.argv[2] || '.');
const port = parseInt(process.argv[3] || '8765', 10);
const dataDir = path.join(root, '.filmlab-dev');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
};
const PHOTO = /\.(raf|dng|cr2|cr3|nef|nrw|arw|orf|rw2|pef|srw|heic|heif|hif|jpe?g|png|webp|tiff?|mov|mp4|m4v)$/i;

function safe(rel) {
  const p = path.resolve(root, rel || '');
  if (p !== root && !p.startsWith(root + path.sep)) throw new Error('outside root');
  return p;
}
async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}
function parseRecipe(text) {
  const m = text.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!m) return null;
  const settings = {};
  let name = 'Untitled';
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (!kv) continue;
    const v = kv[2].replace(/^"(.*)"$/, '$1');
    if (kv[1] === 'name') name = v; else settings[kv[1]] = v;
  }
  return { name, settings };
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, data, type = 'application/json') => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
  };
  try {
    const p = url.pathname;
    if (p === '/api/info') return send(200, { app: 'Fuji Recipes (dev)', host: 'dev', saveLabel: 'Save to folder', deviceLabel: 'computer' });
    if (p === '/api/list') {
      const rel = url.searchParams.get('dir') || '';
      const dir = safe(rel);
      const entries = [];
      for (const d of await fs.readdir(dir, { withFileTypes: true })) {
        if (d.name.startsWith('.')) continue;
        const relPath = path.posix.join(rel, d.name);
        if (d.isDirectory()) entries.push({ type: 'dir', name: d.name, path: relPath });
        else if (PHOTO.test(d.name)) {
          const st = await fs.stat(path.join(dir, d.name));
          entries.push({ type: 'image', name: d.name, path: relPath, size: st.size, mtime: Math.round(st.mtimeMs) });
        }
      }
      entries.sort((a, b) => (a.type === b.type ? (b.mtime || 0) - (a.mtime || 0) || a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
      return send(200, { dir: rel, rootName: path.basename(root), entries });
    }
    if (p === '/api/file' || p === '/api/thumb') {
      const f = safe(url.searchParams.get('path'));
      if (p === '/api/thumb' && !/\.(jpe?g|png|webp)$/i.test(f)) return send(404, 'no thumb', 'text/plain');
      return send(200, await fs.readFile(f), TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream');
    }
    if (p === '/api/edit') {
      await fs.mkdir(path.join(dataDir, 'edits'), { recursive: true });
      const key = Buffer.from(url.searchParams.get('path')).toString('base64url');
      const f = path.join(dataDir, 'edits', key + '.json');
      if (req.method === 'PUT') { await fs.writeFile(f, await body(req)); return send(200, { ok: true }); }
      try { return send(200, await fs.readFile(f)); } catch { return send(404, 'none', 'text/plain'); }
    }
    if (p === '/api/presets') {
      await fs.mkdir(dataDir, { recursive: true });
      const f = path.join(dataDir, 'presets.json');
      if (req.method === 'PUT') { await fs.writeFile(f, await body(req)); return send(200, { ok: true }); }
      try { return send(200, await fs.readFile(f)); } catch { return send(200, []); }
    }
    if (p === '/api/recipes') {
      const out = [];
      for (const n of await fs.readdir(recipeDir)) {
        const r = parseRecipe(await fs.readFile(path.join(recipeDir, n), 'utf8'));
        if (r) out.push(r);
      }
      return send(200, out);
    }
    if (p === '/api/progress' && req.method === 'POST') {
      console.log('progress', (await body(req)).toString());
      return send(200, { ok: true });
    }
    if (p === '/api/export' && req.method === 'POST') {
      const outDir = path.join(root, 'Film Lab');
      await fs.mkdir(outDir, { recursive: true });
      const name = path.basename(url.searchParams.get('name') || 'export.jpg');
      await fs.writeFile(path.join(outDir, name), await body(req));
      return send(200, { savedTo: outDir });
    }
    const file = path.join(editorDir, p === '/' ? 'index.html' : decodeURIComponent(p));
    if (!file.startsWith(editorDir)) return send(403, 'no', 'text/plain');
    return send(200, await fs.readFile(file), TYPES[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    send(e.code === 'ENOENT' ? 404 : 500, String(e.message), 'text/plain');
  }
}).listen(port, () => console.log(`Film Lab dev server: http://localhost:${port}/  (photos: ${root})`));
