import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

async function startPermanentLocalServer() {
  const server = await createServer({
    root: projectRoot,
    configFile: path.join(projectRoot, 'vite.config.ts'),
    server: {
      host: true,
      port: 5173,
      strictPort: true,
    },
  });

  await server.listen();
  console.log(
    `[${new Date().toISOString()}] PARA local server listening on http://localhost:5173/`
  );

  const shutdown = async (signal) => {
    console.log(`[${new Date().toISOString()}] Received ${signal}, closing server...`);
    try {
      await server.close();
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

startPermanentLocalServer().catch((err) => {
  console.error('[PARA local server fatal]', err);
  process.exit(1);
});
