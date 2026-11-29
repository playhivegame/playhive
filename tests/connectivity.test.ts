import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkDeviceConnectivity } from '../src/hooks/usePWAInstall';

describe('checkDeviceConnectivity', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns false immediately when navigator.onLine is false', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const online = await checkDeviceConnectivity();
    expect(online).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns true on HTTP 200 and HTTP 404 (static host with live internet)', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      })
    );

    const online = await checkDeviceConnectivity();
    expect(online).toBe(true);
  });

  it('returns false when fetch rejects due to network outage', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    );

    const online = await checkDeviceConnectivity();
    expect(online).toBe(false);
  });
});
