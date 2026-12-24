import * as THREE from 'three';
import { SoundEngine } from '../audio/SoundEngine';
import { EnemyManager } from '../entities/EnemyManager';
import { Player } from '../entities/Player';
import {
  TechniqueRegistry,
  type CombatTarget,
  type TechniqueContext,
} from '../techniques/CursedTechnique';
import { ShrineTechnique } from '../techniques/ShrineTechnique';
import { VfxManager } from '../vfx/VfxManager';
import { ShibuyaArena } from '../world/ShibuyaArena';
import { CameraController } from './CameraController';
import { InputManager } from './InputManager';
import { TouchControls } from './TouchControls';

export type GameMode = 'survival' | 'sandbox';
type GameState = 'title' | 'playing' | 'paused' | 'gameover';

const RETICLE_ARC_LEN = 226.19; // 2 * pi * 36

/**
 * Orchestrates rendering, fixed-clamped simulation, hit-stop impact frames,
 * technique lifecycle, Wave Survival / Sandbox modes, and responsive desktop + mobile HUD.
 */
export class GameEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cameraCtrl: CameraController;
  private readonly audio: SoundEngine;
  private readonly touch: TouchControls;
  private readonly input: InputManager;
  private readonly arena: ShibuyaArena;
  private readonly player: Player;
  private readonly enemies: EnemyManager;
  private readonly vfx: VfxManager;
  private readonly registry: TechniqueRegistry;
  private readonly shrine: ShrineTechnique;

  private state: GameState = 'title';
  private mode: GameMode = 'survival';
  private hasStartedOnce = false;
  private lastTime = 0;
  private hitStopTimer = 0;
  private damageFlashTimer = 0;
  private prevPrimary = false;
  private prevSecondary = false;
  private kills = 0;
  private comboCount = 0;
  private comboTimer = 0;
  private titleOrbitAngle = 0.25;
  private rafId = 0;

  // HUD DOM refs
  private readonly hudEl: HTMLElement;
  private readonly titleOverlay: HTMLElement;
  private readonly gameOverOverlay: HTMLElement;
  private readonly sandboxBar: HTMLElement;
  private readonly btnResume: HTMLElement;
  private readonly modeLabel: HTMLElement;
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
  private readonly slotCleave: HTMLElement | null;
  private readonly slotDomain: HTMLElement | null;
  private readonly btnMaxDomain: HTMLElement | null;
  private readonly btnToggleSound: HTMLElement | null;
  private readonly btnFullscreen: HTMLButtonElement | null;
  private readonly btnTitleFullscreen: HTMLButtonElement | null;
  private readonly fullscreenToast: HTMLElement | null;
  private readonly gameOverStats: HTMLElement;
  private toastTimer: number | null = null;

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
    this.camera = new THREE.PerspectiveCamera(
      58,
      window.innerWidth / window.innerHeight,
      0.1,
      180,
    );
    this.cameraCtrl = new CameraController(this.camera);
    this.audio = new SoundEngine();

    this.arena = new ShibuyaArena(this.scene);
    this.player = new Player(this.scene);
    this.enemies = new EnemyManager(this.scene);
    this.vfx = new VfxManager(this.scene);

    this.registry = new TechniqueRegistry();
    this.shrine = new ShrineTechnique();
    this.registry.register(this.shrine);

    this.touch = new TouchControls(() => this.audio.unlock());
    this.input = new InputManager(this.canvas, this.touch, {
      isPlaying: () => this.state === 'playing',
      onFirstGesture: () => this.audio.unlock(),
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
        if (key === 'p') this.arena.resetPillars();
        if (key === 'i') this.toggleSandboxPower();
        if (key === 'c') this.enemies.clearLiveNonDummies();
      },
    });

    // Grab HUD elements
    this.hudEl = this.mustGet('hud');
    this.titleOverlay = this.mustGet('title-overlay');
    this.gameOverOverlay = this.mustGet('gameover-overlay');
    this.sandboxBar = this.mustGet('sandbox-bar');
    this.btnResume = this.mustGet('btn-resume');
    this.modeLabel = this.mustGet('mode-label');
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
    this.cleaveProgressArc = document.getElementById(
      'cleave-progress-arc',
    ) as SVGCircleElement | null;
    this.cleavePrompt = this.mustGet('cleave-prompt');
    this.cleavePromptText = this.mustGet('cleave-prompt-text');
    this.cleaveTargetTag = this.mustGet('cleave-target-tag');
    this.pointerHint = this.mustGet('pointer-hint');
    this.damageVignette = this.mustGet('damage-vignette');
    this.slotCleave = document.getElementById('slot-cleave');
    this.slotDomain = document.getElementById('slot-domain');
    this.btnMaxDomain = document.getElementById('btn-max-domain');
    this.btnToggleSound = document.getElementById('btn-toggle-sound');
    this.btnFullscreen = document.getElementById('btn-fullscreen') as HTMLButtonElement | null;
    this.btnTitleFullscreen = document.getElementById(
      'btn-title-fullscreen',
    ) as HTMLButtonElement | null;
    this.fullscreenToast = document.getElementById('fullscreen-toast');
    this.gameOverStats = this.mustGet('gameover-stats');

    this.bindUi();
    this.syncFullscreenUi();
    this.exposeDiagnostics();

    // Populate background arena for lively title screen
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

  private bindUi(): void {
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
    this.btnToggleSound?.addEventListener('click', () => {
      this.audio.unlock();
      const muted = this.audio.toggleMute();
      if (this.btnToggleSound) {
        this.btnToggleSound.textContent = muted ? 'Sound: OFF' : 'Sound: ON';
        this.btnToggleSound.setAttribute('aria-pressed', String(!muted));
      }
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

    // Sandbox tappable quick-bar
    document.getElementById('btn-spawn-grunt')?.addEventListener('click', () => {
      this.enemies.spawnInFront('grunt', this.player.position, this.cameraCtrl.getHorizontalForward(), 8.5);
    });
    document.getElementById('btn-spawn-armored')?.addEventListener('click', () => {
      this.enemies.spawnInFront('armored', this.player.position, this.cameraCtrl.getHorizontalForward(), 8.5);
    });
    document.getElementById('btn-spawn-agile')?.addEventListener('click', () => {
      this.enemies.spawnInFront('agile', this.player.position, this.cameraCtrl.getHorizontalForward(), 8.5);
    });
    document.getElementById('btn-reset-pillars')?.addEventListener('click', () => {
      this.arena.resetPillars();
    });
    this.btnMaxDomain?.addEventListener('click', () => {
      this.toggleSandboxPower();
    });
    document.getElementById('btn-clear-curses')?.addEventListener('click', () => {
      this.enemies.clearLiveNonDummies();
    });
  }

  private isFullscreen(): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
  }

  private syncFullscreenUi(): void {
    const active = this.isFullscreen();
    document.body.classList.toggle('is-fullscreen', active);
    if (this.btnFullscreen) {
      this.btnFullscreen.textContent = active ? '✕ Exit' : '⛶ Full';
      this.btnFullscreen.setAttribute('aria-pressed', String(active));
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
    const doc = document as Document & {
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    try {
      if (this.isFullscreen()) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else {
        if (root.requestFullscreen) {
          // navigationUI: 'hide' hides Android system nav & status bars completely
          await root.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
        } else if (root.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen();
        } else {
          window.scrollTo(0, 1);
          this.showFullscreenToast(
            'Fullscreen API unavailable in this browser. Use "Add to Home Screen" for full screen.',
          );
          return;
        }
      }
    } catch {
      // Fallback without options object if older browser rejects navigationUI option
      try {
        if (!this.isFullscreen() && root.requestFullscreen) {
          await root.requestFullscreen();
        }
      } catch {
        this.showFullscreenToast('Fullscreen was blocked by the browser. Tap again to retry.');
      }
    } finally {
      this.syncFullscreenUi();
      this.onResize();
    }
  }

  private toggleSandboxPower(): void {
    this.shrine.setDomainMeter(100);
    this.player.infiniteCe = !this.player.infiniteCe;
    if (this.player.infiniteCe) {
      this.player.ce = this.player.maxCe;
    }
    this.btnMaxDomain?.classList.toggle('active', this.player.infiniteCe);
  }

  public startGame(mode: GameMode): void {
    this.mode = mode;
    this.hasStartedOnce = true;
    this.state = 'playing';
    this.kills = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.hitStopTimer = 0;
    this.prevPrimary = false;
    this.prevSecondary = false;

    this.vfx.clearTransient();
    this.arena.resetPillars();
    this.player.reset();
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
      this.enemies.startWaveSurvival();
      this.modeLabel.textContent = 'WAVE SURVIVAL';
      this.sandboxBar.classList.add('hidden');
      this.cameraCtrl.reset(0, this.player.position);
    }

    this.titleOverlay.classList.add('hidden');
    this.gameOverOverlay.classList.add('hidden');
    this.hudEl.classList.remove('hidden');
  }

  public pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.clearInputs();
    this.input.exitPointerLock();
    this.audio.stopCleaveHold();
    this.btnResume.classList.toggle('hidden', !this.hasStartedOnce);
    this.titleOverlay.classList.remove('hidden');
  }

  public resume(): void {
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
    this.renderer.setSize(w, h);
  }

  private collectTargets(): CombatTarget[] {
    const list: CombatTarget[] = [];
    for (const e of this.enemies.enemies) list.push(e);
    for (const p of this.arena.pillars) list.push(p);
    return list;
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
      this.vfx.update(rawDt, this.camera, window.innerWidth, window.innerHeight);
      this.arena.update(rawDt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.state === 'playing') {
      this.tickPlaying(rawDt);
    }

    this.renderer.render(this.scene, this.camera);
    this.enemies.projectLabels(this.camera, window.innerWidth, window.innerHeight);
  };

  private tickPlaying(rawDt: number): void {
    const snap = this.input.consumeSnapshot();
    const activeTech = this.registry.getActive();
    const targets = this.collectTargets();

    // Always allow smooth camera aiming even during hit-stop
    const lookSens = this.touch.isVisible() ? 0.0046 : 0.0036;
    if (snap.lookDeltaX !== 0 || snap.lookDeltaY !== 0) {
      this.cameraCtrl.applyLookDelta(snap.lookDeltaX, snap.lookDeltaY, lookSens);
    }

    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDt;
      this.vfx.update(rawDt * 0.25, this.camera, window.innerWidth, window.innerHeight);
      this.cameraCtrl.update(
        rawDt,
        this.player.position,
        this.player.isDashing(),
        this.shrine.getCleaveProgress(),
        Boolean(this.shrine.getActiveCleaveTarget()),
      );
      return;
    }

    const dt = rawDt;

    // Combo decay
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }

    // Damage flash decay
    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer -= dt;
      this.damageVignette.style.opacity = String(Math.max(0, this.damageFlashTimer / 0.25));
    } else {
      this.damageVignette.style.opacity = '0';
    }

    // Dash (Cursed Step)
    const camFwd = this.cameraCtrl.getHorizontalForward();
    const camRight = this.cameraCtrl.getHorizontalRight();
    if (snap.dashPressed) {
      const moveWorld = new THREE.Vector3()
        .addScaledVector(camRight, snap.moveX)
        .addScaledVector(camFwd, -snap.moveZ);
      if (this.player.tryDash(moveWorld, camFwd)) {
        this.audio.playDash();
        this.cameraCtrl.addTrauma(0.12);
      }
    }

    // Build aim ray (with gentle magnetic assist when mobile Touch UI is on)
    const aim = this.cameraCtrl.getAimData(targets, this.touch.isVisible());
    const ctx: TechniqueContext = {
      playerPos: this.player.position,
      castOrigin: this.player.getCastOrigin(),
      playerForward: this.player.getForward(),
      cameraForward: this.cameraCtrl.getCameraForward(),
      aimOrigin: aim.origin,
      aimDirection: aim.direction,
      aimPoint: aim.point,
      cursedEnergy: this.player.ce,
      maxCursedEnergy: this.player.maxCe,
      infiniteCe: this.player.infiniteCe,
      consumeCe: (amt) => this.player.consumeCe(amt),
      refundCe: (amt) => this.player.refundCe(amt),
      targets,
      arenaHalfSize: this.arena.halfSize,
      addTrauma: (amt) => this.cameraCtrl.addTrauma(amt),
      triggerHitStop: (dur) => {
        this.hitStopTimer = Math.max(this.hitStopTimer, dur);
      },
      setPlayerPose: (pose) => this.player.setPose(pose),
      snapPlayerToward: (pos, dist, stepDt) => this.player.snapToward(pos, dist, stepDt),
      registerComboHit: (killed) => {
        this.comboCount++;
        this.comboTimer = 3.6;
        if (killed) this.kills++;
      },
      vfx: this.vfx,
      audio: this.audio,
    };

    // Route unified button edges to active CursedTechnique
    if (activeTech) {
      if (snap.primaryHeld && !this.prevPrimary) activeTech.onPrimaryStart(ctx);
      if (!snap.primaryHeld && this.prevPrimary) activeTech.onPrimaryEnd(ctx);

      if (snap.secondaryHeld && !this.prevSecondary) activeTech.onSecondaryStart(ctx);
      if (!snap.secondaryHeld && this.prevSecondary) activeTech.onSecondaryEnd(ctx);

      if (snap.domainPressed) activeTech.onDomainActivate(ctx);
      activeTech.update(dt, ctx);
    }
    this.prevPrimary = snap.primaryHeld;
    this.prevSecondary = snap.secondaryHeld;

    const isCleaveHolding = Boolean(this.shrine.getActiveCleaveTarget());
    this.player.update(
      dt,
      snap.moveX,
      snap.moveZ,
      this.cameraCtrl.yaw,
      this.arena.halfSize,
      isCleaveHolding,
    );

    this.enemies.update(
      dt,
      this.mode,
      this.player.position,
      this.arena.halfSize,
      (dmg) => {
        if (this.mode === 'sandbox' && this.player.infiniteCe) return;
        if (this.player.takeDamage(dmg)) {
          this.damageFlashTimer = 0.25;
          this.cameraCtrl.addTrauma(0.28);
          if (this.player.hp <= 0 && this.mode === 'survival') {
            this.triggerGameOver();
          }
        }
      },
      () => {
        this.player.heal(35);
        this.player.refundCe(40);
      },
    );

    this.arena.update(dt);
    this.cameraCtrl.update(
      dt,
      this.player.position,
      this.player.isDashing(),
      this.shrine.getCleaveProgress(),
      isCleaveHolding,
    );
    this.vfx.update(dt, this.camera, window.innerWidth, window.innerHeight);

    this.syncHud(snap.pointerLocked);
  }

  private triggerGameOver(): void {
    this.state = 'gameover';
    this.input.clearInputs();
    this.input.exitPointerLock();
    this.audio.stopCleaveHold();
    this.audio.stopDomainAmbience();
    this.gameOverStats.textContent = `Wave ${this.enemies.wave} · ${this.kills} Exorcised`;
    this.gameOverOverlay.classList.remove('hidden');
  }

  private syncHud(pointerLocked: boolean): void {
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

    const domainPct = techHud.domainActive ? 100 : techHud.domainMeter;
    this.domainFill.style.width = `${Math.min(100, domainPct)}%`;
    this.domainValue.textContent = techHud.domainActive
      ? `${techHud.domainTimeRemaining.toFixed(1)}s`
      : `${Math.floor(techHud.domainMeter)}%`;
    this.domainTrack?.classList.toggle('ready', techHud.domainReady || techHud.domainActive);

    this.waveReadout.textContent =
      this.mode === 'sandbox' ? 'DOJO' : `WAVE ${this.enemies.wave}`;
    this.killsReadout.textContent = `${this.kills} KO`;
    this.comboReadout.textContent = `${this.comboCount} HIT`;
    this.comboReadout.classList.toggle('combo-hidden', this.comboCount < 2);

    // Center reticle & Cleave ring
    this.reticle.classList.toggle('cleave-ready', techHud.cleaveInRange && !techHud.cleaveHolding);
    this.reticle.classList.toggle('cleave-holding', techHud.cleaveHolding);
    if (this.cleaveProgressArc) {
      const offset = RETICLE_ARC_LEN * (1 - techHud.cleaveProgress);
      this.cleaveProgressArc.style.strokeDashoffset = offset.toFixed(2);
    }

    if (techHud.cleaveHolding) {
      this.cleavePrompt.classList.remove('hidden');
      this.cleavePromptText.textContent = `CLEAVING ${Math.round(techHud.cleaveProgress * 100)}%`;
      this.cleaveTargetTag.textContent = techHud.cleaveTargetName.toUpperCase();
    } else if (techHud.cleaveInRange) {
      this.cleavePrompt.classList.remove('hidden');
      this.cleavePromptText.textContent = this.touch.isVisible() ? 'HOLD CLEAVE' : 'HOLD RMB / E';
      this.cleaveTargetTag.textContent =
        techHud.cleaveTargetArmor >= 0.4
          ? `${techHud.cleaveTargetName.toUpperCase()} · BREAKS ARMOR`
          : techHud.cleaveTargetName.toUpperCase();
    } else {
      this.cleavePrompt.classList.add('hidden');
    }

    // Desktop ability slots
    this.slotCleave?.classList.toggle('ready', techHud.cleaveInRange && !techHud.cleaveHolding);
    this.slotCleave?.classList.toggle('active', techHud.cleaveHolding);
    this.slotDomain?.classList.toggle('domain-ready', techHud.domainReady || techHud.domainActive);

    // Pointer lock subtle hint on desktop only
    const showHint = !this.touch.isVisible() && !pointerLocked && this.state === 'playing';
    this.pointerHint.classList.toggle('hidden', !showHint);

    // Sync mobile touch action button rings & glow states
    this.touch.syncHud(techHud, this.player.getDashCooldownRatio());
  }

  private exposeDiagnostics(): void {
    (window as unknown as { __JJK_GAME__: () => Record<string, unknown> }).__JJK_GAME__ = () => ({
      state: this.state,
      mode: this.mode,
      hp: this.player.hp,
      ce: this.player.ce,
      playerPos: {
        x: Number(this.player.position.x.toFixed(2)),
        z: Number(this.player.position.z.toFixed(2)),
      },
      enemyCount: this.enemies.enemies.length,
      kills: this.kills,
      wave: this.enemies.wave,
      activeSlashes: this.shrine.getActiveSlashCount(),
      touchUiVisible: this.touch.isVisible(),
      ...this.shrine.getHudState(),
    });
  }

  public destroy(): void {
    cancelAnimationFrame(this.rafId);
  }
}
