import React, { useEffect, useState } from 'react';
import { Download, Smartphone, Check, X, ExternalLink, RefreshCw } from 'lucide-react';
import {
  checkDeviceConnectivity,
  reportConnectivityState,
  usePWAInstall,
  useOnlineStatus,
} from '../hooks/usePWAInstall';

export const PWAInstallBar: React.FC = () => {
  const { hasNativePrompt, isInstalled, isIOS, isAndroid, isInIframe, install, markInstalled } =
    usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  // If the native prompt arrives while the guide modal is open, trigger it automatically
  useEffect(() => {
    if (showGuideModal && hasNativePrompt) {
      void install().then((res) => {
        if (res === 'accepted' || res === 'dismissed') {
          setShowGuideModal(false);
        }
      });
    }
  }, [showGuideModal, hasNativePrompt, install]);

  // Requirement: if user installed once then hide; if no install recorded then show
  if (isInstalled) return null;

  const handleInstallClick = async () => {
    const result = await install();
    if (result === 'guide') {
      setShowGuideModal(true);
    }
  };

  return (
    <>
      <div className="border-b border-amber-500/20 bg-amber-500/10 dark:bg-[#0D1C3D]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="Play Hive App Icon"
              className="w-7 h-7 rounded-lg shrink-0 object-cover border border-amber-400/30"
              referrerPolicy="no-referrer"
            />
            <p className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
              Install Play Hive as a standalone app on Android, Desktop, or Home Screen
            </p>
          </div>
          <button
            type="button"
            onClick={handleInstallClick}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 transition-colors min-h-[36px] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Install App
          </button>
        </div>
      </div>

      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F1F42] border border-slate-200 dark:border-white/10 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Install Play Hive App
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Runs offline-ready in fullscreen standalone mode
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInIframe ? (
              <div className="mt-4 space-y-3">
                <p className="text-sm text-slate-700 dark:text-slate-300">
                  Browsers block one-tap PWA installation inside embedded preview frames. Open Play Hive in its own browser tab to install it directly.
                </p>
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs"
                >
                  <ExternalLink className="w-4 h-4" />
                  Open in Full Browser Tab to Install
                </a>
              </div>
            ) : isIOS ? (
              <ol className="mt-4 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-decimal list-inside">
                <li>Tap the <strong>Share</strong> button in Safari’s toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> to launch Play Hive like a native app.</li>
              </ol>
            ) : isAndroid ? (
              <div className="mt-4 space-y-3 text-sm text-slate-700 dark:text-slate-300">
                <ol className="space-y-2 list-decimal list-inside">
                  <li>Open Play Hive in <strong>Chrome</strong> or <strong>Samsung Internet</strong> (not an in-app browser like WhatsApp/Facebook).</li>
                  <li>Tap the <strong>⋮</strong> or <strong>≡</strong> menu button in your browser toolbar.</li>
                  <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>, then confirm <strong>Add / Install</strong>.</li>
                  <li>Launch <strong>Play Hive</strong> directly from your home screen icon.</li>
                </ol>
                <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-[#0A142C] p-2.5 rounded-lg">
                  On older Samsung/Android devices: if a previously installed icon stops at launch, uninstall the old shortcut, update Chrome, and re-add from Chrome or Samsung Internet.
                </p>
              </div>
            ) : (
              <ol className="mt-4 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-decimal list-inside">
                <li>Click the <strong>Install</strong> icon in your browser’s address bar (or open the browser <strong>⋮</strong> menu).</li>
                <li>Choose <strong>Install Play Hive</strong> or <strong>Add to Home screen</strong> to launch in app mode.</li>
              </ol>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5"
              >
                Later
              </button>
              <button
                type="button"
                onClick={() => {
                  markInstalled();
                  setShowGuideModal(false);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs"
              >
                <Check className="w-3.5 h-3.5" />
                I Installed It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [checking, setChecking] = useState(false);
  if (isOnline) return null;
  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-lg">
      <span className="h-2 w-2 rounded-full bg-slate-950 animate-pulse" />
      <span>Offline Mode — Playing locally with Hive Bots</span>
      <button
        type="button"
        disabled={checking}
        onClick={async () => {
          setChecking(true);
          try {
            const ok = await checkDeviceConnectivity();
            reportConnectivityState(ok);
          } finally {
            setChecking(false);
          }
        }}
        className="ml-1 inline-flex items-center gap-1 rounded-lg bg-slate-950/15 hover:bg-slate-950/25 px-2 py-0.5 text-[11px] font-bold cursor-pointer"
      >
        <RefreshCw className={`w-3 h-3 ${checking ? 'animate-spin' : ''}`} />
        {checking ? '...' : 'Retry'}
      </button>
    </div>
  );
};
