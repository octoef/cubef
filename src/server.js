import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from './db.js';
import { registerRoutes } from './routes.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export async function createServer() {
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });

  app.decorate('db', getDb());
  registerRoutes(app);

  const publicDir = resolve(__dirname, '..', 'public');
  await app.register(fastifyStatic, {
    root: publicDir,
    prefix: '/',
    setHeaders: (res) => res.setHeader('Cache-Control', 'no-store'),
  });

  return app;
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('src/server.js');
if (isMain) {
  const app = await createServer();
  const port = parseInt(process.env.PORT ?? '4001', 10);
  const host = process.env.HOST ?? '0.0.0.0';
  await app.listen({ port, host });
  console.log(`cubef listening on http://${host}:${port}`);
}
