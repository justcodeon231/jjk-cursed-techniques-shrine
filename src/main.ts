import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { GameEngine } from './core/GameEngine';

// Register offline Workbox Service Worker so Add-to-Home-Screen works 100% offline
try {
  registerSW({
    immediate: true,
    onOfflineReady() {
      const badge = document.getElementById('offline-badge');
      if (badge) badge.textContent = 'OFFLINE READY';
    },
  });
} catch {
  /* ignore in non-SW environments */
}

const init = () => {
  new GameEngine();
};

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
