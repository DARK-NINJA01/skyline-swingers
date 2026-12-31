import { CHARACTERS, ROPES, getCharacterById, getRopeById } from '../data/catalog';
import {
  equipCharacter,
  equipRope,
  resetSave,
  saveState,
  unlockCharacter,
  unlockRope,
  type SaveData,
} from '../data/storage';
import type { GameEngine, GameMode, RunHudSnapshot } from '../game/GameEngine';
import { ShopPreview } from './ShopPreview';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required UI element: #${id}`);
  }
  return el as T;
}

function formatCrashReason(reason: string | null): string {
  switch (reason) {
    case 'fell-to-street':
      return 'Dropped below the skyline!';
    case 'hazard-crane':
      return 'Hit a sweeping construction crane!';
    case 'hazard-drone':
      return 'Struck a patrol drone!';
    case 'hazard-rooftop':
      return 'Clipped a rooftop obstacle!';
    case 'building-impact':
      return 'Slammed into a skyscraper!';
    default:
      return 'Wipeout in the canyon!';
  }
}

function syncRangeSliderCss(slider: HTMLInputElement, labelEl: HTMLElement): void {
  const min = slider.min || '0';
  const max = slider.max || '100';
  const value = slider.value || '0';
  slider.style.setProperty('--attr-min', min);
  slider.style.setProperty('--attr-max', max);
  slider.style.setProperty('--control-value', value);
  slider.setAttribute('aria-valuetext', `${value}%`);
  labelEl.textContent = `${value}%`;
}

export class UIManager {
  private readonly engine: GameEngine;
  private save: SaveData;

  // Screens
  private readonly mainMenu = byId<HTMLElement>('main-menu');
  private readonly hud = byId<HTMLElement>('hud');

  // Main menu elements
  private readonly menuBestDistance = byId<HTMLElement>('menu-best-distance');
  private readonly menuTotalCoins = byId<HTMLElement>('menu-total-coins');
  private readonly menuTotalDiamonds = byId<HTMLElement>('menu-total-diamonds');
  private readonly btnPlay = byId<HTMLButtonElement>('btn-play');
  private readonly btnCharShop = byId<HTMLButtonElement>('btn-character-shop');
  private readonly btnRopeShop = byId<HTMLButtonElement>('btn-rope-shop');
  private readonly btnSettings = byId<HTMLButtonElement>('btn-settings');

  // HUD elements
  private readonly hudCoins = byId<HTMLElement>('hud-coins');
  private readonly hudDiamonds = byId<HTMLElement>('hud-diamonds');
  private readonly hudDistance = byId<HTMLElement>('hud-distance');
  private readonly biomeToast = byId<HTMLElement>('biome-toast');
  private readonly biomeToastName = byId<HTMLElement>('biome-toast-name');
  private readonly btnPause = byId<HTMLButtonElement>('btn-pause');
  private readonly hudCombo = byId<HTMLElement>('hud-combo');
  private readonly hudComboValue = byId<HTMLElement>('hud-combo-value');
  private readonly hudSpeedWrap = byId<HTMLElement>('hud-speed-wrap');
  private readonly hudSpeed = byId<HTMLElement>('hud-speed');
  private readonly hudZip = byId<HTMLElement>('hud-zip');
  private readonly hudZipBar = byId<HTMLElement>('hud-zip-bar');
  private readonly hudZipStatus = byId<HTMLElement>('hud-zip-status');

  // Pause dialog
  private readonly pauseDialog = byId<HTMLDialogElement>('pause-dialog');
  private readonly btnResume = byId<HTMLButtonElement>('btn-resume');
  private readonly btnPauseRestart = byId<HTMLButtonElement>('btn-pause-restart');
  private readonly btnToggleMusic = byId<HTMLButtonElement>('btn-toggle-music');
  private readonly btnToggleSfx = byId<HTMLButtonElement>('btn-toggle-sfx');
  private readonly btnPauseMenu = byId<HTMLButtonElement>('btn-pause-menu');

