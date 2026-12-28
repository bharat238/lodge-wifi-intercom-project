export interface ServerTimeSyncResult {
  offsetMs: number;
  verified: boolean;
  checkedAtMs: number;
}

export async function syncServerTime(
  projectId: string,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<ServerTimeSyncResult> {
  const deviceNow = Date.now();
  if (!projectId) {
    return { offsetMs: 0, verified: false, checkedAtMs: deviceNow };
  }

  const url = `https://${encodeURIComponent(projectId)}.web.app/`;
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetchFn(url, {
      method: 'HEAD',
      cache: 'no-store',
      signal: controller.signal,
    });
    const dateHeader = response.headers.get('date');
    if (!dateHeader) {
      return { offsetMs: 0, verified: false, checkedAtMs: Date.now() };
    }
    const serverMs = Date.parse(dateHeader);
    if (Number.isNaN(serverMs)) {
      return { offsetMs: 0, verified: false, checkedAtMs: Date.now() };
    }
    const endDeviceMs = Date.now();
    const midpointDeviceMs = Math.round((deviceNow + endDeviceMs) / 2);
    return {
      offsetMs: serverMs - midpointDeviceMs,
      verified: true,
      checkedAtMs: endDeviceMs,
    };
  } catch {
    return { offsetMs: 0, verified: false, checkedAtMs: Date.now() };
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}
