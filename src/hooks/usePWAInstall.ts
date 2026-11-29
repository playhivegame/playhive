import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const INSTALLED_STORAGE_KEY = 'playhive_pwa_installed';

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    const recorded = window.localStorage.getItem(INSTALLED_STORAGE_KEY) === 'true';
    return isStandalone || recorded;
  });
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (isStandalone) {
      window.localStorage.setItem(INSTALLED_STORAGE_KEY, 'true');
      setIsInstalled(true);
    }

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      window.localStorage.setItem(INSTALLED_STORAGE_KEY, 'true');
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'guide'> => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        window.localStorage.setItem(INSTALLED_STORAGE_KEY, 'true');
        setIsInstalled(true);
        setDeferredPrompt(null);
        return 'accepted';
      }
      return 'dismissed';
    }
    return 'guide';
  };

  const markInstalled = () => {
    window.localStorage.setItem(INSTALLED_STORAGE_KEY, 'true');
    setIsInstalled(true);
  };

  return {
    hasNativePrompt: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
    markInstalled,
  };
}

export function reportConnectivityState(online: boolean) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('playhive:connectivity', { detail: { online } }));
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
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3500);
        const res = await fetch('/api/health', { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(t);
        if (active) setIsOnline(res.ok);
      } catch {
        if (active) setIsOnline(false);
      }
    };

    const on = () => {
      setIsOnline(true);
      void verifyReachability();
    };
    const off = () => setIsOnline(false);
    const onCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail;
      if (typeof detail?.online === 'boolean') {
        setIsOnline(detail.online);
      }
    };

    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    window.addEventListener('playhive:connectivity', onCustom);
    void verifyReachability();

    return () => {
      active = false;
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.removeEventListener('playhive:connectivity', onCustom);
    };
  }, []);

  return isOnline;
}
