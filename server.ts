import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Request, Response } from 'express';
import { createApiApp } from './server/app.ts';
import { getServerConfig } from './server/config.ts';
import { closeRuntimeDbPool } from './server/db/client.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer(): Promise<void> {
  const config = getServerConfig();
  const app = createApiApp();

  if (config.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.resolve(distDir, 'index.html');

    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir, { index: false }));
    }

    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api')) {
        res.status(404).json({ ok: false, error: 'Endpoint not found.' });
        return;
      }
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).send('Application build not available.');
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(
      `[server] Personal Command Center listening on http://0.0.0.0:${config.port} (${config.nodeEnv})`,
    );
  });

  const shutdown = async () => {
    server.close(async () => {
      await closeRuntimeDbPool();
      process.exit(0);
    });
  };

  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });
}

void startServer();
