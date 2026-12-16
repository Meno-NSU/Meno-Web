import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { readFileSync, watchFile } from 'node:fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const PORT = parseInt(process.env.PORT || '9012', 10);
const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:9006';

const app = express();

// ── API Proxy ────────────────────────────────────────────────
// Forward /v1/* to the backend. Runs BEFORE the static middleware
// so that API routes are never accidentally served as files.
app.use(
    createProxyMiddleware({
        pathFilter: '/v1',
        target: BACKEND_URL,
        changeOrigin: true,
        // Log proxy errors so they are visible in pm2 logs
        on: {
            error: (err, _req, res) => {
                console.error(`[proxy] ${err.message}`);
                if (!res.headersSent) {
                    res.status(502).json({ error: 'Backend unavailable' });
                }
            },
            proxyReq: (proxyReq, req) => {
                console.log(`[proxy] ${req.method} ${req.originalUrl} -> ${BACKEND_URL}${req.originalUrl}`);
            },
        },
    }),
);

// Read the small SPA shell once, independently of request volume. Watch the
// path (not the inode) because deployments can replace the entire directory.
const dist = join(__dirname, 'dist');
const indexPath = join(dist, 'index.html');
let shell;
function refreshShell() {
    try {
        const html = readFileSync(indexPath, 'utf8');
        if (html.trim()) shell = html;
    } catch (error) {
        // Keep the last working shell during a non-atomic rebuild.
        console.warn('Cannot refresh the SPA shell:', error.code);
    }
}
watchFile(indexPath, { persistent: false, interval: 500 }, refreshShell);
refreshShell();

function serveShell(_req, res) {
    if (!shell) return res.sendStatus(503);
    res.set('Cache-Control', 'public, max-age=0').type('html').send(shell);
}

app.get(['/', '/index.html'], serveShell);
app.use(express.static(dist, { index: false }));
app.get('{*path}', serveShell);

// ── Start ────────────────────────────────────────────────────
const HOST = process.env.HOST || '127.0.0.1';

app.listen(PORT, HOST, () => {
    console.log(`✅ Meno-Web server listening on http://${HOST}:${PORT}`);
    console.log(`   Proxying /v1/* → ${BACKEND_URL}`);
});
