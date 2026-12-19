/* Tiny dependency-free static server for local previews and tests.
   Usage: node scripts/serve.mjs [--dir=dist] [--port=4180] */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? 'true']; }));
const root = path.resolve(args.dir || 'dist');
const port = Number(args.port || process.env.PORT || 4180);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8'
};
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    let file = path.join(root, rel);
    if (!file.startsWith(root)) { res.writeHead(403); res.end('Forbidden'); return; }
    let s;
    try { s = await stat(file); } catch { s = null; }
    if (s && s.isDirectory()) { file = path.join(file, 'index.html'); try { s = await stat(file); } catch { s = null; } }
    if (!s) {
      try { file = path.join(root, '404.html'); s = await stat(file); res.statusCode = 404; } catch { res.writeHead(404); res.end('Not found'); return; }
    }
    const data = await readFile(file);
    res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(data);
  } catch (err) {
    res.writeHead(500); res.end('Server error: ' + (err.message || 'unknown'));
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Serving ${root} at http://localhost:${port}/`));
