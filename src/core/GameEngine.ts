import * as THREE from 'three';
import { HapticsEngine } from '../audio/Haptics';
import { SoundEngine } from '../audio/SoundEngine';
import { CivilianManager } from '../entities/CivilianManager';
import { EnemyManager } from '../entities/EnemyManager';
import { FirstPersonHands } from '../entities/FirstPersonHands';
import { Player } from '../entities/Player';
import { BindingVowSystem, type BindingVow } from '../systems/BindingVows';
import { DomainClashSystem } from '../systems/DomainClashSystem';
import {
  TechniqueRegistry,
  type CombatTarget,
  type SorcererId,
  type TechniqueContext,
} from '../techniques/CursedTechnique';
import { GetoTechnique } from '../techniques/GetoTechnique';
import { GojoTechnique } from '../techniques/GojoTechnique';
import { MegumiTechnique } from '../techniques/MegumiTechnique';
import { ModuloYujiTechnique } from '../techniques/ModuloYujiTechnique';
import { ShrineTechnique } from '../techniques/ShrineTechnique';
import { VfxManager } from '../vfx/VfxManager';
import { EnvironmentLighting } from '../rendering/EnvironmentLighting';
import { PostProcessingPipeline } from '../rendering/PostProcessingPipeline';
import {
  ArenaManager,
  sampleCitySolarState,
  type ArenaId,
  type SolarSpeedMode,
  type TimePreset,
  type WeatherMode,
} from '../world/ArenaBiome';
import { CameraController } from './CameraController';
import { InputManager } from './InputManager';
import { TouchControls } from './TouchControls';

export type GameMode = 'survival' | 'sandbox';
type GameState = 'title' | 'playing' | 'paused' | 'vow' | 'gameover';

const RETICLE_ARC_LEN = 226.19;
const ARENA_STORAGE_KEY = 'jjk_shrine_arena_v3';
const SORCERER_STORAGE_KEY = 'jjk_shrine_sorcerer_v3';

const FP_HAND_THEMES: Record<SorcererId, { sleeve: number; orb: number }> = {
  sukuna: { sleeve: 0xe6dfd6, orb: 0xff2647 },
  yuji: { sleeve: 0xf0eee8, orb: 0xff1e42 },
  gojo: { sleeve: 0x111521, orb: 0x38bdf8 },
  megumi: { sleeve: 0x121826, orb: 0x6366f1 },
  geto: { sleeve: 0x18151d, orb: 0xeab308 },
};

