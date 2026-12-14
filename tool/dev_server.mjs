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
let root = path.resolve(process.argv[2] || '.');
const base = root; // the folder browser stays inside the folder given on the command line
const port = parseInt(process.argv[3] || '8765', 10);
const dataDir = path.join(base, '.filmlab-dev');
const uploads = {};

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime',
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
    if (p === '/api/info') return send(200, { app: 'Fuji Recipes (dev)', host: 'dev', saveLabel: 'Save to folder', deviceLabel: 'phone', photoRoot: root, canBrowse: true });
    const inBase = (d) => d === base || d.startsWith(base + path.sep);
    if (p === '/api/folders') {
      const dir = path.resolve(url.searchParams.get('path') || root);
      if (!inBase(dir)) return send(403, 'Outside the places you can browse', 'text/plain');
      const dirs = [];
      let photos = 0;
      for (const d of await fs.readdir(dir, { withFileTypes: true })) {
        if (d.name.startsWith('.')) continue;
        if (d.isDirectory()) dirs.push({ name: d.name, path: path.join(dir, d.name) });
        else if (PHOTO.test(d.name)) photos++;
      }
      dirs.sort((a, b) => a.name.localeCompare(b.name));
      return send(200, {
        path: dir, name: dir === base ? 'Dev photos' : path.basename(dir), base: { label: 'Dev photos', path: base },
        parent: dir !== base ? path.dirname(dir) : null, dirs, photos,
        places: [{ label: 'Dev photos', path: base }], current: root,
      });
    }
    if (p === '/api/root' && req.method === 'PUT') {
      const dir = path.resolve(url.searchParams.get('path') || '');
      if (!inBase(dir)) return send(403, 'That folder cannot be used', 'text/plain');
      root = dir;
      return send(200, { rootName: path.basename(dir), photoRoot: dir });
    }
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
    if (p === '/api/thumb' && req.method === 'PUT') {
      await fs.mkdir(path.join(dataDir, 'thumbs'), { recursive: true });
      const key = Buffer.from(url.searchParams.get('path')).toString('base64url');
      await fs.writeFile(path.join(dataDir, 'thumbs', key + '.png'), await body(req));
      return send(200, { ok: true });
    }
    if (p === '/api/thumb') {
      const f = safe(url.searchParams.get('path'));
      const key = Buffer.from(url.searchParams.get('path')).toString('base64url');
      try { return send(200, await fs.readFile(path.join(dataDir, 'thumbs', key + '.png')), 'image/png'); } catch {}
      if (!/\.(jpe?g|png|webp)$/i.test(f)) return send(404, 'no thumb', 'text/plain');
      return send(200, await fs.readFile(f), TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream');
    }
    if (p === '/api/file') {
      const f = safe(url.searchParams.get('path'));
      const data = await fs.readFile(f);
      const type = TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream';
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      if (m) {
        const start = m[1] ? +m[1] : Math.max(0, data.length - +m[2]);
        const end = m[1] && m[2] ? Math.min(+m[2], data.length - 1) : data.length - 1;
        res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Content-Length': end - start + 1 });
        return res.end(data.subarray(start, end + 1));
      }
      res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': data.length });
      return res.end(data);
    }
    if (p === '/api/upload/start' && req.method === 'POST') {
      const id = Math.random().toString(36).slice(2);
      uploads[id] = path.join(dataDir, 'upload-' + id);
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(uploads[id], Buffer.alloc(0));
      return send(200, { id });
    }
    if (p === '/api/upload' && req.method === 'PUT') {
      const file = uploads[url.searchParams.get('id')];
      const fh = await fs.open(file, 'r+');
      await fh.write(await body(req), 0, undefined, +url.searchParams.get('pos'));
      await fh.close();
      return send(200, { ok: true });
    }
    if (p === '/api/upload/finish' && req.method === 'POST') {
      const id = url.searchParams.get('id');
      const outDir = path.join(root, 'Film Lab');
      await fs.mkdir(outDir, { recursive: true });
      await fs.rename(uploads[id], path.join(outDir, path.basename(url.searchParams.get('name'))));
      delete uploads[id];
      return send(200, { savedTo: outDir });
    }
    if (p === '/api/edit') {
      await fs.mkdir(path.join(dataDir, 'edits'), { recursive: true });
      const key = Buffer.from(safe(url.searchParams.get('path'))).toString('base64url');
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
    const file = path.join(editorDir, p.endsWith('/') ? decodeURIComponent(p) + 'index.html' : decodeURIComponent(p));
    if (!file.startsWith(editorDir)) return send(403, 'no', 'text/plain');
    return send(200, await fs.readFile(file), TYPES[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    send(e.code === 'ENOENT' ? 404 : 500, String(e.message), 'text/plain');
  }
}).listen(port, () => console.log(`Film Lab dev server: http://localhost:${port}/  (photos: ${root})`));
