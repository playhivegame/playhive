import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
  if (import.meta.env.DEV) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.getRegistration('/').then((reg) => {
        if (!reg) {
          navigator.serviceWorker
            .register('/dev-sw.js?dev-sw', { scope: '/', type: 'module' })
            .catch(() => {});
        }
      });
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);