export class GameEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cameraCtrl: CameraController;
  private readonly fpHands: FirstPersonHands;
  private readonly audio: SoundEngine;
  private readonly haptics: HapticsEngine;
  private readonly touch: TouchControls;
  private readonly input: InputManager;
  private readonly arena: ArenaManager;
  private readonly player: Player;
  private readonly enemies: EnemyManager;
  private readonly civilians: CivilianManager;
  private readonly vfx: VfxManager;
  private readonly envLighting: EnvironmentLighting;
  private readonly post: PostProcessingPipeline;
  private readonly registry: TechniqueRegistry;
  private readonly vows: BindingVowSystem;
  private readonly clash: DomainClashSystem;

  private state: GameState = 'title';
  private mode: GameMode = 'survival';
  private settingsOpen = false;
  private hasStartedOnce = false;
  private lastTime = 0;
  private hitStopTimer = 0;
  private damageFlashTimer = 0;
  private prevPrimary = false;
  private prevSecondary = false;
  private prevFire = false;
  private prevWorld = false;
  private kills = 0;
  private comboCount = 0;
  private comboTimer = 0;
  private survivalElapsedSec = 0;
  private unlockedTier = 1; // 1: Core, 2: Special 1, 3: Domain, 4: Special 2 Ultimate
  private titleOrbitAngle = 0.25;
  private rafId = 0;
  private toastTimer: number | null = null;

  // HUD DOM refs
  private readonly hudEl: HTMLElement;
  private readonly titleOverlay: HTMLElement;
  private readonly settingsDrawer: HTMLElement | null;
  private readonly clashBarWrap: HTMLElement | null;
  private readonly clashFillEl: HTMLElement | null;
  private readonly clashPctEl: HTMLElement | null;
  private readonly vowOverlay: HTMLElement;
  private readonly vowCardsEl: HTMLElement;
  private readonly vowSubtitleEl: HTMLElement;
  private readonly gameOverOverlay: HTMLElement;
  private readonly sandboxBar: HTMLElement;
  private readonly btnResume: HTMLElement;
  private readonly modeLabel: HTMLElement;
  private readonly techniqueKanjiEl: HTMLElement | null;
  private readonly techniqueNameEl: HTMLElement | null;
  private readonly zoneBadge: HTMLElement;
  private readonly hpFill: HTMLElement;
  private readonly hpTrail: HTMLElement;
  private readonly hpValue: HTMLElement;
  private readonly ceFill: HTMLElement;
  private readonly ceValue: HTMLElement;
  private readonly domainFill: HTMLElement;
  private readonly domainValue: HTMLElement;
  private readonly domainTrack: HTMLElement | null;
  private readonly waveReadout: HTMLElement;
  private readonly killsReadout: HTMLElement;
  private readonly comboReadout: HTMLElement;
  private readonly reticle: HTMLElement;
  private readonly cleaveProgressArc: SVGCircleElement | null;
  private readonly cleavePrompt: HTMLElement;
  private readonly cleavePromptText: HTMLElement;
  private readonly cleaveTargetTag: HTMLElement;
  private readonly pointerHint: HTMLElement;
  private readonly damageVignette: HTMLElement;
  private readonly slotDismantle: HTMLElement | null;
  private readonly slotCleave: HTMLElement | null;
  private readonly slotFire: HTMLElement | null;
  private readonly slotFirePct: HTMLElement | null;
  private readonly slotWorld: HTMLElement | null;
  private readonly slotWorldPct: HTMLElement | null;
  private readonly slotSd: HTMLElement | null;
  private readonly slotDomain: HTMLElement | null;
  private readonly btnMaxDomain: HTMLElement | null;
  private readonly btnGraphicsQuality: HTMLButtonElement | null;
  private readonly btnToggleSound: HTMLElement | null;
  private readonly btnToggleMusic: HTMLButtonElement | null;
  private readonly btnToggleHaptics: HTMLButtonElement | null;
  private readonly btnToggleCam: HTMLButtonElement | null;
  private readonly btnFullscreen: HTMLButtonElement | null;
  private readonly btnTitleFullscreen: HTMLButtonElement | null;
  private readonly btnAimAssist: HTMLButtonElement | null;
  private readonly btnSolarSpeed: HTMLButtonElement | null;
  private readonly btnWeather: HTMLButtonElement | null;
  private readonly fullscreenToast: HTMLElement | null;
  private readonly gameOverStats: HTMLElement;

  constructor() {
    const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement | null;
    if (!canvas) throw new Error('Missing #webgl-canvas');
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 180);
    this.scene.add(this.camera);

    this.fpHands = new FirstPersonHands();
    this.camera.add(this.fpHands.group);

    this.cameraCtrl = new CameraController(this.camera);
    this.audio = new SoundEngine();
    this.haptics = new HapticsEngine();

    this.arena = new ArenaManager(this.scene, this.loadSavedArena());
    this.player = new Player(this.scene);
    this.enemies = new EnemyManager(this.scene);
    this.civilians = new CivilianManager(this.scene);
    this.vfx = new VfxManager(this.scene);
    this.vfx.setBaseFogHex(this.arena.getMeta().baseFogHex);
    this.envLighting = new EnvironmentLighting(this.renderer, this.scene);
    this.post = new PostProcessingPipeline(
      this.renderer,
      this.scene,
      this.camera,
      window.innerWidth,
      window.innerHeight,
      window.innerWidth < 820,
    );
    this.vows = new BindingVowSystem();
    this.clash = new DomainClashSystem();
    this.attachBuildingCrashHook();
    this.civilians.setEnabled(this.arena.isInfinite(), this.player.position);

    // Register all 5 playable Sorcerers
    this.registry = new TechniqueRegistry();
    this.registry.register(new ShrineTechnique());
    this.registry.register(new ModuloYujiTechnique());
    this.registry.register(new GojoTechnique());
    this.registry.register(new MegumiTechnique());
    this.registry.register(new GetoTechnique());

    this.touch = new TouchControls(() => this.audio.unlock());
    this.input = new InputManager(this.canvas, this.touch, {
      isPlaying: () => this.state === 'playing',
      onFirstGesture: () => this.audio.unlock(),
      onCameraToggle: () => this.toggleCameraMode(),
      onMenuToggle: () => {
        if (this.state === 'playing') this.pause();
        else if (this.state === 'paused') this.resume();
      },
      onSandboxHotkey: (key) => {
        if (this.mode !== 'sandbox') return;
        const fwd = this.cameraCtrl.getHorizontalForward();
        if (key === '1') this.enemies.spawnInFront('grunt', this.player.position, fwd, 9);
        if (key === '2') this.enemies.spawnInFront('armored', this.player.position, fwd, 9);
        if (key === '3') this.enemies.spawnInFront('agile', this.player.position, fwd, 9);
        if (key === '4') this.enemies.spawnInFront('boss', this.player.position, fwd, 12);
        if (key === 'p') this.arena.resetProps();
        if (key === 'i') this.toggleSandboxPower();
        if (key === 'c') this.enemies.clearLiveNonDummies();
      },
    });

    this.hudEl = this.mustGet('hud');
    this.titleOverlay = this.mustGet('title-overlay');
    this.settingsDrawer = document.getElementById('settings-drawer');
    this.clashBarWrap = document.getElementById('clash-bar-wrap');
    this.clashFillEl = document.getElementById('clash-fill');
    this.clashPctEl = document.getElementById('clash-pct');
    this.vowOverlay = this.mustGet('vow-overlay');
    this.vowCardsEl = this.mustGet('vow-cards');
    this.vowSubtitleEl = this.mustGet('vow-subtitle');
    this.gameOverOverlay = this.mustGet('gameover-overlay');
    this.sandboxBar = this.mustGet('sandbox-bar');
    this.btnResume = this.mustGet('btn-resume');
    this.modeLabel = this.mustGet('mode-label');
    this.techniqueKanjiEl = document.querySelector('.technique-kanji');
    this.techniqueNameEl = document.querySelector('.technique-name');
    this.zoneBadge = this.mustGet('zone-badge');
    this.hpFill = this.mustGet('hp-fill');
    this.hpTrail = this.mustGet('hp-trail');
    this.hpValue = this.mustGet('hp-value');
    this.ceFill = this.mustGet('ce-fill');
    this.ceValue = this.mustGet('ce-value');
    this.domainFill = this.mustGet('domain-fill');
    this.domainValue = this.mustGet('domain-value');
    this.domainTrack = this.domainFill.parentElement;
    this.waveReadout = this.mustGet('wave-readout');
    this.killsReadout = this.mustGet('kills-readout');
    this.comboReadout = this.mustGet('combo-readout');
    this.reticle = this.mustGet('reticle');
    this.cleaveProgressArc = document.getElementById('cleave-progress-arc') as SVGCircleElement | null;
    this.cleavePrompt = this.mustGet('cleave-prompt');
    this.cleavePromptText = this.mustGet('cleave-prompt-text');
    this.cleaveTargetTag = this.mustGet('cleave-target-tag');
    this.pointerHint = this.mustGet('pointer-hint');
    this.damageVignette = this.mustGet('damage-vignette');
    this.slotDismantle = document.getElementById('slot-dismantle');
    this.slotCleave = document.getElementById('slot-cleave');
    this.slotFire = document.getElementById('slot-fire');
    this.slotFirePct = document.getElementById('slot-fire-pct');
    this.slotWorld = document.getElementById('slot-world');
    this.slotWorldPct = document.getElementById('slot-world-pct');
    this.slotSd = document.getElementById('slot-sd');
    this.slotDomain = document.getElementById('slot-domain');
    this.btnMaxDomain = document.getElementById('btn-max-domain');
    this.btnGraphicsQuality = document.getElementById('btn-graphics-quality') as HTMLButtonElement | null;
    this.btnToggleSound = document.getElementById('btn-toggle-sound');
    this.btnToggleMusic = document.getElementById('btn-toggle-music') as HTMLButtonElement | null;
    this.btnToggleHaptics = document.getElementById('btn-toggle-haptics') as HTMLButtonElement | null;
    this.btnToggleCam = document.getElementById('btn-toggle-cam') as HTMLButtonElement | null;
    this.btnFullscreen = document.getElementById('btn-fullscreen') as HTMLButtonElement | null;
    this.btnTitleFullscreen = document.getElementById('btn-title-fullscreen') as HTMLButtonElement | null;
    this.btnAimAssist = document.getElementById('btn-aim-assist') as HTMLButtonElement | null;
    this.btnSolarSpeed = document.getElementById('btn-solar-speed') as HTMLButtonElement | null;
    this.btnWeather = document.getElementById('btn-weather') as HTMLButtonElement | null;
    this.fullscreenToast = document.getElementById('fullscreen-toast');
    this.gameOverStats = this.mustGet('gameover-stats');

    if (this.btnGraphicsQuality) {
      this.btnGraphicsQuality.textContent = this.post.quality.toUpperCase();
      this.btnGraphicsQuality.classList.toggle('active', this.post.quality !== 'performance');
    }

    if (this.btnToggleHaptics) {
      const on = this.haptics.isEnabled();
      this.btnToggleHaptics.textContent = on ? 'ON' : 'OFF';
      this.btnToggleHaptics.classList.toggle('active', on);
      this.btnToggleHaptics.setAttribute('aria-pressed', String(on));
    }

    this.selectSorcerer(this.loadSavedSorcerer());
    this.bindUi();
    this.syncArenaButtons();
    this.syncFullscreenUi();
    this.exposeDiagnostics();

    this.enemies.setupSandbox();
    this.cameraCtrl.reset(0, this.player.position);

    window.addEventListener('resize', () => this.onResize());
    window.visualViewport?.addEventListener('resize', () => this.onResize());
    document.addEventListener('fullscreenchange', () => {
      this.syncFullscreenUi();
      this.onResize();
    });
    document.addEventListener('webkitfullscreenchange', () => {
      this.syncFullscreenUi();
      this.onResize();
    });

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private mustGet(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing DOM element #${id}`);
    return el;
  }

  private loadSavedArena(): ArenaId {
    try {
      const saved = window.localStorage.getItem(ARENA_STORAGE_KEY);
      if (saved === 'cityscape' || saved === 'forest' || saved === 'savanna' || saved === 'shibuya') {
        return saved;
      }
    } catch {
      /* ignore */
    }
    return 'cityscape';
  }

  private loadSavedSorcerer(): SorcererId {
    try {
      const saved = window.localStorage.getItem(SORCERER_STORAGE_KEY);
      if (
        saved === 'sukuna' ||
        saved === 'yuji' ||
        saved === 'gojo' ||
        saved === 'megumi' ||
        saved === 'geto'
      ) {
        return saved;
      }
    } catch {
      /* ignore */
    }
    return 'sukuna';
  }

  private attachBuildingCrashHook(): void {
    if (!this.arena.cityscape) return;
    this.arena.cityscape.onBuildingCrash = (impactPos, radius) => {
      this.cameraCtrl.addTrauma(0.32);
      this.haptics.pulse('heavy');
      this.vfx.spawnShockwaveRing(impactPos, radius * 1.1, 0xffaa44);
      this.civilians.triggerPanicNear(impactPos, radius * 3.2);
      for (const enemy of this.enemies.enemies) {
        if (!enemy.isAlive) continue;
        const d = Math.hypot(enemy.position.x - impactPos.x, enemy.position.z - impactPos.z);
        if (d <= radius + enemy.radius) {
          const away = enemy.position.clone().sub(impactPos).setY(0).normalize();
          enemy.applyKnockback(away, 14);
          enemy.applyStun(0.8);
          const hitPos = enemy.position.clone().add(new THREE.Vector3(0, enemy.height * 0.5, 0));
          const res = enemy.takeDamage(110, 'cleave');
          this.vfx.spawnDamagePopup(hitPos, `${res.dealt} CRUSHED!`, 'fire');
          if (res.killed) {
            this.kills++;
            this.vfx.spawnDicedShatter(enemy, false, 1.0);
          }
        }
      }
    };
  }

  private selectArena(arenaId: ArenaId): void {
    this.arena.loadArena(arenaId);
    this.attachBuildingCrashHook();
    this.civilians.setEnabled(this.arena.isInfinite(), this.player.position);
    this.vfx.setBaseFogHex(this.arena.getMeta().baseFogHex);
    try {
      window.localStorage.setItem(ARENA_STORAGE_KEY, arenaId);
    } catch {
      /* ignore */
    }
    this.syncArenaButtons();
  }

  public selectSorcerer(id: SorcererId): void {
    if (!this.registry.setActive(id)) return;
    this.player.setSorcererAppearance(id);
    const theme = FP_HAND_THEMES[id];
    this.fpHands.setSorcererTheme(theme.sleeve, theme.orb);
    try {
      window.localStorage.setItem(SORCERER_STORAGE_KEY, id);
    } catch {
      /* ignore */
    }
    this.syncSorcererButtons();
    const active = this.registry.getActive();
    if (active) {
      if (this.techniqueKanjiEl) this.techniqueKanjiEl.textContent = active.kanji;
      if (this.techniqueNameEl) this.techniqueNameEl.textContent = active.meta.sorcererName.toUpperCase();
      this.syncDesktopSlotLabels(active.meta);
    }
  }

  private syncDesktopSlotLabels(meta: ReturnType<ShrineTechnique['getHudState']>['meta']): void {
    const apply = (el: HTMLElement | null, kanji: string, label: string) => {
      if (!el) return;
      const k = el.querySelector('.slot-kanji');
      const l = el.querySelector('.slot-label');
      if (k) k.textContent = kanji;
      if (l) l.textContent = label;
    };
    apply(this.slotDismantle, meta.primary.kanji, meta.primary.label);
    apply(this.slotCleave, meta.secondary.kanji, meta.secondary.label);
    apply(this.slotFire, meta.special1.kanji, meta.special1.label);
    apply(this.slotWorld, meta.special2.kanji, meta.special2.label);
    apply(this.slotDomain, meta.domain.kanji, meta.domain.label);
  }

  private syncArenaButtons(): void {
    document.querySelectorAll<HTMLButtonElement>('.arena-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.arena === this.arena.currentArena);
    });
  }

  private syncSorcererButtons(): void {
    const activeId = this.registry.getActive()?.id;
    document.querySelectorAll<HTMLButtonElement>('.sorc-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.sorcerer === activeId);
    });
  }

  public toggleCameraMode(): void {
    const next = this.cameraCtrl.toggleMode(this.player.position);
    const isFp = next === 'first_person';
    this.player.setBodyVisible(!isFp);
    this.fpHands.setVisible(isFp);
    if (this.btnToggleCam) {
      this.btnToggleCam.textContent = isFp ? '1P' : '3P';
      this.btnToggleCam.setAttribute('aria-pressed', String(isFp));
    }
  }

  private bindUi(): void {
    document.querySelectorAll<HTMLButtonElement>('.sorc-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.sorcerer as SorcererId | undefined;
        if (id) this.selectSorcerer(id);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('.arena-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.arena as ArenaId | undefined;
        if (id) this.selectArena(id);
      });
    });

    document.getElementById('btn-mode-survival')?.addEventListener('click', () => {
      this.audio.unlock();
      this.startGame('survival');
    });
    document.getElementById('btn-mode-sandbox')?.addEventListener('click', () => {
      this.audio.unlock();
      this.startGame('sandbox');
    });
    document.getElementById('btn-resume')?.addEventListener('click', () => {
      this.audio.unlock();
      this.resume();
    });
    document.getElementById('btn-open-settings')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.openSettings();
    });
    document.getElementById('btn-close-settings')?.addEventListener('click', () => this.closeSettings());
    document.getElementById('settings-backdrop')?.addEventListener('click', () => this.closeSettings());
    document.getElementById('btn-settings-resume')?.addEventListener('click', () => this.closeSettings());
    document.getElementById('btn-open-menu')?.addEventListener('click', () => {
      this.pause();
    });
    document.getElementById('btn-retry-survival')?.addEventListener('click', () => {
      this.audio.unlock();
      this.startGame('survival');
    });
    document.getElementById('btn-switch-sandbox')?.addEventListener('click', () => {
      this.audio.unlock();
      this.startGame('sandbox');
    });
    this.btnGraphicsQuality?.addEventListener('click', () => {
      const next = this.post.cycleQuality(window.innerWidth, window.innerHeight);
      if (this.btnGraphicsQuality) {
        this.btnGraphicsQuality.textContent = next.toUpperCase();
        this.btnGraphicsQuality.classList.toggle('active', next !== 'performance');
      }
    });
    this.btnToggleSound?.addEventListener('click', () => {
      this.audio.unlock();
      const muted = this.audio.toggleMute();
      if (this.btnToggleSound) {
        this.btnToggleSound.textContent = muted ? 'OFF' : 'ON';
        this.btnToggleSound.setAttribute('aria-pressed', String(!muted));
        this.btnToggleSound.classList.toggle('active', !muted);
      }
    });
    this.btnToggleMusic?.addEventListener('click', () => {
      this.audio.unlock();
      const on = this.audio.toggleMusic();
      if (this.btnToggleMusic) {
        this.btnToggleMusic.textContent = on ? 'ON' : 'OFF';
        this.btnToggleMusic.setAttribute('aria-pressed', String(on));
        this.btnToggleMusic.classList.toggle('active', on);
      }
    });
    this.btnToggleHaptics?.addEventListener('click', () => {
      const on = this.haptics.toggle();
      if (this.btnToggleHaptics) {
        this.btnToggleHaptics.textContent = on ? 'ON' : 'OFF';
        this.btnToggleHaptics.setAttribute('aria-pressed', String(on));
        this.btnToggleHaptics.classList.toggle('active', on);
      }
    });
    this.btnToggleCam?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.toggleCameraMode();
    });
    this.btnFullscreen?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      void this.toggleFullscreen();
    });
    this.btnTitleFullscreen?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      void this.toggleFullscreen();
    });

    this.btnAimAssist?.addEventListener('click', () => {
      const order: Array<'off' | 'subtle' | 'assist'> = ['off', 'subtle', 'assist'];
      const next = order[(order.indexOf(this.cameraCtrl.aimAssistMode) + 1) % order.length];
      this.cameraCtrl.aimAssistMode = next;
      if (this.btnAimAssist) {
        this.btnAimAssist.textContent = next.toUpperCase();
        this.btnAimAssist.classList.toggle('active', next !== 'off');
      }
    });

    this.btnSolarSpeed?.addEventListener('click', () => {
      const order: SolarSpeedMode[] = ['normal', 'fast', 'paused'];
      const next = order[(order.indexOf(this.arena.getSolarSpeed()) + 1) % order.length];
      this.arena.setSolarSpeed(next);
      if (this.btnSolarSpeed) {
        this.btnSolarSpeed.textContent = next.toUpperCase();
        this.btnSolarSpeed.classList.toggle('active', next !== 'paused');
      }
    });

    this.btnWeather?.addEventListener('click', () => {
      const order: WeatherMode[] = ['clear', 'rain', 'storm'];
      const next = order[(order.indexOf(this.arena.getWeatherMode()) + 1) % order.length];
      this.arena.setWeatherMode(next);
      if (this.btnWeather) {
        this.btnWeather.textContent = next.toUpperCase();
        this.btnWeather.classList.toggle('active', next !== 'clear');
      }
    });

    document.querySelectorAll<HTMLButtonElement>('.time-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.time as TimePreset | undefined;
        if (!preset) return;
        this.arena.setTimePreset(preset);
        this.vfx.setBaseFogHex(this.arena.getCurrentFogHex());
        document.querySelectorAll('.time-preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    document.getElementById('btn-spawn-grunt')?.addEventListener('click', () => {
      this.enemies.spawnInFront('grunt', this.player.position, this.cameraCtrl.getHorizontalForward(), 8.5);
    });
    document.getElementById('btn-spawn-armored')?.addEventListener('click', () => {
      this.enemies.spawnInFront('armored', this.player.position, this.cameraCtrl.getHorizontalForward(), 8.5);
    });
    document.getElementById('btn-spawn-agile')?.addEventListener('click', () => {
      this.enemies.spawnInFront('agile', this.player.position, this.cameraCtrl.getHorizontalForward(), 8.5);
    });
    document.getElementById('btn-spawn-speedster')?.addEventListener('click', () => {
      this.enemies.spawnInFront('speedster', this.player.position, this.cameraCtrl.getHorizontalForward(), 9.5);
    });
    document.getElementById('btn-spawn-finger')?.addEventListener('click', () => {
      this.enemies.spawnInFront('finger_bearer', this.player.position, this.cameraCtrl.getHorizontalForward(), 12.0);
    });
    document.getElementById('btn-spawn-volcano')?.addEventListener('click', () => {
      this.enemies.spawnInFront('volcano_boss', this.player.position, this.cameraCtrl.getHorizontalForward(), 12.5);
    });
    document.getElementById('btn-spawn-soul')?.addEventListener('click', () => {
      this.enemies.spawnInFront('soul_boss', this.player.position, this.cameraCtrl.getHorizontalForward(), 12.5);
    });
    document.getElementById('btn-spawn-forest')?.addEventListener('click', () => {
      this.enemies.spawnInFront('forest_boss', this.player.position, this.cameraCtrl.getHorizontalForward(), 12.5);
    });
    document.getElementById('btn-spawn-boss')?.addEventListener('click', () => {
      this.enemies.spawnInFront('boss', this.player.position, this.cameraCtrl.getHorizontalForward(), 12.5);
    });
    document.getElementById('btn-reset-pillars')?.addEventListener('click', () => {
      this.arena.resetProps();
    });
    this.btnMaxDomain?.addEventListener('click', () => this.toggleSandboxPower());
    document.getElementById('btn-clear-curses')?.addEventListener('click', () => {
      this.enemies.clearLiveNonDummies();
      this.clash.reset();
    });
  }

  public openSettings(): void {
    if (this.state !== 'playing' || !this.settingsDrawer) return;
    this.settingsOpen = true;
    this.state = 'paused';
    this.input.clearInputs();
    this.input.exitPointerLock();
    this.audio.stopCleaveHold();
    this.settingsDrawer.classList.remove('hidden');
  }

  public closeSettings(resumePlay = true): void {
    if (!this.settingsOpen) return;
    this.settingsOpen = false;
    this.settingsDrawer?.classList.add('hidden');
    if (resumePlay && this.state === 'paused') {
      this.state = 'playing';
      this.lastTime = performance.now();
    }
  }

  private isFullscreen(): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
  }

  private syncFullscreenUi(): void {
    const active = this.isFullscreen();
    document.body.classList.toggle('is-fullscreen', active);
    if (this.btnFullscreen) {
      this.btnFullscreen.textContent = active ? '✕ Exit' : '⛶ Enter';
      this.btnFullscreen.setAttribute('aria-pressed', String(active));
      this.btnFullscreen.classList.toggle('active', active);
    }
    if (this.btnTitleFullscreen) {
      this.btnTitleFullscreen.textContent = active ? '✕ Exit Full Screen' : '⛶ Enter Full Screen';
    }
  }

  private showFullscreenToast(message: string): void {
    if (!this.fullscreenToast) return;
    this.fullscreenToast.textContent = message;
    this.fullscreenToast.classList.remove('hidden');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.fullscreenToast?.classList.add('hidden');
      this.toastTimer = null;
    }, 3600);
  }

  private async toggleFullscreen(): Promise<void> {
    const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      if (this.isFullscreen()) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } else if (root.requestFullscreen) {
        await root.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      } else if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
      } else {
        window.scrollTo(0, 1);
        this.showFullscreenToast('Use "Add to Home Screen" for browserless full screen.');
        return;
      }
    } catch {
      try {
        if (!this.isFullscreen() && root.requestFullscreen) await root.requestFullscreen();
      } catch {
        this.showFullscreenToast('Fullscreen was blocked. Tap again to retry.');
      }
    } finally {
      this.syncFullscreenUi();
      this.onResize();
    }
  }

  private toggleSandboxPower(): void {
    this.registry.getActive()?.setMaxPower();
    this.player.infiniteCe = !this.player.infiniteCe;
    if (this.player.infiniteCe) this.player.ce = this.player.maxCe;
    this.btnMaxDomain?.classList.toggle('active', this.player.infiniteCe);
  }

  private getSurvivalUnlocks(): { special1: boolean; domain: boolean; special2: boolean } {
    if (this.mode === 'sandbox') {
      return { special1: true, domain: true, special2: true };
    }
    const w = this.enemies.wave;
    const t = this.survivalElapsedSec;
    return {
      special1: w >= 2 || t >= 45,
      domain: w >= 3 || t >= 90,
      special2: w >= 4 || t >= 150,
    };
  }

  private handleWaveCleared(clearedWave: number): void {
    // Rare & unpredictable Binding Vow: only manifests when the hidden 5–10 minute timer expires!
    if (!this.vows.isVowReadyToManifest()) {
      this.player.heal(25);
      this.player.refundCe(40);
      this.enemies.startNextWaveAfterVow(this.player.position, this.arena.isInfinite());
      return;
    }

    this.vows.rollNextVowTimer();
    this.openBindingVowDraft(clearedWave);
  }

  private openBindingVowDraft(clearedWave: number): void {
    this.state = 'vow';
    this.input.clearInputs();
    this.input.exitPointerLock();
    this.audio.stopCleaveHold();

    const active = this.registry.getActive();
    const activeName = active?.meta.sorcererName ?? 'Sorcerer';
    const nextWave = clearedWave + 1;
    const bossIncoming = nextWave % 3 === 0;
    this.vowSubtitleEl.textContent = bossIncoming
      ? `A rare ${activeName} Binding Vow manifests! Special-Grade Boss approaches on Wave ${nextWave}:`
      : `A rare ${activeName} Binding Vow manifests after Wave ${clearedWave}. Choose one before Wave ${nextWave}:`;

    const choices: BindingVow[] = this.vows.rollChoices(3, active?.id);
    this.vowCardsEl.innerHTML = '';
    for (const vow of choices) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'vow-card';
      card.innerHTML = `
        <div class="vow-card-head">
          <span class="vow-kanji">${vow.kanji}</span>
          <span class="vow-name">${vow.name}</span>
        </div>
        <div class="vow-boon">+ ${vow.boon}</div>
        <div class="vow-price">− ${vow.price}</div>
      `;
      card.addEventListener('click', () => {
        this.audio.unlock();
        this.vows.selectVow(vow.id);
        this.player.applyStatLimits(
          this.vows.modifiers.maxHpMult,
          this.vows.modifiers.maxCeDelta,
          this.vows.modifiers.dashCooldownMult,
        );
        this.player.heal(35);
        this.player.refundCe(45);
        this.vowOverlay.classList.add('hidden');
        this.enemies.startNextWaveAfterVow(this.player.position, this.arena.isInfinite());
        this.state = 'playing';
        this.lastTime = performance.now();
      });
      this.vowCardsEl.appendChild(card);
    }

    this.vowOverlay.classList.remove('hidden');
  }

  public startGame(mode: GameMode): void {
    this.mode = mode;
    this.hasStartedOnce = true;
    this.state = 'playing';
    this.kills = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.survivalElapsedSec = 0;
    this.unlockedTier = mode === 'sandbox' ? 4 : 1;
    this.hitStopTimer = 0;
    this.prevPrimary = false;
    this.prevSecondary = false;
    this.prevFire = false;
    this.prevWorld = false;

    this.vows.reset();
    this.clash.reset();
    this.vfx.clearTransient();
    this.arena.resetProps();
    this.player.reset();
    this.civilians.reset(this.player.position, this.arena.isInfinite());
    this.player.setBodyVisible(this.cameraCtrl.mode === 'third_person');
    this.fpHands.setVisible(this.cameraCtrl.mode === 'first_person');
    this.player.infiniteCe = false;
    this.btnMaxDomain?.classList.remove('active');
    this.registry.getActive()?.reset();
    this.audio.stopCleaveHold();
    this.audio.stopDomainAmbience();
    this.input.clearInputs();

    if (mode === 'sandbox') {
      this.enemies.setupSandbox();
      this.modeLabel.textContent = 'SANDBOX DOJO';
      this.sandboxBar.classList.remove('hidden');
      this.cameraCtrl.reset(0, this.player.position);
    } else {
      this.enemies.startWaveSurvival(this.player.position);
      this.modeLabel.textContent = 'WAVE SURVIVAL';
      this.sandboxBar.classList.add('hidden');
      this.cameraCtrl.reset(0, this.player.position);
    }

    this.titleOverlay.classList.add('hidden');
    this.vowOverlay.classList.add('hidden');
    this.gameOverOverlay.classList.add('hidden');
    this.hudEl.classList.remove('hidden');
  }

  public pause(): void {
    if (this.state !== 'playing' && !this.settingsOpen) return;
    this.settingsOpen = false;
    this.settingsDrawer?.classList.add('hidden');
    this.state = 'paused';
    this.input.clearInputs();
    this.input.exitPointerLock();
    this.audio.stopCleaveHold();
    this.btnResume.classList.toggle('hidden', !this.hasStartedOnce);
    this.titleOverlay.classList.remove('hidden');
  }

  public resume(): void {
    if (this.settingsOpen) {
      this.closeSettings(true);
      return;
    }
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.titleOverlay.classList.add('hidden');
    this.lastTime = performance.now();
  }

  private onResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.resize(w, h);
  }

  private collectTargets(): CombatTarget[] {
    const list: CombatTarget[] = [];
    for (const e of this.enemies.enemies) list.push(e);
    for (const p of this.arena.getActiveProps()) list.push(p);
    return list;
  }

  private syncEnvironmentLighting(): void {
    const isCity = this.arena.isInfinite();
    if (isCity) {
      const solar = sampleCitySolarState(this.arena.getTimeOfDay());
      this.envLighting.syncPosition(this.player.position);
      this.envLighting.applySolarState(solar.sunDir, solar.nightFactor);
    } else {
      this.envLighting.setVisible(false);
    }
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (this.state === 'title') {
      this.titleOrbitAngle += rawDt * 0.14;
      const dist = 12.5;
      this.camera.position.set(
        Math.sin(this.titleOrbitAngle) * dist,
        4.6,
        Math.cos(this.titleOrbitAngle) * dist + 1.5,
      );
      this.camera.lookAt(0, 1.8, -2);
      this.fpHands.setVisible(false);
      this.player.setBodyVisible(true);
      this.vfx.update(rawDt, this.camera, window.innerWidth, window.innerHeight);
      this.arena.update(rawDt, this.player.position);
      this.syncEnvironmentLighting();
      this.vfx.setBaseFogHex(this.arena.getCurrentFogHex());
      this.post.render(rawDt);
      return;
    }

    if (this.state === 'playing') {
      this.tickPlaying(rawDt);
    }

    this.syncEnvironmentLighting();
    this.post.render(rawDt);
    this.enemies.projectLabels(this.camera, window.innerWidth, window.innerHeight);
  };

  private tickPlaying(rawDt: number): void {
    const snap = this.input.consumeSnapshot();
    const activeTech = this.registry.getActive();
    const targets = this.collectTargets();
    const isMoving = Math.abs(snap.moveX) > 0.05 || Math.abs(snap.moveZ) > 0.05;

    const lookSens = this.touch.isVisible() ? 0.0046 : 0.0036;
    if (snap.lookDeltaX !== 0 || snap.lookDeltaY !== 0) {
      this.cameraCtrl.applyLookDelta(snap.lookDeltaX, snap.lookDeltaY, lookSens);
    }

    const techHudPre = activeTech?.getHudState();
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDt;
      this.vfx.update(rawDt * 0.25, this.camera, window.innerWidth, window.innerHeight);
      this.cameraCtrl.update(
        rawDt,
        this.player.position,
        this.player.isDashing(),
        techHudPre?.cleaveProgress ?? 0,
        Boolean(techHudPre?.cleaveHolding),
        isMoving,
        Boolean(techHudPre?.fireArrowCharging || techHudPre?.worldSlashChanting),
      );
      return;
    }

    const dt = rawDt;

    // Progressive Survival Ability Unlocks & Rare 5-10 min Binding Vow timer
    if (this.mode === 'survival') {
      this.survivalElapsedSec += dt;
      this.vows.tickSurvivalTimer(dt);
    }
    const unlocks = this.getSurvivalUnlocks();
    const currentTier = unlocks.special2 ? 4 : unlocks.domain ? 3 : unlocks.special1 ? 2 : 1;
    if (currentTier > this.unlockedTier && activeTech) {
      this.unlockedTier = currentTier;
      const unlockedName =
        currentTier === 2
          ? activeTech.meta.special1.label
          : currentTier === 3
            ? activeTech.meta.domain.label
            : activeTech.meta.special2.label;
      this.vfx.triggerDomainBanner(true, '術式覚醒 · AWAKENED', `${unlockedName} UNLOCKED!`);
      this.haptics.pulse('heavy');
    }

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }

    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer -= dt;
      this.damageVignette.style.opacity = String(Math.max(0, this.damageFlashTimer / 0.25));
    } else {
      this.damageVignette.style.opacity = '0';
    }

    const aim = this.cameraCtrl.getAimData(targets, this.touch.isVisible());
    const castOrigin =
      this.cameraCtrl.mode === 'first_person'
        ? this.camera.position.clone().addScaledVector(aim.direction, 0.75).add(new THREE.Vector3(0, -0.14, 0))
        : this.player.getCastOrigin();

    const ctx: TechniqueContext = {
      playerPos: this.player.position,
      castOrigin,
      playerForward: this.player.getForward(),
      cameraForward: this.cameraCtrl.getCameraForward(),
      aimOrigin: aim.origin,
      aimDirection: aim.direction,
      aimPoint: aim.point,
      cursedEnergy: this.player.ce,
      maxCursedEnergy: this.player.maxCe,
      infiniteCe: this.player.infiniteCe,
      isInfiniteArena: this.arena.isInfinite(),
      vows: this.vows.modifiers,
      consumeCe: (amt) => this.player.consumeCe(amt),
      refundCe: (amt) => this.player.refundCe(amt),
      healPlayer: (amt) => this.player.heal(amt),
      setPlayerInvuln: (dur) => this.player.setInvulnerable(dur),
      triggerPlayerRecoil: (str) => this.player.triggerRecoil(str),
      targets,
      arenaHalfSize: this.arena.halfSize,
      addTrauma: (amt) => this.cameraCtrl.addTrauma(amt),
      triggerHitStop: (dur) => {
        this.hitStopTimer = Math.max(this.hitStopTimer, dur);
        if (dur >= 0.08) {
          this.vfx.triggerMangaImpactFrame(0.095);
          this.post.pulseChromatic(0.016);
          this.haptics.pulse('heavy');
        }
      },
      setPlayerPose: (pose) => {
        this.player.setPose(pose);
        this.fpHands.setPose(pose);
      },
      snapPlayerToward: (pos, dist, stepDt) => this.player.snapToward(pos, dist, stepDt),
      registerComboHit: (killed) => {
        this.comboCount++;
        this.comboTimer = 3.6;
        if (killed) this.kills++;
        this.haptics.pulse(killed ? 'cleave' : 'slash');
        if (this.clash.isClashing()) {
          this.clash.pushPlayerAdvantage(killed ? 14 : 9);
        }
      },
      vfx: this.vfx,
      audio: this.audio,
    };

    // Gojo Limitless Flight Toggle (SPACE on desktop / 浮 FLY pill on mobile)
    if (snap.flightTogglePressed && this.player.canFly()) {
      const flying = this.player.toggleFlight();
      this.audio.playDash();
      this.haptics.pulse('slash');
      this.vfx.spawnShockwaveRing(this.player.position, 4.2, 0x38bdf8);
      this.vfx.spawnDamagePopup(
        this.player.position.clone().add(new THREE.Vector3(0, 2.2, 0)),
        flying ? '無下限 FLIGHT ON' : 'LANDED',
        'world',
      );
    }

    // New Shadow Style: Auto-Countering Simple Domain (Q on desktop / 簡易 SD pill on mobile)
    if (snap.simpleDomainPressed) {
      if (this.player.activateSimpleDomain()) {
        this.audio.playSimpleDomainCounter();
        this.haptics.pulse('counter');
        this.vfx.spawnShockwaveRing(this.player.position, this.player.simpleDomainRadius, 0x7dd3fc);
        this.vfx.spawnDamagePopup(
          this.player.position.clone().add(new THREE.Vector3(0, 2.2, 0)),
          'シン・陰流 簡易領域!',
          'world',
        );
      }
    }

    // Dash (Cursed Step) + Perfect Dodge Black Flash
    const camFwd = this.cameraCtrl.getHorizontalForward();
    const camRight = this.cameraCtrl.getHorizontalRight();
    if (snap.dashPressed) {
      const perfectWindow = this.enemies.isEnemyStrikingNear(this.player.position);
      const moveWorld = new THREE.Vector3()
        .addScaledVector(camRight, snap.moveX)
        .addScaledVector(camFwd, -snap.moveZ);
      if (this.player.tryDash(moveWorld, camFwd)) {
        this.audio.playDash();
        this.haptics.pulse('slash');
        this.cameraCtrl.addTrauma(0.12);
        if (this.vows.modifiers.dashFurnaceBonus > 0) {
          activeTech?.addBonusHeat?.(this.vows.modifiers.dashFurnaceBonus);
        }
        if (perfectWindow) {
          activeTech?.triggerPerfectDodgeZone?.(ctx);
          this.vfx.triggerMangaImpactFrame(0.09);
          this.haptics.pulse('heavy');
        }
      }
    }

    const fireHeld = unlocks.special1 && snap.fireHeld;
    const worldHeld = unlocks.special2 && snap.worldHeld;
    const domainPressed = unlocks.domain && snap.domainPressed;

    if (activeTech) {
      if (snap.primaryHeld && !this.prevPrimary) activeTech.onPrimaryStart(ctx);
      if (!snap.primaryHeld && this.prevPrimary) activeTech.onPrimaryEnd(ctx);

      if (snap.secondaryHeld && !this.prevSecondary) activeTech.onSecondaryStart(ctx);
      if (!snap.secondaryHeld && this.prevSecondary) {
        activeTech.onSecondaryEnd(ctx);
        if (activeTech.id === 'gojo' || activeTech.id === 'megumi') {
          this.arena.cityscape?.applyRubbleBlast(aim.point, 13, 23);
        }
      }

      if (fireHeld && !this.prevFire) activeTech.onFireArrowStart(ctx);
      if (!fireHeld && this.prevFire) {
        activeTech.onFireArrowEnd(ctx);
        this.arena.cityscape?.applyRubbleBlast(aim.point, 15, 25);
        this.civilians.triggerPanicNear(aim.point, 20);
        this.handleVillainCollateral(activeTech.id, aim.point, 7.5);
      }

      if (worldHeld && !this.prevWorld) activeTech.onWorldSlashStart(ctx);
      if (!worldHeld && this.prevWorld) {
        activeTech.onWorldSlashEnd(ctx);
        this.arena.cityscape?.applyRubbleBlast(aim.point, 18, 28);
        this.civilians.triggerPanicNear(aim.point, 24);
        this.handleVillainCollateral(activeTech.id, aim.point, 9.0);
      }

      if (domainPressed) {
        if (this.clash.phase === 'enemy_domain') {
          const hudNow = activeTech.getHudState();
          if (hudNow.domainReady || this.player.infiniteCe || this.player.consumeCe(25)) {
            this.clash.triggerClash(activeTech.accentColor);
            this.vfx.triggerDomainBanner(true, '領域の押し合い', 'DOMAIN CLASH! LAND HITS TO OVERWHELM!');
            this.vfx.triggerMangaImpactFrame(0.11);
            this.cameraCtrl.addTrauma(0.5);
            this.haptics.pulse('heavy');
          }
        } else {
          activeTech.onDomainActivate(ctx);
          this.civilians.triggerPanicNear(this.player.position, 28);
        }
      }

      // Gojo Lapse Blue pulls loose concrete rubble into a swirling vortex!
      if (activeTech.id === 'gojo' && snap.primaryHeld) {
        this.arena.cityscape?.applyRubblePull(aim.point, 13, 28, dt);
      }

      activeTech.update(dt, ctx);
    }
    this.prevPrimary = snap.primaryHeld;
    this.prevSecondary = snap.secondaryHeld;
    this.prevFire = fireHeld;
    this.prevWorld = worldHeld;

    const techHud = activeTech?.getHudState();
    const zoneMult = (techHud?.zoneTimer ?? 0) > 0 ? 1.2 : 1.0;
    const isCleaveHolding = Boolean(techHud?.cleaveHolding);

    this.player.update(
      dt,
      snap.moveX,
      snap.moveZ,
      this.cameraCtrl.yaw,
      this.arena.halfSize,
      isCleaveHolding,
      this.vows.modifiers.ceRegenMult * zoneMult,
      zoneMult,
      this.arena.isInfinite(),
      this.cameraCtrl.pitch,
      snap.ascendInput,
    );

    // Simple Domain visual barrier & auto-counter strikes against intruding curses
    this.vfx.updateSimpleDomainRing(
      this.player.simpleDomainActive,
      this.player.position,
      this.player.simpleDomainRadius,
    );
    this.player.updateSimpleDomainAutoCounter(dt, targets, (intruder, counterDmg) => {
      const hitPos = intruder.position.clone().add(new THREE.Vector3(0, intruder.height * 0.55, 0));
      const outDir = intruder.position.clone().sub(this.player.position).setY(0).normalize();
      intruder.applyKnockback?.(outDir, 16);
      intruder.applyStun?.(0.5);
      const res = intruder.takeDamage(counterDmg, 'cleave', hitPos);
      this.vfx.spawnSimpleDomainCounterSlash(this.player.position, intruder.position);
      this.vfx.spawnDamagePopup(hitPos, `${res.dealt} 簡易領域 COUNTER!`, 'world');
      this.audio.playSimpleDomainCounter();
      this.haptics.pulse('counter');
      this.cameraCtrl.addTrauma(0.18);
      this.comboCount++;
      this.comboTimer = 3.6;
      if (res.killed) {
        this.kills++;
        this.vfx.spawnDicedShatter(intruder, false, 1.0);
      }
    });

    const applyPlayerDamage = (dmg: number) => {
      if (this.mode === 'sandbox' && this.player.infiniteCe) return;
      const scaled = Math.round(dmg * this.vows.modifiers.enemyDamageTakenMult);
      if (this.player.takeDamage(scaled)) {
        this.damageFlashTimer = 0.25;
        this.cameraCtrl.addTrauma(0.28);
        this.haptics.pulse('cleave');
        if (this.player.hp <= 0 && this.mode === 'survival') this.triggerGameOver();
      }
    };

    this.enemies.update(
      dt,
      this.mode,
      this.player.position,
      this.arena.halfSize,
      applyPlayerDamage,
      (clearedWave) => this.handleWaveCleared(clearedWave),
      this.arena.isInfinite(),
      (domainEv) => {
        if (
          this.clash.startEnemyDomain(
            domainEv.ownerId,
            domainEv.origin,
            26,
            domainEv.titleJp ?? '領域展開',
            domainEv.titleEn ?? 'ENEMY DOMAIN',
            domainEv.colorHex,
          )
        ) {
          this.vfx.triggerDomainBanner(
            true,
            domainEv.titleJp ?? '領域展開',
            `${domainEv.titleEn ?? 'ENEMY DOMAIN'} · USE SIMPLE DOMAIN OR CLASH!`,
          );
          this.cameraCtrl.addTrauma(0.45);
          this.haptics.pulse('heavy');
          this.civilians.triggerPanicNear(domainEv.origin, 32);
        }
      },
      (deadEnemy) => {
        this.clash.cancelIfOwnerDead(deadEnemy.id);
        const sorcId = activeTech?.id;
        if (sorcId === 'yuji' || sorcId === 'gojo' || sorcId === 'megumi') {
          if (this.civilians.checkHeroicRescue(deadEnemy.position)) {
            this.player.refundCe(15);
            this.vfx.spawnDamagePopup(
              this.player.position.clone().add(new THREE.Vector3(0, 2.3, 0)),
              '+15 CE RESCUE!',
              'world',
            );
          }
        }
      },
      this.player.simpleDomainActive,
    );

    // Update Domain Clash tug-of-war & split-sky dome visuals
    const clashEvent = this.clash.update(dt, this.player.position, this.player.simpleDomainActive);
    if (clashEvent) {
      if (clashEvent.type === 'player_won') {
        this.vfx.triggerMangaImpactFrame(0.12);
        this.vfx.triggerDomainBanner(true, '領域崩壊', 'ENEMY DOMAIN SHATTERED! BOSS IN CT BURNOUT');
        this.vfx.spawnShockwaveRing(this.player.position, 24, activeTech?.accentColor ?? 0x38bdf8);
        this.haptics.pulse('clash_win');
        this.cameraCtrl.addTrauma(0.6);
        this.player.refundCe(40);
        const owner = this.enemies.enemies.find((e) => e.id === clashEvent.ownerId);
        owner?.applyStun(5.0);
      } else if (clashEvent.type === 'enemy_won') {
        this.vfx.triggerDomainBanner(true, '領域敗北', 'DOMAIN OVERWHELMED!');
        applyPlayerDamage(22);
      } else if (clashEvent.type === 'enemy_tick') {
        applyPlayerDamage(10);
      }
    }
    this.vfx.updateEnemyDomainVisuals(
      this.clash.isEnemyDomainActive(),
      this.clash.center,
      this.clash.radius,
      this.clash.enemyColorHex,
      this.clash.isClashing(),
      this.clash.playerColorHex,
      this.clash.clashBalance,
    );

    // Weaponized Physics Rubble (flying building debris deals collateral damage to curses!)
    this.arena.cityscape?.updateLooseRubble(dt, targets, (target, hitPos, dir) => {
      target.applyKnockback?.(dir, 14);
      target.applyStun?.(0.45);
      const res = target.takeDamage(65, 'cleave', hitPos);
      this.vfx.spawnDamagePopup(hitPos, `${res.dealt} RUBBLE!`, 'fire');
      this.haptics.pulse('cleave');
      this.comboCount++;
      this.comboTimer = 3.6;
      if (res.killed) {
        this.kills++;
        this.vfx.spawnDicedShatter(target, false, 1.0);
      }
    });

    // Reactive Endless City Civilians
    if (this.arena.isInfinite()) {
      const threats = this.enemies.enemies.filter((e) => e.isAlive && !e.isDummy).map((e) => e.position);
      this.civilians.update(dt, this.player.position, threats);
    }

    // Adaptive Procedural Battle Music
    const intensity = this.clash.isEnemyDomainActive()
      ? 'clash'
      : this.enemies.hasLivingBoss()
        ? 'boss'
        : 'normal';
    this.audio.setMusicIntensity(intensity);
    this.audio.updateMusic(dt, true);

    this.arena.update(dt, this.player.position);
    this.vfx.setBaseFogHex(this.arena.getCurrentFogHex());
    this.cameraCtrl.update(
      dt,
      this.player.position,
      this.player.isDashing(),
      techHud?.cleaveProgress ?? 0,
      isCleaveHolding,
      isMoving,
      Boolean(techHud?.fireArrowCharging || techHud?.worldSlashChanting),
    );
    this.fpHands.update(
      dt,
      isMoving,
      techHud?.fireArrowCharging ? techHud.fireArrowCharge : techHud?.cleaveProgress ?? 0,
    );
    this.vfx.update(dt, this.camera, window.innerWidth, window.innerHeight);

    this.syncHud(snap.pointerLocked, unlocks);
  }

  private handleVillainCollateral(sorcId: SorcererId, center: THREE.Vector3, radius: number): void {
    if (sorcId !== 'sukuna' && sorcId !== 'geto') return;
    const caught = this.civilians.checkBlastCasualties(center, radius);
    if (caught > 0) {
      this.registry.getActive()?.addBonusHeat?.(caught * 12);
      this.vfx.spawnDamagePopup(
        center.clone().add(new THREE.Vector3(0, 2.4, 0)),
        `SHIBUYA COLLATERAL ×${caught}`,
        'fire',
      );
    }
  }

  private triggerGameOver(): void {
    this.state = 'gameover';
    this.input.clearInputs();
    this.input.exitPointerLock();
    this.audio.stopCleaveHold();
    this.audio.stopDomainAmbience();
    this.gameOverStats.textContent = `Wave ${this.enemies.wave} · ${this.kills} KO · ${this.vows.getChosen().length} Vows`;
    this.gameOverOverlay.classList.remove('hidden');
  }

  private syncHud(
    pointerLocked: boolean,
    unlocks = { special1: true, domain: true, special2: true },
  ): void {
    const hpPct = (this.player.hp / this.player.maxHp) * 100;
    const cePct = (this.player.ce / this.player.maxCe) * 100;
    this.hpFill.style.width = `${hpPct}%`;
    this.hpTrail.style.width = `${hpPct}%`;
    this.hpValue.textContent = `${Math.ceil(this.player.hp)} / ${this.player.maxHp}`;
    this.ceFill.style.width = `${cePct}%`;
    this.ceValue.textContent = this.player.infiniteCe
      ? '∞'
      : `${Math.floor(this.player.ce)} / ${this.player.maxCe}`;

    const techHud = this.registry.getActive()?.getHudState();
    if (!techHud) return;

    this.zoneBadge.classList.toggle('hidden', techHud.zoneTimer <= 0);
    if (techHud.zoneTimer > 0) this.zoneBadge.textContent = `黒閃 ${techHud.zoneTimer.toFixed(0)}s`;

    // Domain Clash Tug-of-War HUD bar
    if (this.clashBarWrap) {
      const showClash = this.clash.isClashing();
      this.clashBarWrap.classList.toggle('hidden', !showClash);
      if (showClash) {
        const pct = Math.round(this.clash.clashBalance);
        if (this.clashFillEl) this.clashFillEl.style.width = `${pct}%`;
        if (this.clashPctEl) this.clashPctEl.textContent = `${pct}%`;
      }
    }

    const domainPct = techHud.domainActive
      ? 100
      : techHud.domainBurnoutRemaining > 0
        ? 0
        : techHud.domainMeter;
    this.domainFill.style.width = `${Math.min(100, domainPct)}%`;
    this.domainValue.textContent = techHud.domainActive
      ? techHud.thermobaricReady
        ? `${techHud.domainTimeRemaining.toFixed(1)}s · 開 FUGA!`
        : techHud.domainDustLevel !== undefined && techHud.domainDustLevel > 5
          ? `${techHud.domainTimeRemaining.toFixed(1)}s · DUST ${Math.floor(techHud.domainDustLevel)}%`
          : `${techHud.domainTimeRemaining.toFixed(1)}s`
      : techHud.domainBurnoutRemaining > 0
        ? `BURNOUT ${Math.ceil(techHud.domainBurnoutRemaining)}s`
        : `${Math.floor(techHud.domainMeter)}%`;
    this.domainTrack?.classList.toggle('ready', techHud.domainReady || techHud.domainActive);

    const sector = this.arena.getSectorLabel();
    this.waveReadout.textContent =
      this.mode === 'sandbox'
        ? sector
          ? `DOJO · ${sector}`
          : 'DOJO'
        : sector
          ? `W${this.enemies.wave} · ${sector}`
          : `WAVE ${this.enemies.wave}`;
    this.killsReadout.textContent = `${this.kills} KO`;
    this.comboReadout.textContent = `${this.comboCount} HIT`;
    this.comboReadout.classList.toggle('combo-hidden', this.comboCount < 2);

    this.reticle.classList.toggle('cleave-ready', techHud.cleaveInRange && !techHud.cleaveHolding);
    this.reticle.classList.toggle('cleave-holding', techHud.cleaveHolding);
    this.reticle.classList.toggle('cleave-sweet', techHud.cleaveInSweetSpot);
    if (this.cleaveProgressArc) {
      const activeProg = techHud.fireArrowCharging
        ? techHud.fireArrowCharge
        : techHud.worldSlashChanting
          ? techHud.special2Charge
          : techHud.cleaveProgress;
      this.cleaveProgressArc.style.strokeDashoffset = (RETICLE_ARC_LEN * (1 - activeProg)).toFixed(2);
    }

    if (techHud.fireArrowCharging) {
      this.cleavePrompt.classList.remove('hidden');
      this.cleavePromptText.textContent =
        techHud.fireArrowCharge >= 0.99
          ? 'MAX OUTPUT 100% — RELEASE!'
          : `OVERCHARGING ${Math.round(techHud.fireArrowCharge * 100)}%`;
      this.cleaveTargetTag.textContent = techHud.thermobaricReady
        ? '竈・開 THERMOBARIC IGNITION'
        : `${techHud.meta.special1.label} · RELEASE TO FIRE`;
    } else if (techHud.worldSlashChanting && techHud.special2Charge > 0) {
      this.cleavePrompt.classList.remove('hidden');
      this.cleavePromptText.textContent =
        techHud.special2Charge >= 0.99
          ? 'MAX OUTPUT 100% — RELEASE!'
          : `OVERCHARGING ${Math.round(techHud.special2Charge * 100)}%`;
      this.cleaveTargetTag.textContent = `${techHud.meta.special2.label} · RELEASE TO FIRE`;
    } else if (techHud.cleaveInSweetSpot) {
      this.cleavePrompt.classList.remove('hidden');
      this.cleavePromptText.textContent = 'RELEASE FOR 黒閃 BLACK FLASH!';
      this.cleaveTargetTag.textContent = techHud.cleaveTargetName.toUpperCase();
    } else if (techHud.cleaveHolding) {
      this.cleavePrompt.classList.remove('hidden');
      this.cleavePromptText.textContent =
        techHud.cleaveProgress >= 0.99
          ? 'MAX 100% — RELEASE!'
          : `CHARGING ${Math.round(techHud.cleaveProgress * 100)}%`;
      this.cleaveTargetTag.textContent = techHud.cleaveTargetName.toUpperCase();
    } else if (techHud.cleaveInRange && techHud.cleaveTargetName && !['REVERSAL: RED', 'MAX ELEPHANT'].includes(techHud.cleaveTargetName)) {
      this.cleavePrompt.classList.remove('hidden');
      this.cleavePromptText.textContent = this.touch.isVisible()
        ? `HOLD ${techHud.meta.secondary.label}`
        : 'HOLD RMB / E';
      this.cleaveTargetTag.textContent =
        techHud.cleaveTargetArmor >= 0.4
          ? `${techHud.cleaveTargetName.toUpperCase()} · BREAKS ARMOR`
          : techHud.cleaveTargetName.toUpperCase();
    } else {
      this.cleavePrompt.classList.add('hidden');
    }

    this.slotCleave?.classList.toggle('ready', techHud.cleaveInRange && !techHud.cleaveHolding);
    this.slotCleave?.classList.toggle('active', techHud.cleaveHolding);
    this.slotFire?.classList.toggle('ability-locked', !unlocks.special1);
    this.slotFire?.classList.toggle('ready', unlocks.special1 && (techHud.fireArrowReady || Boolean(techHud.thermobaricReady)));
    if (this.slotFirePct) {
      this.slotFirePct.textContent = !unlocks.special1
        ? '🔒 W2'
        : techHud.thermobaricReady
          ? '開 READY'
          : `${Math.floor(techHud.furnaceMeter)}%`;
    }
    this.slotWorld?.classList.toggle('ability-locked', !unlocks.special2);
    this.slotWorld?.classList.toggle('domain-ready', unlocks.special2 && techHud.worldSlashReady);
    if (this.slotWorldPct) {
      this.slotWorldPct.textContent = !unlocks.special2 ? '🔒 W4' : `${Math.floor(techHud.worldSlashMeter)}%`;
    }
    this.slotSd?.classList.toggle('ready', this.player.simpleDomainActive);
    this.slotDomain?.classList.toggle('ability-locked', !unlocks.domain);
    this.slotDomain?.classList.toggle(
      'domain-ready',
      unlocks.domain && (techHud.domainReady || techHud.domainActive || this.clash.phase === 'enemy_domain'),
    );

    const showHint = !this.touch.isVisible() && !pointerLocked && this.state === 'playing';
    this.pointerHint.classList.toggle('hidden', !showHint);

    this.touch.syncHud(
      techHud,
      this.player.getDashCooldownRatio(),
      this.player.canFly(),
      this.player.isFlying,
      this.player.simpleDomainActive,
      this.player.simpleDomainCooldown,
      unlocks,
    );
  }

  private exposeDiagnostics(): void {
    (window as unknown as { __JJK_GAME__: () => Record<string, unknown> }).__JJK_GAME__ = () => ({
      state: this.state,
      mode: this.mode,
      settingsOpen: this.settingsOpen,
      sorcerer: this.registry.getActive()?.id,
      arena: this.arena.currentArena,
      sector: this.arena.getSectorLabel(),
      timeOfDay: this.arena.getTimeOfDay(),
      timeLabel: this.arena.getTimeLabel(),
      weather: this.arena.getWeatherMode(),
      graphicsQuality: this.post.quality,
      clashPhase: this.clash.phase,
      clashBalance: this.clash.clashBalance,
      unlockedTier: this.unlockedTier,
      civiliansActive: this.civilians.civilians.filter((c) => c.alive).length,
      cameraMode: this.cameraCtrl.mode,
      aimAssistMode: this.cameraCtrl.aimAssistMode,
      isFlying: this.player.isFlying,
      altitude: Number(this.player.position.y.toFixed(2)),
      simpleDomainActive: this.player.simpleDomainActive,
      hp: this.player.hp,
      ce: this.player.ce,
      enemyCount: this.enemies.enemies.length,
      kills: this.kills,
      wave: this.enemies.wave,
      vowsChosen: this.vows.getChosen().length,
      touchUiVisible: this.touch.isVisible(),
      ...this.registry.getActive()?.getHudState(),
    });
  }

  public destroy(): void {
    cancelAnimationFrame(this.rafId);
    this.post.dispose();
    this.envLighting.dispose();
  }
}
