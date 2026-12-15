import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/** Dev-only endpoint: the game POSTs each jump's debug log, saved as logs/run-<time>.json. */
function runLogWriter(): Plugin {
  return {
    name: 'run-log-writer',
    configureServer(server) {
      server.middlewares.use('/__runlog', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          try {
            const body = Buffer.concat(chunks).toString('utf8');
            const log = JSON.parse(body) as { started?: string };
            const dir = path.resolve(__dirname, 'logs');
            fs.mkdirSync(dir, { recursive: true });
            const stamp = (log.started ?? new Date().toISOString()).replace(/[:.]/g, '-');
            const file = path.join(dir, `run-${stamp}.json`);
            fs.writeFileSync(file, body);
            res.end(path.basename(file));
          } catch (e) {
            res.statusCode = 400;
            res.end(String(e));
          }
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  server: { port: 5190, watch: { ignored: ['**/logs/**'] } },
  plugins: [runLogWriter()],
});
