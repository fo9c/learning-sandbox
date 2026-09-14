import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { APP_ROOT, PUBLIC_ROOT, ensureLayout } from './src/paths.mjs';
import { createStores } from './src/store.mjs';
import { createApp } from './src/app.mjs';

await ensureLayout();
const stores = createStores();
const app = createApp(stores);
const host = process.env.CAVALIER_HOST || '127.0.0.1';
const requestedPort = Number(process.env.CAVALIER_PORT || 3210);

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon'
};

const server = createServer(async (req, res) => {
  try {
    if (req.url?.startsWith('/api/')) return await app.route(req, res);
    const urlPath = decodeURIComponent(new URL(req.url || '/', `http://${host}`).pathname);
    const rel = urlPath === '/' ? 'index.html' : normalize(urlPath).replace(/^[/\\]+/, '');
    const target = join(PUBLIC_ROOT, rel);
    if (!target.startsWith(PUBLIC_ROOT)) throw Object.assign(new Error('路径越界'), { status: 403 });
    let file = target;
    try { if ((await stat(file)).isDirectory()) file = join(file, 'index.html'); }
    catch { file = join(PUBLIC_ROOT, 'index.html'); }
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch (error) {
    res.writeHead(error.status || 500, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: error.message || '服务器错误' }));
  }
});

server.listen(requestedPort, host, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : requestedPort;
  console.log(`CavalierClaw Portable 已启动: http://${host}:${port}`);
  console.log(`数据目录: ${join(APP_ROOT, 'data')}`);
});

const shutdown = async () => {
  await app.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
