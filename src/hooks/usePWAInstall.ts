import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __playhiveDeferredPrompt?: BeforeInstallPromptEvent | null;
    __playhivePWAInstalled?: boolean;
  }
}

const INSTALLED_STORAGE_KEY = 'playhive_pwa_installed';

function safeStorageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage errors on restricted WebViews
  }
}

function safeStorageRemove(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const isStandaloneMedia =
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches);
    return (
      isStandaloneMedia ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      window.__playhivePWAInstalled === true
    );
  } catch {
    return (
      (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      window.__playhivePWAInstalled === true
    );
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => {
    if (typeof window === 'undefined') return null;
    return window.__playhiveDeferredPrompt ?? null;
  });
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (checkIsStandalone()) return true;
    // If browser already handed us a native prompt, app is definitely not currently installed
    if (window.__playhiveDeferredPrompt) {
      safeStorageRemove(INSTALLED_STORAGE_KEY);
      return false;
    }
    return safeStorageGet(INSTALLED_STORAGE_KEY) === 'true';
  });
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isInIframe, setIsInIframe] = useState(false);

  useEffect(() => {
    if (checkIsStandalone()) {
      safeStorageSet(INSTALLED_STORAGE_KEY, 'true');
      setIsInstalled(true);
    }

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));
    setIsAndroid(/android/.test(ua));
    try {
      setIsInIframe(window.self !== window.top);
    } catch {
      setIsInIframe(true);
    }

    if (window.__playhiveDeferredPrompt) {
      safeStorageRemove(INSTALLED_STORAGE_KEY);
      setIsInstalled(false);
      setDeferredPrompt(window.__playhiveDeferredPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__playhiveDeferredPrompt = promptEvent;
      safeStorageRemove(INSTALLED_STORAGE_KEY);
      setIsInstalled(false);
      setDeferredPrompt(promptEvent);
    };

    const handleEarlyPromptReady = () => {
      if (window.__playhiveDeferredPrompt) {
        safeStorageRemove(INSTALLED_STORAGE_KEY);
        setIsInstalled(false);
        setDeferredPrompt(window.__playhiveDeferredPrompt);
      }
    };

    const handleAppInstalled = () => {
      window.__playhivePWAInstalled = true;
      window.__playhiveDeferredPrompt = null;
      safeStorageSet(INSTALLED_STORAGE_KEY, 'true');
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('playhive:pwa-prompt-ready', handleEarlyPromptReady);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('playhive:pwa-installed', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('playhive:pwa-prompt-ready', handleEarlyPromptReady);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('playhive:pwa-installed', handleAppInstalled);
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'guide'> => {
    const promptEvent = deferredPrompt || window.__playhiveDeferredPrompt;
    if (promptEvent) {
      try {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          window.__playhivePWAInstalled = true;
          window.__playhiveDeferredPrompt = null;
          safeStorageSet(INSTALLED_STORAGE_KEY, 'true');
          setIsInstalled(true);
          setDeferredPrompt(null);
          return 'accepted';
        }
        window.__playhiveDeferredPrompt = null;
        setDeferredPrompt(null);
        return 'dismissed';
      } catch {
        return 'guide';
      }
    }
    return 'guide';
  };

  const markInstalled = () => {
    safeStorageSet(INSTALLED_STORAGE_KEY, 'true');
    setIsInstalled(true);
  };

  return {
    hasNativePrompt: !!(deferredPrompt || (typeof window !== 'undefined' && window.__playhiveDeferredPrompt)),
    isInstalled,
    isIOS,
    isAndroid,
    isInIframe,
    install,
    markInstalled,
  };
}

export function reportConnectivityState(online: boolean) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('playhive:connectivity', { detail: { online } }));
  }
}

export async function checkDeviceConnectivity(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  if (typeof fetch !== 'function') return true;

  const probe = async (timeoutMs: number): Promise<boolean> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      // /api/health is excluded from SW navigation fallback; any HTTP response proves network reachability
      const res = await fetch(`/api/health?__netcheck=${Date.now()}`, {
        cache: 'no-store',
        signal: ctrl.signal,
      });
      return Boolean(res);
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await probe(6000);
  } catch {
    // Retry once after a brief pause in case a dev server or mobile radio just woke up
    await new Promise((r) => setTimeout(r, 700));
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return false;
    }
    try {
      return await probe(6000);
    } catch {
      return false;
    }
  }
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    let active = true;

    const verifyReachability = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) setIsOnline(false);
        return;
      }
      const reachable = await checkDeviceConnectivity();
      if (active) setIsOnline(reachable);
    };

    const on = () => {
      setIsOnline(true);
      void verifyReachability();
    };
    const off = () => setIsOnline(false);
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void verifyReachability();
      }
    };
    const onCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail;
      if (typeof detail?.online === 'boolean') {
        setIsOnline(detail.online);
      }
    };

    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    window.addEventListener('focus', on);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('playhive:connectivity', onCustom);
    void verifyReachability();

    // Periodically re-check connectivity if currently marked offline while browser reports online
    const interval = setInterval(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void verifyReachability();
      }
    }, 12000);

    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.removeEventListener('focus', on);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('playhive:connectivity', onCustom);
    };
  }, []);

  return isOnline;
}
