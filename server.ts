import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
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
  available?: boolean;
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

function sanitizeFileName(rawName: string, appId: string): string {
  const base = path.basename(rawName || `${appId}.apk`);
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '-');
  const ensured = cleaned.toLowerCase().endsWith('.apk')
    ? cleaned
    : `${cleaned}.apk`;
  return `${appId}-${ensured}`;
}

function syncOverridesWithApksDir(): OverridesMap {
  const overrides = readOverrides();
  let changed = false;

  try {
    const files = fs
      .readdirSync(APKS_DIR)
      .filter((f) => f.toLowerCase().endsWith('.apk'));

    for (const slotId of KNOWN_SLOTS) {
      const prefix = `${slotId}-`;
      const current = overrides[slotId] || {};
      const existingExact =
        current.apkFileName && files.includes(current.apkFileName)
          ? current.apkFileName
          : undefined;
      const matchedFile = existingExact || files.find((f) => f.startsWith(prefix));

      if (matchedFile) {
        const fullPath = path.join(APKS_DIR, matchedFile);
        const stat = fs.statSync(fullPath);
        const expectedUrl = `/apks/${encodeURIComponent(matchedFile)}`;
        const actualSize = formatFileSize(stat.size);

        if (
          current.apkFileName !== matchedFile ||
          current.apkUrl !== expectedUrl ||
          current.apkSize !== actualSize
        ) {
          overrides[slotId] = {
            ...current,
            apkUrl: expectedUrl,
            apkFileName: matchedFile,
            apkSize: actualSize,
          };
          changed = true;
        }
      }
    }

    if (changed) {
      writeOverrides(overrides);
    }

    const withAvailability: OverridesMap = {};
    for (const slotId of KNOWN_SLOTS) {
      const entry = overrides[slotId] || {};
      const fileOnDisk = entry.apkFileName
        ? fs.existsSync(path.resolve(APKS_DIR, path.basename(entry.apkFileName)))
        : false;
      withAvailability[slotId] = {
        ...entry,
        available: fileOnDisk,
      };
    }
    return withAvailability;
  } catch {
    return overrides;
  }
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
    res.json({
      serverWritable: true,
      apps: syncOverridesWithApksDir(),
    });
  });

  app.post('/api/upload-apk/:id', async (req, res) => {
    req.setTimeout(0);
    res.setTimeout(0);

    const appId = String(req.params.id || '').replace(/[^a-z0-9-]/gi, '');
    if (!appId || !KNOWN_SLOTS.includes(appId)) {
      res.status(400).json({ error: 'Invalid app id' });
      return;
    }

    const rawHeaderName = req.header('x-file-name') || `${appId}.apk`;
    const decodedName = decodeURIComponent(rawHeaderName);
    if (!decodedName.toLowerCase().endsWith('.apk')) {
      res.status(400).json({ error: 'Only .apk files are supported' });
      return;
    }

    const targetFileName = sanitizeFileName(decodedName, appId);
    const targetPath = path.resolve(APKS_DIR, targetFileName);
    if (!targetPath.startsWith(APKS_DIR)) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }

    const overrides = readOverrides();
    const prevFileName = overrides[appId]?.apkFileName;
    if (prevFileName && prevFileName !== targetFileName) {
      const prevPath = path.resolve(APKS_DIR, path.basename(prevFileName));
      if (prevPath.startsWith(APKS_DIR) && fs.existsSync(prevPath)) {
        try {
          fs.unlinkSync(prevPath);
        } catch {
          // Ignore cleanup errors
        }
      }
    }

    const hash = crypto.createHash('sha256');
    let totalBytes = 0;
    const MAX_BYTES = 300 * 1024 * 1024;

    const meterAndHash = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        totalBytes += chunk.length;
        if (totalBytes > MAX_BYTES) {
          callback(new Error('LIMIT_EXCEEDED'));
          return;
        }
        hash.update(chunk);
        callback(null, chunk);
      },
    });

    const writeStream = fs.createWriteStream(targetPath);

    try {
      await pipeline(req, meterAndHash, writeStream);
    } catch (err) {
      if (fs.existsSync(targetPath)) {
        try {
          fs.unlinkSync(targetPath);
        } catch {
          // Ignore
        }
      }
      if (err instanceof Error && err.message === 'LIMIT_EXCEEDED') {
        res.status(413).json({ error: 'APK exceeds 300 MB limit' });
      } else {
        res.status(500).json({ error: 'Failed to save APK file' });
      }
      return;
    }

    if (totalBytes === 0) {
      if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
      res.status(400).json({ error: 'Empty APK file received' });
      return;
    }

    const sha256 = hash.digest('hex');
    const apkSize = formatFileSize(totalBytes);
    const apkUrl = `/apks/${encodeURIComponent(targetFileName)}`;

    const updatedOverrides = readOverrides();
    updatedOverrides[appId] = {
      ...(updatedOverrides[appId] || {}),
      apkUrl,
      apkFileName: targetFileName,
      apkSize,
      apkSha256: sha256,
    };
    writeOverrides(updatedOverrides);

    res.json({
      ok: true,
      id: appId,
      apkUrl,
      apkFileName: targetFileName,
      apkSize,
      apkSha256: sha256,
      available: true,
    });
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
