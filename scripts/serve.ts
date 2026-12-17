// Serves the repository for the demo page. Browsers load ES modules only over HTTP, not from files.
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve('.');
const port = Number(process.argv[2] ?? 5180);
const types: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wgsl': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg',
};

const server = http.createServer(async (req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]!);
  const file = normalize(join(root, path === '/' ? 'demo/glass.html' : path));
  // Only files inside the repository.
  if (!file.startsWith(root)) {
    res.statusCode = 403;
    res.end();
    return;
  }
  try {
    const body = await readFile(file);
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end('Not found');
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Demo on http://127.0.0.1:${port}/`));
