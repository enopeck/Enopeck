import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const APKS_DIR = path.resolve(__dirname, 'public', 'apks');
const DATA_DIR = path.resolve(__dirname, 'data');
const META_FILE = path.resolve(DATA_DIR, 'apps-meta.json');

const KNOWN_SLOTS = [
  'looma-notes',
  'clipdock',
  'pixelpress',
  'pulsebeat',
  'quickdrop',
  'finledger',
  'enopeck-app-07',
];

fs.mkdirSync(APKS_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

interface AppOverride {
  name?: string;
  version?: string;
  apkUrl?: string;
  apkFileName?: string;
  apkSize?: string;
  apkSha256?: string;
}

type OverridesMap = Record<string, AppOverride>;

function readOverrides(): OverridesMap {
  try {
    if (!fs.existsSync(META_FILE)) return {};
    const raw = fs.readFileSync(META_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function writeOverrides(data: OverridesMap): void {
  const tmpFile = `${META_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpFile, META_FILE);
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function syncOverridesWithApksDir(): OverridesMap {
  const overrides = readOverrides();
  let changed = false;

  try {
    const files = fs.readdirSync(APKS_DIR).filter((f) => f.toLowerCase().endsWith('.apk'));
    for (const slotId of KNOWN_SLOTS) {
      const prefix = `${slotId}-`;
      const matchedFile = files.find((f) => f.startsWith(prefix));
      if (matchedFile) {
        const current = overrides[slotId] || {};
        const fullPath = path.join(APKS_DIR, matchedFile);
        const stat = fs.statSync(fullPath);
        const expectedUrl = `/apks/${encodeURIComponent(matchedFile)}`;
        if (current.apkFileName !== matchedFile || current.apkUrl !== expectedUrl) {
          overrides[slotId] = {
            ...current,
            apkUrl: expectedUrl,
            apkFileName: matchedFile,
            apkSize: formatFileSize(stat.size),
          };
          changed = true;
        }
      }
    }
    if (changed) {
      writeOverrides(overrides);
    }
  } catch {
    // Ignore scan errors
  }

  return overrides;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.get('/apks/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename);
    const filePath = path.resolve(APKS_DIR, safeName);
    if (!filePath.startsWith(APKS_DIR) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'APK file not found' });
      return;
    }

    let downloadName = safeName;
    for (const slotId of KNOWN_SLOTS) {
      if (safeName.startsWith(`${slotId}-`)) {
        downloadName = safeName.slice(slotId.length + 1);
        break;
      }
    }

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.download(filePath, downloadName);
  });

  app.get('/api/apps-meta', (_req, res) => {
    res.json(syncOverridesWithApksDir());
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Enopeck APK server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
