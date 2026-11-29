import React, { useState } from 'react';
import { Download, Smartphone, Check, X } from 'lucide-react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';

export const PWAInstallBar: React.FC = () => {
  const { isInstalled, isIOS, install, markInstalled } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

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

            {isIOS ? (
              <ol className="mt-4 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-decimal list-inside">
                <li>Tap the <strong>Share</strong> button in Safari’s toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> to launch Play Hive like a native app.</li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-decimal list-inside">
                <li>Click the <strong>Install</strong> icon in your browser’s address bar (or browser menu).</li>
                <li>Choose <strong>Install Play Hive</strong> to add it to your Desktop or Android launcher.</li>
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
  if (isOnline) return null;
  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-lg">
      <span className="h-2 w-2 rounded-full bg-slate-950 animate-pulse" />
      <span>Offline Mode — Playing locally with Hive Bots &amp; saved progress</span>
    </div>
  );
};
