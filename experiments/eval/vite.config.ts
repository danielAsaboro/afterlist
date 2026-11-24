// Eval server: the app's own source + private photos and labels in $EVAL_DATA (default ../hackathon/eval-data,
// outside the repo; never commit them), on localhost only.
//   npx vite --config experiments/eval/vite.config.ts
//   /label?set=<name>                      labelling page (lives in ../hackathon/label)
//   /experiments/eval/run.html?set=<name>  runs the real pipeline in Chrome, caches raw output
//   GET/PUT /data/<set>/...                files under $EVAL_DATA/<set> (PUT: .json only)
// The labelling page is private ($EVAL_LABEL, default ../hackathon/label/index.html).
import { defineConfig } from 'vite';
import fs from 'node:fs';
import { join, normalize, resolve } from 'node:path';

const APP = resolve(import.meta.dirname, '../..');
const HACK = resolve(APP, '../hackathon');
const DATA = resolve(process.env.EVAL_DATA ?? join(HACK, 'eval-data'));
const LABEL = resolve(process.env.EVAL_LABEL ?? join(HACK, 'label/index.html'));
fs.mkdirSync(DATA, { recursive: true });
const TYPES: Record<string, string> = { '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.html': 'text/html' };

export default defineConfig({
  root: APP,
  server: { host: '127.0.0.1', port: 5175, strictPort: true, fs: { allow: [APP, DATA] } },
  plugins: [{
    name: 'eval-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? '').split('?')[0]);
        if (url === '/label' || url === '/label/') {
          if (!fs.existsSync(LABEL)) { res.statusCode = 404; return res.end('No labelling page at ' + LABEL); }
          res.setHeader('content-type', 'text/html; charset=utf-8');
          res.setHeader('cache-control', 'no-store');
          return res.end(fs.readFileSync(LABEL));
        }
        if (url === '/data' || url === '/data/') {
          res.setHeader('content-type', 'application/json');
          return res.end(JSON.stringify(fs.readdirSync(DATA).filter((d) => fs.existsSync(join(DATA, d, 'photos.json')))));
        }
        if (!url.startsWith('/data/')) return next();
        const p = normalize(join(DATA, url.slice(6)));
        if (!p.startsWith(DATA + '/')) { res.statusCode = 403; return res.end(); }
        if (req.method === 'PUT') {
          if (!p.endsWith('.json')) { res.statusCode = 403; return res.end(); }
          const chunks: Buffer[] = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf8');
            try { JSON.parse(body); } catch { res.statusCode = 400; return res.end('not json'); }
            fs.mkdirSync(join(p, '..'), { recursive: true });
            fs.writeFileSync(p + '.tmp', body);
            fs.renameSync(p + '.tmp', p);
            res.end('ok');
          });
          return;
        }
        if (!fs.existsSync(p) || !fs.statSync(p).isFile()) { res.statusCode = 404; return res.end(); }
        res.setHeader('content-type', TYPES[p.slice(p.lastIndexOf('.')).toLowerCase()] ?? 'application/octet-stream');
        res.setHeader('cache-control', 'no-store');
        fs.createReadStream(p).pipe(res);
      });
    },
  }],
});
