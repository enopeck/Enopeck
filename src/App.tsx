import { useEffect, useState } from 'react';
import { ArrowDownToLine, Check, CheckCircle2, X } from 'lucide-react';
import { DEFAULT_APPS } from './data/defaultApps';
import { AppItem, DownloadToast } from './types/app';

interface AppOverride {
  name?: string;
  version?: string;
  apkUrl?: string;
  apkSize?: string;
}

type OverridesMap = Record<string, AppOverride>;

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

export default function App() {
  const [apps, setApps] = useState<AppItem[]>(DEFAULT_APPS);
  const [recentlyDownloadedId, setRecentlyDownloadedId] = useState<string | null>(
    null
  );
  const [toast, setToast] = useState<DownloadToast | null>(null);

  useEffect(() => {
    let active = true;
    fetch('./api/apps-meta', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : {}))
      .then((overrides: OverridesMap) => {
        if (active && overrides && typeof overrides === 'object') {
          setApps(mergeAppsWithOverrides(DEFAULT_APPS, overrides));
        }
      })
      .catch(() => {
        // Keep defaults when running statically (e.g. GitHub Pages)
      });
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadFeedback = (app: AppItem, fileName: string) => {
    const downloadKey = app.id;
    setRecentlyDownloadedId(downloadKey);
    setTimeout(() => {
      setRecentlyDownloadedId((curr) => (curr === downloadKey ? null : curr));
    }, 2400);

    setToast({
      id: `${Date.now()}`,
      appName: app.name,
      fileName,
      size: app.size,
    });
  };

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
              {apps.length} Android APKs
            </span>
          </div>

          <div className="divide-y divide-slate-200">
            {apps.map((app) => {
              const cleanFileName = getCleanFileName(app.apkUrl, app.id, app.name);
              const isJustDone = recentlyDownloadedId === app.id;

              return (
                <div
                  key={app.id}
                  className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <a
                    href={app.apkUrl}
                    download={cleanFileName}
                    onClick={() => handleDownloadFeedback(app, cleanFileName)}
                    className="min-w-0 flex-1 text-left group rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#059669]"
                  >
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-mono text-xs text-slate-400">
                        {app.order}
                      </span>
                      <span className="font-display text-sm font-semibold text-slate-900 group-hover:text-[#047857] break-words">
                        {app.name}
                      </span>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        v{app.version}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {cleanFileName} · {app.size}
                    </p>
                  </a>

                  <a
                    href={app.apkUrl}
                    download={cleanFileName}
                    onClick={() => handleDownloadFeedback(app, cleanFileName)}
                    aria-label={`Download ${app.name} APK`}
                    className={`inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 sm:py-2 text-xs font-semibold text-white transition-colors duration-150 whitespace-nowrap shrink-0 min-h-[44px] sm:min-h-[38px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#059669] focus-visible:ring-offset-2 ${
                      isJustDone
                        ? 'bg-[#047857]'
                        : 'bg-[#059669] hover:bg-[#047857] active:bg-[#047857]'
                    }`}
                  >
                    {isJustDone ? (
                      <>
                        <Check className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" aria-hidden="true" />
                        <span>Downloading</span>
                      </>
                    ) : (
                      <>
                        <ArrowDownToLine className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" aria-hidden="true" />
                        <span>App Download</span>
                      </>
                    )}
                  </a>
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
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0 text-[#059669]"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900">
              Downloading {toast.appName}
            </p>
            <p className="mt-0.5 truncate font-mono text-xs text-slate-600">
              {toast.fileName} · {toast.size}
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
