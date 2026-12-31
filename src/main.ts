import './ui/styles.css';
import { loadSave } from './data/storage';
import { GameEngine } from './game/GameEngine';
import { UIManager } from './ui/UIManager';

export const GAME_TITLE = 'SKYLINE SWINGERS';

function bootstrap(): void {
  const canvasHost = document.getElementById('canvas-host');
  if (!canvasHost) {
    return;
  }

  const initialSave = loadSave();
  let ui: UIManager | null = null;

  const engine = new GameEngine(canvasHost, initialSave, {
    onHudUpdate: (snapshot) => {
      ui?.onHudUpdate(snapshot);
    },
    onModeChange: (mode, snapshot) => {
      ui?.onModeChange(mode, snapshot);
    },
    onBiomeTransition: (biomeId, biomeName) => {
      ui?.onBiomeTransition(biomeId, biomeName);
    },
    onSaveChange: (save) => {
      ui?.onSaveChange(save);
    },
  });

  ui = new UIManager(engine, initialSave);

  window.addEventListener('beforeunload', () => {
    ui?.dispose();
    engine.dispose();
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
}
