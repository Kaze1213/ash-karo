/* Local preview server. Run with node scripts/preview-server.cjs. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const types = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.svg':'image/svg+xml', '.woff2':'font/woff2' };
http.createServer((req,res) => {
  if (new URL(req.url,'http://localhost').pathname === '/api/catalogue') {
    require('../api/catalogue.js')(req,res); return;
  }
  let name;
  try { name = decodeURIComponent(new URL(req.url,'http://localhost').pathname); }
  catch { res.writeHead(400).end(); return; }
  if (name.endsWith('/')) name += 'index.html';
  const file = path.resolve(root, '.'+name);
  if (!file.startsWith(root+path.sep)) { res.writeHead(404).end(); return; }
  fs.readFile(file,(error,data) => {
    if (error) { res.writeHead(404).end(); return; }
    res.writeHead(200,{'Content-Type':types[path.extname(file)] || 'application/octet-stream'}); res.end(data);
  });
}).listen(4173,'127.0.0.1',() => console.log('ASH preview http://127.0.0.1:4173'));
