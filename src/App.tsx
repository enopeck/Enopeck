import { ChangeEvent, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  Check,
  CheckCircle2,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { DEFAULT_APPS } from './data/defaultApps';
import { AppItem, DownloadToast } from './types/app';

interface AppOverride {
  name?: string;
  version?: string;
  apkUrl?: string;
  apkSize?: string;
  available?: boolean;
}

type OverridesMap = Record<string, AppOverride>;

interface MetaApiResponse {
  serverWritable?: boolean;
  apps?: OverridesMap;
}

function normalizeApkUrl(url: string): string {
  return url.startsWith('/apks/') ? `.${url}` : url;
}

function mergeAppsWithOverrides(
  baseApps: AppItem[],
  overrides: OverridesMap
): AppItem[] {
  return baseApps.map((app) => {
    const ov = overrides[app.id];
    if (!ov) return app;

    return {
      ...app,
      name: ov.name || app.name,
      version: ov.version || app.version,
      size: ov.apkSize || app.size,
      apkUrl: ov.apkUrl ? normalizeApkUrl(ov.apkUrl) : app.apkUrl,
      available: typeof ov.available === 'boolean' ? ov.available : app.available,
    };
  });
}

function getCleanFileName(url: string, appId: string, fallbackName: string): string {
  const raw = decodeURIComponent(url.split('/').pop() || '');
  if (!raw) return `${fallbackName}.apk`;
  if (raw.startsWith(`${appId}-`)) {
    return raw.slice(appId.length + 1);
  }
  return raw;
}

async function checkStaticApkAvailable(url: string): Promise<boolean> {
  try {
    let res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    if (res.status === 405) {
      res = await fetch(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-0' },
        cache: 'no-store',
      });
    }
    if (!res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return !ct.includes('text/html') && !ct.includes('application/json');
  } catch {
    return false;
  }
}

export default function App() {
  const [apps, setApps] = useState<AppItem[]>(DEFAULT_APPS);
  const [serverWritable, setServerWritable] = useState(false);
  const [checking, setChecking] = useState(true);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [recentlyDownloadedId, setRecentlyDownloadedId] = useState<string | null>(
    null
  );
  const [toast, setToast] = useState<DownloadToast | null>(null);

  useEffect(() => {
    let active = true;

    async function loadAvailability() {
      try {
        const res = await fetch('./api/apps-meta', { cache: 'no-store' });
        if (res.ok) {
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('application/json')) {
            const data = (await res.json()) as MetaApiResponse;
            const overrides: OverridesMap = data.apps || {};
            const writable = Boolean(data.serverWritable);

            if (active) {
              setServerWritable(writable);
              setApps(mergeAppsWithOverrides(DEFAULT_APPS, overrides));
              setChecking(false);
            }
            return;
          }
        }
      } catch {
        // Static host fallback (Vercel / GitHub Pages)
      }

      const checkedApps = await Promise.all(
        DEFAULT_APPS.map(async (app) => ({
          ...app,
          available: await checkStaticApkAvailable(app.apkUrl),
        }))
      );

      if (active) {
        setServerWritable(false);
        setApps(checkedApps);
        setChecking(false);
      }
    }

    loadAvailability();
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadClick = async (
    app: AppItem,
    cleanFileName: string,
    e: React.MouseEvent<HTMLAnchorElement>
  ) => {
    if (app.available === false) {
      e.preventDefault();
      setToast({
        id: `${Date.now()}`,
        appName: app.name,
        fileName: cleanFileName,
        size: app.size,
        isError: true,
        message: 'APK file is not uploaded yet.',
      });
      return;
    }

    setRecentlyDownloadedId(app.id);
    setTimeout(() => {
      setRecentlyDownloadedId((curr) => (curr === app.id ? null : curr));
    }, 2400);

    setToast({
      id: `${Date.now()}`,
      appName: app.name,
      fileName: cleanFileName,
      size: app.size,
    });
  };

  const handleApkUpload = async (
    app: AppItem,
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.apk')) {
      setToast({
        id: `${Date.now()}`,
        appName: app.name,
        fileName: file.name,
        size: app.size,
        isError: true,
        message: 'Please select a valid .apk file.',
      });
      return;
    }

    setUploadingId(app.id);
    try {
      const res = await fetch(`./api/upload-apk/${encodeURIComponent(app.id)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-file-name': encodeURIComponent(file.name),
        },
        body: file,
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Upload failed');
      }

      setApps((prev) =>
        prev.map((item) =>
          item.id === app.id
            ? {
                ...item,
                apkUrl: normalizeApkUrl(data.apkUrl),
                size: data.apkSize,
                available: true,
              }
            : item
        )
      );

      setToast({
        id: `${Date.now()}`,
        appName: app.name,
        fileName: file.name,
        size: data.apkSize,
        message: 'APK uploaded. Ready for direct download.',
      });
    } catch (err) {
      setToast({
        id: `${Date.now()}`,
        appName: app.name,
        fileName: file.name,
        size: app.size,
        isError: true,
        message: err instanceof Error ? err.message : 'Upload failed',
      });
    } finally {
      setUploadingId(null);
    }
  };

  const readyCount = apps.filter((a) => a.available).length;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col items-center justify-start sm:justify-center px-3.5 py-6 sm:px-6 sm:py-10">
      <main className="w-full max-w-[640px]">
        <div className="mb-5 sm:mb-6 text-center px-1">
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-slate-900">
            Enopeck APK
          </h1>
        </div>

        <section
          aria-label="Enopeck APK Downloads"
          className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900">
              Quick Download Launcher
            </h2>
            <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
              {checking
                ? `${apps.length} Android APKs`
                : `${readyCount}/${apps.length} Ready`}
            </span>
          </div>

          <div className="divide-y divide-slate-200">
            {apps.map((app) => {
              const cleanFileName = getCleanFileName(app.apkUrl, app.id, app.name);
              const isJustDone = recentlyDownloadedId === app.id;
              const isUploading = uploadingId === app.id;
              const isMissing = !checking && app.available === false;

              return (
                <div
                  key={app.id}
                  className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0 flex-1 text-left">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-mono text-xs text-slate-400">
                        {app.order}
                      </span>
                      <span className="font-display text-sm font-semibold text-slate-900 break-words">
                        {app.name}
                      </span>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        v{app.version}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {cleanFileName} · {app.size}
                      {isMissing ? ' · File not uploaded' : ''}
                    </p>
                  </div>

                  {isMissing && serverWritable ? (
                    <label
                      className={`inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 sm:py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors duration-150 whitespace-nowrap shrink-0 min-h-[44px] sm:min-h-[38px] cursor-pointer ${
                        isUploading ? 'opacity-60 pointer-events-none' : ''
                      }`}
                    >
                      <input
                        type="file"
                        accept=".apk,application/vnd.android.package-archive"
                        className="sr-only"
                        disabled={isUploading}
                        onChange={(e) => handleApkUpload(app, e)}
                      />
                      {isUploading ? (
                        <>
                          <Loader2
                            className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0 animate-spin"
                            aria-hidden="true"
                          />
                          <span>Uploading</span>
                        </>
                      ) : (
                        <>
                          <Upload
                            className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Upload APK</span>
                        </>
                      )}
                    </label>
                  ) : isMissing ? (
                    <span className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-slate-100 px-4 py-2.5 sm:py-2 text-xs font-semibold text-slate-400 whitespace-nowrap shrink-0 min-h-[44px] sm:min-h-[38px]">
                      <AlertCircle
                        className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Missing APK</span>
                    </span>
                  ) : (
                    <a
                      href={app.apkUrl}
                      download={cleanFileName}
                      onClick={(e) => handleDownloadClick(app, cleanFileName, e)}
                      aria-label={`Download ${app.name} APK`}
                      className={`inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 sm:py-2 text-xs font-semibold text-white transition-colors duration-150 whitespace-nowrap shrink-0 min-h-[44px] sm:min-h-[38px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#059669] focus-visible:ring-offset-2 ${
                        isJustDone
                          ? 'bg-[#047857]'
                          : 'bg-[#059669] hover:bg-[#047857] active:bg-[#047857]'
                      }`}
                    >
                      {isJustDone ? (
                        <>
                          <Check
                            className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Downloading</span>
                        </>
                      ) : (
                        <>
                          <ArrowDownToLine
                            className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>App Download</span>
                        </>
                      )}
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-5 sm:right-5 sm:max-w-sm z-50 flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-lg"
        >
          {toast.isError ? (
            <AlertCircle
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0 text-[#059669]"
              aria-hidden="true"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900">
              {toast.isError
                ? `${toast.appName} unavailable`
                : toast.message
                  ? toast.appName
                  : `Downloading ${toast.appName}`}
            </p>
            <p className="mt-0.5 truncate font-mono text-xs text-slate-600">
              {toast.message || `${toast.fileName} · ${toast.size}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notice"
            className="inline-flex h-8 w-8 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