  // Character shop dialog
  private readonly charShopDialog = byId<HTMLDialogElement>('character-shop-dialog');
  private readonly charShopCoins = byId<HTMLElement>('char-shop-coins');
  private readonly charPreviewHost = byId<HTMLElement>('char-preview-container');
  private readonly charPreviewName = byId<HTMLElement>('char-preview-name');
  private readonly charPreviewDesc = byId<HTMLElement>('char-preview-desc');
  private readonly charPreviewAction = byId<HTMLButtonElement>('char-preview-action');
  private readonly charList = byId<HTMLElement>('character-list');
  private readonly btnCloseCharShop = byId<HTMLButtonElement>('btn-close-char-shop');

  // Rope shop dialog
  private readonly ropeShopDialog = byId<HTMLDialogElement>('rope-shop-dialog');
  private readonly ropeShopCoins = byId<HTMLElement>('rope-shop-coins');
  private readonly ropePreviewHost = byId<HTMLElement>('rope-preview-container');
  private readonly ropePreviewName = byId<HTMLElement>('rope-preview-name');
  private readonly ropePreviewDesc = byId<HTMLElement>('rope-preview-desc');
  private readonly ropePreviewAction = byId<HTMLButtonElement>('rope-preview-action');
  private readonly ropeList = byId<HTMLElement>('rope-list');
  private readonly btnCloseRopeShop = byId<HTMLButtonElement>('btn-close-rope-shop');

  // Settings & Confirm reset dialogs
  private readonly settingsDialog = byId<HTMLDialogElement>('settings-dialog');
  private readonly btnCloseSettings = byId<HTMLButtonElement>('btn-close-settings');
  private readonly sliderMusic = byId<HTMLInputElement>('slider-music-volume');
  private readonly labelMusicValue = byId<HTMLElement>('label-music-value');
  private readonly sliderSfx = byId<HTMLInputElement>('slider-sfx-volume');
  private readonly labelSfxValue = byId<HTMLElement>('label-sfx-value');
  private readonly btnQualityToggle = byId<HTMLButtonElement>('btn-quality-toggle');
  private readonly btnSpeedToggle = byId<HTMLButtonElement>('btn-speed-toggle');
  private readonly btnResetSave = byId<HTMLButtonElement>('btn-reset-save');

  private readonly confirmResetDialog = byId<HTMLDialogElement>('confirm-reset-dialog');
  private readonly btnConfirmResetCancel = byId<HTMLButtonElement>('btn-confirm-reset-cancel');
  private readonly btnConfirmResetConfirm = byId<HTMLButtonElement>('btn-confirm-reset-confirm');

  // Game Over dialog
  private readonly gameOverDialog = byId<HTMLDialogElement>('game-over-dialog');
  private readonly gameOverReason = byId<HTMLElement>('gameover-reason');
  private readonly gameOverNewRecord = byId<HTMLElement>('gameover-new-record');
  private readonly gameOverDistance = byId<HTMLElement>('gameover-distance');
  private readonly gameOverBest = byId<HTMLElement>('gameover-best');
  private readonly gameOverCoins = byId<HTMLElement>('gameover-coins');
  private readonly gameOverDiamonds = byId<HTMLElement>('gameover-diamonds');
  private readonly btnRevive = byId<HTMLButtonElement>('btn-revive');
  private readonly btnReviveLabel = byId<HTMLElement>('btn-revive-label');
  private readonly reviveHint = byId<HTMLElement>('revive-hint');
  private readonly btnGameOverRestart = byId<HTMLButtonElement>('btn-gameover-restart');
  private readonly btnGameOverMenu = byId<HTMLButtonElement>('btn-gameover-menu');

  private activePreview: ShopPreview | null = null;
  private selectedCharacterId: string;
  private selectedRopeId: string;
  private savedMusicBeforeMute = 0.7;
  private savedSfxBeforeMute = 0.85;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private countUpRafId: number | null = null;
  private suppressPauseResumeOnClose = false;

