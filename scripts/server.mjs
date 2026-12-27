// Runs the built worker on Node with a local SQLite file, for development and
// self-hosting. Hosted Docklets runs dist/worker.js directly and skips this file.
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDatabase } from './local-db.mjs';

const PREFIX = '/hunt';
const MAX_BYTES = 256 * 1024;

export function createHuntServer(worker, env) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (!url.pathname.startsWith(PREFIX + '/')) return res.writeHead(302, { location: PREFIX + '/' }).end();
      url.pathname = url.pathname.slice(PREFIX.length);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BYTES) return res.writeHead(413, { connection: 'close' }).end();
        chunks.push(chunk);
      }
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
      const reply = await worker.fetch(new Request(url, { method: req.method, headers: req.headers, body }), env);
      res.writeHead(reply.status, Object.fromEntries(reply.headers));
      res.end(Buffer.from(await reply.arrayBuffer()));
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch { /* .env is optional */ }
  const path = process.env.DB_PATH || fileURLToPath(new URL('../data/local.db', import.meta.url));
  mkdirSync(dirname(path), { recursive: true });
  const { default: worker } = await import('../dist/worker.js');
  const DB = openDatabase(path);
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT) || 4173;
  const server = createHuntServer(worker, { ...process.env, DB });
  server.listen(port, host, () => console.log('Qwiddle is running at http://localhost:' + port + PREFIX + '/'));
  const stop = () => server.close(() => { DB.close(); process.exit(0); });
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
