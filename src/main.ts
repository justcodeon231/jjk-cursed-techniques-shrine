import './style.css';
import { GameEngine } from './core/GameEngine';

const init = () => {
  new GameEngine();
};

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
