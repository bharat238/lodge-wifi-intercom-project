import { useCallback, useEffect, useState } from 'react';
import {
  APP_NAME,
  ApkDownloadInfoResponseSchema,
  type ApkDownloadInfoResponse,
} from '@lodgelink/shared';

const ACTIVATION_CODE_PATTERN = /^[A-Z0-9]{8}$/;

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; info: ApkDownloadInfoResponse }
  | { status: 'error'; message: string };

function formatSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function readActivationCode(): string | null {
  const raw = window.location.hash.replace(/^#/, '').trim().toUpperCase();
  return ACTIVATION_CODE_PATTERN.test(raw) ? raw : null;
}

/** Public guest download page served over the lodge walled garden on port 80. */
export function App() {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [activationCode] = useState(() => readActivationCode());

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const response = await fetch('/api/download/info', {
        headers: { accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`The lodge download server replied with status ${response.status}.`);
      }
      const info = ApkDownloadInfoResponseSchema.parse(await response.json());
      setState({ status: 'ready', info });
    } catch (error) {
      setState({
        status: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Could not reach the lodge download server. Make sure you are on the lodge WiFi.',
      });
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  const release = state.status === 'ready' ? state.info.release : null;
  const installSteps = state.status === 'ready' ? state.info.installSteps : [];
  const downloadUrl =
    state.status === 'ready' ? state.info.downloadUrl : '/api/download/latest.apk';
  const caUrl = state.status === 'ready' ? state.info.caUrl : '/api/download/lodge-ca.crt';

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-8 text-slate-900">
      <div className="mx-auto w-full max-w-md space-y-5">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{APP_NAME}</h1>
          <p className="text-sm text-slate-600">
            Install the guest app to connect to lodge WiFi and call reception.
          </p>
        </header>

        {state.status === 'loading' && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-slate-200 bg-white p-5"
          >
            <div className="h-4 w-40 animate-pulse rounded bg-slate-200" />
            <div className="mt-3 h-3 w-64 animate-pulse rounded bg-slate-200" />
            <div className="mt-2 h-3 w-52 animate-pulse rounded bg-slate-200" />
            <div className="mt-5 h-12 w-full animate-pulse rounded-lg bg-slate-200" />
            <span className="sr-only">Loading the latest app details...</span>
          </div>
        )}

        {state.status === 'error' && (
          <div className="space-y-4 rounded-xl border border-red-200 bg-red-50 p-5">
            <div role="alert" className="space-y-1">
              <p className="text-sm font-semibold text-red-800">Cannot load the app download</p>
              <p className="text-sm text-red-700">{state.message}</p>
            </div>
            <p className="text-xs text-red-700">
              This page only works while your phone is connected to the lodge WiFi.
            </p>
            <button
              type="button"
              onClick={() => void load()}
              className="min-h-[44px] rounded-lg border border-red-300 px-4 text-sm font-semibold text-red-800 hover:bg-red-100"
            >
              Try again
            </button>
          </div>
        )}

        {state.status === 'ready' && release === null && (
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-sm font-semibold">No app release is published yet</p>
            <p className="mt-1 text-sm text-slate-600">
              The lodge has not published a guest app download yet. Please ask reception for help.
            </p>
            <a
              href={caUrl}
              className="mt-4 inline-block text-sm font-semibold text-slate-900 underline"
            >
              Download the lodge CA certificate
            </a>
          </div>
        )}

        {state.status === 'ready' && release !== null && (
          <>
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    App
                  </dt>
                  <dd className="mt-0.5 font-semibold">{APP_NAME} Guest</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Version
                  </dt>
                  <dd className="mt-0.5 font-mono">{release.versionName}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Size
                  </dt>
                  <dd className="mt-0.5 font-mono">{formatSize(release.sizeBytes)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    File
                  </dt>
                  <dd className="mt-0.5 truncate font-mono" title={release.fileName}>
                    {release.fileName}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    SHA-256
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-xs text-slate-700">
                    {release.sha256}
                  </dd>
                </div>
              </dl>

              <a
                href={downloadUrl}
                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-base font-semibold text-white hover:bg-slate-800"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                >
                  <path d="M12 3v12" />
                  <path d="m7 10 5 5 5-5" />
                  <path d="M5 21h14" />
                </svg>
                <span>Download APK</span>
              </a>

              {activationCode && (
                <a
                  href={`lodgelink://s#${activationCode}`}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-900 hover:bg-slate-50"
                >
                  Open in app with code {activationCode}
                </a>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold">How to install</h2>
              <ol className="mt-3 space-y-2 text-sm text-slate-700">
                {installSteps.map((step, index) => (
                  <li key={step} className="flex gap-3">
                    <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                      {index + 1}
                    </span>
                    <span className="pt-0.5">{step}</span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold">Lodge CA certificate</h2>
              <p className="mt-1 text-sm text-slate-600">
                Required for the app to trust the lodge server. Install it after the app.
              </p>
              <a
                href={caUrl}
                className="mt-3 inline-block min-h-[44px] rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50"
              >
                Download lodge-ca.crt
              </a>
            </section>
          </>
        )}

        {state.status === 'ready' && release !== null && (
          <p className="text-center text-xs text-slate-500">
            Keep this page open only on the lodge WiFi. The activation code is given by reception.
          </p>
        )}
      </div>
    </main>
  );
}