  // Last rendered values for minimal DOM writes
  private lastHudDist = -1;
  private lastHudCoins = -1;
  private lastHudDiamonds = -1;
  private lastHudSpeed = -1;
  private lastHudCombo = -1;
  private lastZipReady: boolean | null = null;

  constructor(engine: GameEngine, initialSave: SaveData) {
    this.engine = engine;
    this.save = initialSave;
    this.selectedCharacterId = initialSave.equippedCharacter;
    this.selectedRopeId = initialSave.equippedRope;
    if (initialSave.settings.musicVolume > 0) {
      this.savedMusicBeforeMute = initialSave.settings.musicVolume;
    }
    if (initialSave.settings.sfxVolume > 0) {
      this.savedSfxBeforeMute = initialSave.settings.sfxVolume;
    }

    this.installClosedByFallback();
    this.bindEvents();
    this.syncSettingsUI();
    this.syncMode('MENU', engine.getSnapshot());
  }

  private installClosedByFallback(): void {
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent, dialog: HTMLDialogElement): boolean => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', (e) => {
          pressedOutside = outside(e, dialog);
        });
        dialog.addEventListener('pointerup', (e) => {
          if (pressedOutside && outside(e, dialog)) {
            dialog.close();
          }
          pressedOutside = false;
        });
      }
    }
  }

  private clickSound(): void {
    const audio = this.engine.getAudioManager();
    audio.unlock();
    audio.playUiClick();
  }

  private bindEvents(): void {
    // Main Menu
    this.btnPlay.addEventListener('click', () => {
      this.clickSound();
      this.engine.startRun();
    });

    this.btnCharShop.addEventListener('click', () => {
      this.clickSound();
      this.openCharacterShop();
    });

    this.btnRopeShop.addEventListener('click', () => {
      this.clickSound();
      this.openRopeShop();
    });

    this.btnSettings.addEventListener('click', () => {
      this.clickSound();
      this.syncSettingsUI();
      this.settingsDialog.showModal();
    });

    // HUD Pause
    this.btnPause.addEventListener('click', () => {
      this.clickSound();
      this.engine.pause();
    });

    // Pause Modal
    this.btnResume.addEventListener('click', () => {
      this.clickSound();
      this.suppressPauseResumeOnClose = true;
      this.pauseDialog.close('resume');
      this.engine.resume();
    });

    this.btnPauseRestart.addEventListener('click', () => {
      this.clickSound();
      this.suppressPauseResumeOnClose = true;
      this.pauseDialog.close('restart');
      this.engine.restart();
    });

    this.btnPauseMenu.addEventListener('click', () => {
      this.clickSound();
      this.suppressPauseResumeOnClose = true;
      this.pauseDialog.close('menu');
      this.engine.returnToMenu();
    });

    this.btnToggleMusic.addEventListener('click', () => {
      this.clickSound();
      const isOn = this.save.settings.musicVolume > 0.01;
      const nextVol = isOn ? 0 : this.savedMusicBeforeMute || 0.7;
      if (isOn) {
        this.savedMusicBeforeMute = this.save.settings.musicVolume;
      }
      this.updateSettings({ musicVolume: nextVol });
    });

    this.btnToggleSfx.addEventListener('click', () => {
      const isOn = this.save.settings.sfxVolume > 0.01;
      const nextVol = isOn ? 0 : this.savedSfxBeforeMute || 0.85;
      if (isOn) {
        this.savedSfxBeforeMute = this.save.settings.sfxVolume;
      }
      this.updateSettings({ sfxVolume: nextVol });
      if (!isOn) {
        this.clickSound();
      }
    });

    this.pauseDialog.addEventListener('close', () => {
      this.pauseDialog.returnValue = '';
      if (this.suppressPauseResumeOnClose) {
        this.suppressPauseResumeOnClose = false;
        return;
      }
      if (this.engine.getMode() === 'PAUSED') {
        this.engine.resume();
      }
    });

    // Character Shop
    this.btnCloseCharShop.addEventListener('click', () => {
      this.clickSound();
      this.charShopDialog.close('close');
    });

    this.charShopDialog.addEventListener('close', () => {
      this.charShopDialog.returnValue = '';
      this.disposeActivePreview();
    });

    this.charPreviewAction.addEventListener('click', () => {
      this.handleCharacterAction(this.selectedCharacterId);
    });

    // Rope Shop
    this.btnCloseRopeShop.addEventListener('click', () => {
      this.clickSound();
      this.ropeShopDialog.close('close');
    });

    this.ropeShopDialog.addEventListener('close', () => {
      this.ropeShopDialog.returnValue = '';
      this.disposeActivePreview();
    });

    this.ropePreviewAction.addEventListener('click', () => {
      this.handleRopeAction(this.selectedRopeId);
    });

    // Settings
    this.btnCloseSettings.addEventListener('click', () => {
      this.clickSound();
      this.settingsDialog.close('close');
    });

    this.settingsDialog.addEventListener('close', () => {
      this.settingsDialog.returnValue = '';
    });

    this.sliderMusic.addEventListener('input', () => {
      syncRangeSliderCss(this.sliderMusic, this.labelMusicValue);
      const val = Number(this.sliderMusic.value) / 100;
      if (val > 0) {
        this.savedMusicBeforeMute = val;
      }
      this.updateSettings({ musicVolume: val });
    });

    this.sliderSfx.addEventListener('input', () => {
      syncRangeSliderCss(this.sliderSfx, this.labelSfxValue);
      const val = Number(this.sliderSfx.value) / 100;
      if (val > 0) {
        this.savedSfxBeforeMute = val;
      }
      this.updateSettings({ sfxVolume: val });
    });

    this.btnQualityToggle.addEventListener('click', () => {
      this.clickSound();
      const next = this.save.settings.quality === 'high' ? 'performance' : 'high';
      this.updateSettings({ quality: next });
    });

    this.btnSpeedToggle.addEventListener('click', () => {
      this.clickSound();
      this.updateSettings({ showSpeed: !this.save.settings.showSpeed });
    });

    this.btnResetSave.addEventListener('click', () => {
      this.clickSound();
      this.confirmResetDialog.showModal();
    });

    // Confirm Reset
    this.btnConfirmResetCancel.addEventListener('click', () => {
      this.clickSound();
      this.confirmResetDialog.close('cancel');
    });

    this.btnConfirmResetConfirm.addEventListener('click', () => {
      this.clickSound();
      const fresh = resetSave();
      this.save = fresh;
      this.selectedCharacterId = fresh.equippedCharacter;
      this.selectedRopeId = fresh.equippedRope;
      this.engine.applySaveState(fresh);
      this.syncSettingsUI();
      this.confirmResetDialog.close('confirm');
      if (this.settingsDialog.open) {
        this.settingsDialog.close('reset');
      }
    });

    this.confirmResetDialog.addEventListener('close', () => {
      this.confirmResetDialog.returnValue = '';
    });

    // Game Over
    this.gameOverDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
    });

    this.gameOverDialog.addEventListener('close', () => {
      this.gameOverDialog.returnValue = '';
      if (this.countUpRafId !== null) {
        cancelAnimationFrame(this.countUpRafId);
        this.countUpRafId = null;
      }
    });

    this.btnRevive.addEventListener('click', () => {
      this.clickSound();
      if (this.engine.revive()) {
        this.gameOverDialog.close('revive');
      }
    });

    this.btnGameOverRestart.addEventListener('click', () => {
      this.clickSound();
      this.gameOverDialog.close('restart');
      this.engine.restart();
    });

    this.btnGameOverMenu.addEventListener('click', () => {
      this.clickSound();
      this.gameOverDialog.close('menu');
      this.engine.returnToMenu();
    });
  }

  onSaveChange(save: SaveData): void {
    this.save = save;
    this.syncMenuBalances();
    this.syncSettingsUI();
    if (this.charShopDialog.open) {
      this.renderCharacterShop();
    }
    if (this.ropeShopDialog.open) {
      this.renderRopeShop();
    }
  }

  onModeChange(mode: GameMode, snapshot: RunHudSnapshot): void {
    this.syncMode(mode, snapshot);
  }

  onHudUpdate(snapshot: RunHudSnapshot): void {
    if (snapshot.mode === 'MENU') {
      this.syncMenuBalances();
      return;
    }

    if (snapshot.mode !== 'PLAYING') {
      return;
    }

    if (this.lastHudDist !== snapshot.distanceMeters) {
      this.lastHudDist = snapshot.distanceMeters;
      this.hudDistance.textContent = `${snapshot.distanceMeters} m`;
    }
    if (this.lastHudCoins !== snapshot.runCoins) {
      this.lastHudCoins = snapshot.runCoins;
      this.hudCoins.textContent = String(snapshot.runCoins);
    }
    if (this.lastHudDiamonds !== snapshot.runDiamonds) {
      this.lastHudDiamonds = snapshot.runDiamonds;
      this.hudDiamonds.textContent = String(snapshot.runDiamonds);
    }
    if (this.lastHudSpeed !== snapshot.speedKmh) {
      this.lastHudSpeed = snapshot.speedKmh;
      this.hudSpeed.textContent = String(snapshot.speedKmh);
    }

    if (this.lastHudCombo !== snapshot.swingCombo) {
      this.lastHudCombo = snapshot.swingCombo;
      if (snapshot.swingCombo >= 2) {
        this.hudCombo.hidden = false;
        this.hudComboValue.textContent = `x${snapshot.swingCombo}`;
      } else {
        this.hudCombo.hidden = true;
      }
    }

    const ready = snapshot.zipCooldownRatio <= 0.01;
    const fillScale = Math.max(0, Math.min(1, 1 - snapshot.zipCooldownRatio));
    this.hudZipBar.style.transform = `scaleX(${fillScale.toFixed(3)})`;
    if (this.lastZipReady !== ready) {
      this.lastZipReady = ready;
      this.hudZip.classList.toggle('zip-pill--ready', ready);
      this.hudZipStatus.textContent = ready ? 'READY' : 'CHARGING';
    }
  }

  onBiomeTransition(_biomeId: string, biomeName: string): void {
    this.biomeToastName.textContent = biomeName;
    this.biomeToast.classList.add('biome-toast--visible');
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      this.biomeToast.classList.remove('biome-toast--visible');
      this.toastTimer = null;
    }, 2600);
  }

  private syncMode(mode: GameMode, snapshot: RunHudSnapshot): void {
    this.mainMenu.hidden = mode !== 'MENU';
    this.hud.hidden = mode === 'MENU';
    this.hudSpeedWrap.hidden = !this.save.settings.showSpeed;

    if (mode === 'MENU') {
      this.syncMenuBalances();
      this.biomeToast.classList.remove('biome-toast--visible');
      if (this.pauseDialog.open) this.pauseDialog.close();
      if (this.gameOverDialog.open) this.gameOverDialog.close();
    } else if (mode === 'PLAYING') {
      if (this.pauseDialog.open) this.pauseDialog.close();
      if (this.gameOverDialog.open) this.gameOverDialog.close();
      this.lastHudDist = -1;
      this.lastHudCoins = -1;
      this.lastHudDiamonds = -1;
      this.lastHudSpeed = -1;
      this.lastHudCombo = -1;
      this.lastZipReady = null;
      this.onHudUpdate(snapshot);
    } else if (mode === 'PAUSED') {
      this.syncPauseToggles();
      if (!this.pauseDialog.open) {
        this.pauseDialog.showModal();
      }
    } else if (mode === 'GAME_OVER') {
      if (this.pauseDialog.open) this.pauseDialog.close();
      this.openGameOver(snapshot);
    }
  }

  private syncMenuBalances(): void {
    this.menuBestDistance.textContent = `${Math.floor(this.save.bestDistance)} m`;
    this.menuTotalCoins.textContent = String(this.save.coins);
    this.menuTotalDiamonds.textContent = String(this.save.diamonds);
  }

  private syncPauseToggles(): void {
    const musicOn = this.save.settings.musicVolume > 0.01;
    const sfxOn = this.save.settings.sfxVolume > 0.01;
    this.btnToggleMusic.textContent = `Music: ${musicOn ? 'On' : 'Off'}`;
    this.btnToggleMusic.setAttribute('aria-pressed', String(musicOn));
    this.btnToggleSfx.textContent = `SFX: ${sfxOn ? 'On' : 'Off'}`;
    this.btnToggleSfx.setAttribute('aria-pressed', String(sfxOn));
  }

  private syncSettingsUI(): void {
    const musicPct = Math.round(this.save.settings.musicVolume * 100);
    const sfxPct = Math.round(this.save.settings.sfxVolume * 100);
    this.sliderMusic.value = String(musicPct);
    this.sliderSfx.value = String(sfxPct);
    syncRangeSliderCss(this.sliderMusic, this.labelMusicValue);
    syncRangeSliderCss(this.sliderSfx, this.labelSfxValue);

    this.btnQualityToggle.textContent =
      this.save.settings.quality === 'high' ? 'High' : 'Performance';
    this.btnSpeedToggle.textContent = this.save.settings.showSpeed ? 'On' : 'Off';
    this.hudSpeedWrap.hidden = !this.save.settings.showSpeed;
    this.syncPauseToggles();
  }

  private updateSettings(patch: Partial<SaveData['settings']>): void {
    const nextSave: SaveData = {
      ...this.save,
      settings: {
        ...this.save.settings,
        ...patch,
      },
    };
    this.save = nextSave;
    saveState(nextSave);
    this.engine.applySaveState(nextSave);
    this.syncSettingsUI();
  }

  private disposeActivePreview(): void {
    if (this.activePreview) {
      this.activePreview.dispose();
      this.activePreview = null;
    }
  }

  private openCharacterShop(): void {
    this.disposeActivePreview();
    this.selectedCharacterId = this.save.equippedCharacter;
    this.charShopDialog.showModal();

    this.activePreview = new ShopPreview(
      this.charPreviewHost,
      this.selectedCharacterId,
      this.save.equippedRope,
    );
    this.activePreview.setMode('character');
    this.activePreview.setCharacter(this.selectedCharacterId);
    this.activePreview.start();
    this.renderCharacterShop();
  }

  private openRopeShop(): void {
    this.disposeActivePreview();
    this.selectedRopeId = this.save.equippedRope;
    this.ropeShopDialog.showModal();

    this.activePreview = new ShopPreview(
      this.ropePreviewHost,
      this.save.equippedCharacter,
      this.selectedRopeId,
    );
    this.activePreview.setMode('rope');
    this.activePreview.setRope(this.selectedRopeId);
    this.activePreview.start();
    this.renderRopeShop();
  }

  private renderCharacterShop(): void {
    this.charShopCoins.textContent = String(this.save.coins);

    const selected = getCharacterById(this.selectedCharacterId) ?? CHARACTERS[0];
    this.charPreviewName.textContent = selected.name;
    this.charPreviewDesc.textContent = selected.description;

    const selectedUnlocked = this.save.unlockedCharacters.includes(selected.id);
    const selectedEquipped = this.save.equippedCharacter === selected.id;
    this.configureShopActionButton(
      this.charPreviewAction,
      selectedUnlocked,
      selectedEquipped,
      selected.price,
    );

    this.charList.replaceChildren();
    for (const char of CHARACTERS) {
      const unlocked = this.save.unlockedCharacters.includes(char.id);
      const equipped = this.save.equippedCharacter === char.id;
      const isSelected = this.selectedCharacterId === char.id;

      const card = document.createElement('div');
      card.className = `shop-card${isSelected ? ' shop-card--selected' : ''}${equipped ? ' shop-card--equipped' : ''}`;
      card.setAttribute('role', 'listitem');

      const top = document.createElement('div');
      top.className = 'shop-card__top';

      const title = document.createElement('span');
      title.className = 'shop-card__title';
      title.textContent = char.name;

      const swatch = document.createElement('span');
      swatch.className = 'shop-card__swatch';
      swatch.style.background = `linear-gradient(135deg, ${char.primaryColor}, ${char.secondaryColor} 65%, ${char.accentColor})`;

      top.append(title, swatch);

      const badge = document.createElement('span');
      badge.className = 'cosmetic-badge';
      badge.textContent = 'COSMETIC ONLY';

      const desc = document.createElement('p');
      desc.className = 'shop-card__desc';
      desc.textContent = char.description;

      const footer = document.createElement('div');
      footer.className = 'shop-card__footer';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn shop-card__btn';
      this.configureShopActionButton(btn, unlocked, equipped, char.price);

      card.addEventListener('click', (e) => {
        if (e.target === btn) {
          return;
        }
        this.clickSound();
        this.selectedCharacterId = char.id;
        this.activePreview?.setCharacter(char.id);
        this.renderCharacterShop();
      });

      btn.addEventListener('click', () => {
        this.selectedCharacterId = char.id;
        this.activePreview?.setCharacter(char.id);
        this.handleCharacterAction(char.id);
      });

      footer.append(btn);
      card.append(top, badge, desc, footer);
      this.charList.append(card);
    }
  }

  private renderRopeShop(): void {
    this.ropeShopCoins.textContent = String(this.save.coins);

    const selected = getRopeById(this.selectedRopeId) ?? ROPES[0];
    this.ropePreviewName.textContent = selected.name;
    this.ropePreviewDesc.textContent = selected.description;

    const selectedUnlocked = this.save.unlockedRopes.includes(selected.id);
    const selectedEquipped = this.save.equippedRope === selected.id;
    this.configureShopActionButton(
      this.ropePreviewAction,
      selectedUnlocked,
      selectedEquipped,
      selected.price,
    );

    this.ropeList.replaceChildren();
    for (const rope of ROPES) {
      const unlocked = this.save.unlockedRopes.includes(rope.id);
      const equipped = this.save.equippedRope === rope.id;
      const isSelected = this.selectedRopeId === rope.id;

      const card = document.createElement('div');
      card.className = `shop-card${isSelected ? ' shop-card--selected' : ''}${equipped ? ' shop-card--equipped' : ''}`;
      card.setAttribute('role', 'listitem');

      const top = document.createElement('div');
      top.className = 'shop-card__top';

      const title = document.createElement('span');
      title.className = 'shop-card__title';
      title.textContent = rope.name;

      const swatch = document.createElement('span');
      swatch.className = 'shop-card__swatch';
      swatch.style.background = rope.rainbow
        ? 'linear-gradient(135deg, #f43f5e, #facc15, #22c55e, #22d3ee, #a855f7)'
        : `linear-gradient(135deg, ${rope.color}, ${rope.glowColor})`;

      top.append(title, swatch);

      const badge = document.createElement('span');
      badge.className = 'cosmetic-badge';
      badge.textContent = 'COSMETIC ONLY';

      const desc = document.createElement('p');
      desc.className = 'shop-card__desc';
      desc.textContent = rope.description;

      const footer = document.createElement('div');
      footer.className = 'shop-card__footer';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn shop-card__btn';
      this.configureShopActionButton(btn, unlocked, equipped, rope.price);

      card.addEventListener('click', (e) => {
        if (e.target === btn) {
          return;
        }
        this.clickSound();
        this.selectedRopeId = rope.id;
        this.activePreview?.setRope(rope.id);
        this.renderRopeShop();
      });

      btn.addEventListener('click', () => {
        this.selectedRopeId = rope.id;
        this.activePreview?.setRope(rope.id);
        this.handleRopeAction(rope.id);
      });

      footer.append(btn);
      card.append(top, badge, desc, footer);
      this.ropeList.append(card);
    }
  }

  private configureShopActionButton(
    btn: HTMLButtonElement,
    unlocked: boolean,
    equipped: boolean,
    price: number,
  ): void {
    btn.classList.remove('btn--primary', 'btn--diamond', 'btn--glass');
    if (equipped) {
      btn.textContent = 'EQUIPPED';
      btn.disabled = true;
      btn.classList.add('btn--glass');
    } else if (unlocked) {
      btn.textContent = 'EQUIP';
      btn.disabled = false;
      btn.classList.add('btn--diamond');
    } else {
      const canAfford = this.save.coins >= price;
      btn.textContent = `UNLOCK • ${price}`;
      btn.disabled = !canAfford;
      btn.classList.add(canAfford ? 'btn--primary' : 'btn--glass');
    }
  }

  private handleCharacterAction(id: string): void {
    const audio = this.engine.getAudioManager();
    audio.unlock();

    if (this.save.unlockedCharacters.includes(id)) {
      audio.playUiClick();
      this.save = equipCharacter(this.save, id);
    } else {
      const res = unlockCharacter(this.save, id);
      if (!res.ok) {
        return;
      }
      audio.playUnlock();
      this.save = equipCharacter(res.data, id);
    }

    saveState(this.save);
    this.engine.applySaveState(this.save);
    this.renderCharacterShop();
  }

  private handleRopeAction(id: string): void {
    const audio = this.engine.getAudioManager();
    audio.unlock();

    if (this.save.unlockedRopes.includes(id)) {
      audio.playUiClick();
      this.save = equipRope(this.save, id);
    } else {
      const res = unlockRope(this.save, id);
      if (!res.ok) {
        return;
      }
      audio.playUnlock();
      this.save = equipRope(res.data, id);
    }

    saveState(this.save);
    this.engine.applySaveState(this.save);
    this.renderRopeShop();
  }

  private openGameOver(snapshot: RunHudSnapshot): void {
    this.gameOverReason.textContent = formatCrashReason(snapshot.crashReason);
    this.gameOverNewRecord.hidden = !snapshot.isNewBest;

    const unit = snapshot.reviveCost === 1 ? 'Diamond' : 'Diamonds';
    this.btnReviveLabel.textContent = `CONTINUE (${snapshot.reviveCost} ${unit})`;
    const canRevive = snapshot.totalDiamonds >= snapshot.reviveCost;
    this.btnRevive.disabled = !canRevive;
    this.reviveHint.textContent = canRevive
      ? `You have ${snapshot.totalDiamonds} ${snapshot.totalDiamonds === 1 ? 'diamond' : 'diamonds'} available`
      : `Need ${snapshot.reviveCost - snapshot.totalDiamonds} more to revive (Balance: ${snapshot.totalDiamonds})`;

    if (!this.gameOverDialog.open) {
      this.gameOverDialog.showModal();
    }

    this.animateGameOverStats(snapshot);
  }

  private animateGameOverStats(snapshot: RunHudSnapshot): void {
    if (this.countUpRafId !== null) {
      cancelAnimationFrame(this.countUpRafId);
      this.countUpRafId = null;
    }

    const startMs = performance.now();
    const durationMs = 560;
    const targetDist = snapshot.distanceMeters;
    const targetBest = snapshot.bestDistance;
    const targetCoins = snapshot.runCoins;
    const targetDiamonds = snapshot.runDiamonds;

    const step = (nowMs: number) => {
      const rawT = Math.min(1, Math.max(0, (nowMs - startMs) / durationMs));
      const eased = 1 - Math.pow(1 - rawT, 3);

      this.gameOverDistance.textContent = `${Math.round(targetDist * eased)} m`;
      this.gameOverBest.textContent = `${Math.round(targetBest * eased)} m`;
      this.gameOverCoins.textContent = String(Math.round(targetCoins * eased));
      this.gameOverDiamonds.textContent = String(Math.round(targetDiamonds * eased));

      if (rawT < 1 && this.gameOverDialog.open) {
        this.countUpRafId = requestAnimationFrame(step);
      } else {
        this.countUpRafId = null;
      }
    };

    this.countUpRafId = requestAnimationFrame(step);
  }

  dispose(): void {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.countUpRafId !== null) {
      cancelAnimationFrame(this.countUpRafId);
      this.countUpRafId = null;
    }
    this.disposeActivePreview();
  }
}
