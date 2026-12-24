import type { TechniqueHudState } from '../techniques/CursedTechnique';

const CLEAVE_ARC_LEN = 245.04; // 2 * pi * 39
const DOMAIN_ARC_LEN = 219.91; // 2 * pi * 35

export interface TouchSnapshot {
  moveX: number;
  moveZ: number;
  lookDeltaX: number;
  lookDeltaY: number;
  primaryHeld: boolean;
  secondaryHeld: boolean;
  dashPressed: boolean;
  domainPressed: boolean;
}

/**
 * Multi-touch mobile controller supporting simultaneous:
 * - Left virtual analog joystick
 * - Right-side touch-drag camera rotation
 * - Primary Dismantle tap/hold action button (with slight sweep-aim while held)
 * - Secondary Cleave touch-and-hold action button with radial charge ring
 * - Dash (Cursed Step) & Domain Expansion (Malevolent Shrine) action buttons
 */
export class TouchControls {
  private readonly touchLayer: HTMLElement;
  private readonly lookZone: HTMLElement;
  private readonly joystickZone: HTMLElement;
  private readonly joystickKnob: HTMLElement;
  private readonly btnDismantle: HTMLButtonElement;
  private readonly btnCleave: HTMLButtonElement;
  private readonly btnDash: HTMLButtonElement;
  private readonly btnDomain: HTMLButtonElement;
  private readonly btnToggleTouch: HTMLButtonElement;
  private readonly cleaveProgressCircle: SVGCircleElement | null;
  private readonly cleaveBadge: HTMLElement | null;
  private readonly domainProgressCircle: SVGCircleElement | null;
  private readonly dashCdOverlay: HTMLElement | null;
  private readonly desktopStrip: HTMLElement | null;

  private enabled = false;

  // Independent pointer IDs for true multi-touch
  private joystickPointerId: number | null = null;
  private joystickCenterX = 0;
  private joystickCenterY = 0;
  private readonly maxRadius = 46;

  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;

  private dismantlePointerId: number | null = null;
  private dismantleLastX = 0;
  private dismantleLastY = 0;

  private cleavePointerId: number | null = null;
  private cleaveLastX = 0;
  private cleaveLastY = 0;

  private moveX = 0;
  private moveZ = 0;
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private primaryHeld = false;
  private secondaryHeld = false;
  private dashQueued = false;
  private domainQueued = false;

  private onFirstGesture?: () => void;

  constructor(onFirstGesture?: () => void) {
    this.onFirstGesture = onFirstGesture;

    this.touchLayer = this.mustGet('touch-layer');
    this.lookZone = this.mustGet('look-zone');
    this.joystickZone = this.mustGet('joystick-zone');
    this.joystickKnob = this.mustGet('joystick-knob');
    this.btnDismantle = this.mustGet('btn-touch-dismantle') as HTMLButtonElement;
    this.btnCleave = this.mustGet('btn-touch-cleave') as HTMLButtonElement;
    this.btnDash = this.mustGet('btn-touch-dash') as HTMLButtonElement;
    this.btnDomain = this.mustGet('btn-touch-domain') as HTMLButtonElement;
    this.btnToggleTouch = this.mustGet('btn-toggle-touch') as HTMLButtonElement;
    this.cleaveProgressCircle = document.getElementById(
      'touch-cleave-progress',
    ) as SVGCircleElement | null;
    this.cleaveBadge = document.getElementById('touch-cleave-badge');
    this.domainProgressCircle = document.getElementById(
      'touch-domain-progress',
    ) as SVGCircleElement | null;
    this.dashCdOverlay = document.getElementById('touch-dash-cd');
    this.desktopStrip = document.getElementById('desktop-ability-strip');

    // Auto-detect touch devices or narrow mobile viewports
    const isTouchLikely =
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
      (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) ||
      (typeof window !== 'undefined' && window.innerWidth <= 900);

    this.setTouchVisible(isTouchLikely);
    this.bindEvents();
  }

  private mustGet(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing required touch DOM element #${id}`);
    return el;
  }

  public isVisible(): boolean {
    return this.enabled;
  }

  public setTouchVisible(visible: boolean): void {
    this.enabled = visible;
    this.touchLayer.classList.toggle('hidden', !visible);
    if (this.desktopStrip) {
      this.desktopStrip.classList.toggle('hidden', visible);
    }
    this.btnToggleTouch.textContent = visible ? 'Touch UI: ON' : 'Touch UI: OFF';
    this.btnToggleTouch.setAttribute('aria-pressed', String(visible));
    if (!visible) {
      this.resetStates();
    }
  }

  public toggleTouchVisible(): boolean {
    this.setTouchVisible(!this.enabled);
    return this.enabled;
  }

  public resetStates(): void {
    this.joystickPointerId = null;
    this.lookPointerId = null;
    this.dismantlePointerId = null;
    this.cleavePointerId = null;
    this.moveX = 0;
    this.moveZ = 0;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.primaryHeld = false;
    this.secondaryHeld = false;
    this.dashQueued = false;
    this.domainQueued = false;
    this.joystickKnob.style.transform = 'translate(0px, 0px)';
    this.joystickZone.classList.remove('active');
    this.btnDismantle.classList.remove('pressed');
    this.btnCleave.classList.remove('pressed', 'holding');
    this.btnDash.classList.remove('pressed');
    this.btnDomain.classList.remove('pressed');
  }

  private notifyGesture(): void {
    this.onFirstGesture?.();
  }

  private bindEvents(): void {
    // Prevent long-press browser context menu on touch controls
    this.touchLayer.addEventListener('contextmenu', (e) => e.preventDefault());

    // Toggle button
    this.btnToggleTouch.addEventListener('click', (e) => {
      e.stopPropagation();
      this.notifyGesture();
      this.toggleTouchVisible();
    });

    // --- Virtual Joystick ---
    this.joystickZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.notifyGesture();
      if (this.joystickPointerId !== null) return;
      this.joystickPointerId = e.pointerId;
      this.joystickZone.setPointerCapture?.(e.pointerId);
      const rect = this.joystickZone.getBoundingClientRect();
      this.joystickCenterX = rect.left + rect.width * 0.5;
      this.joystickCenterY = rect.top + rect.height * 0.44;
      this.joystickZone.classList.add('active');
      this.updateJoystick(e.clientX, e.clientY);
    });

    this.joystickZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joystickPointerId) return;
      e.preventDefault();
      this.updateJoystick(e.clientX, e.clientY);
    });

    const releaseJoystick = (e: PointerEvent) => {
      if (e.pointerId !== this.joystickPointerId) return;
      this.joystickPointerId = null;
      this.moveX = 0;
      this.moveZ = 0;
      this.joystickKnob.style.transform = 'translate(0px, 0px)';
      this.joystickZone.classList.remove('active');
    };
    this.joystickZone.addEventListener('pointerup', releaseJoystick);
    this.joystickZone.addEventListener('pointercancel', releaseJoystick);

    // --- Open Screen Look-Drag Zone ---
    this.lookZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.notifyGesture();
      if (this.lookPointerId !== null) return;
      this.lookPointerId = e.pointerId;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      this.lookZone.setPointerCapture?.(e.pointerId);
    });

    this.lookZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.lookLastX;
      const dy = e.clientY - this.lookLastY;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      this.lookDeltaX += dx * 1.4;
      this.lookDeltaY += dy * 1.1;
    });

    const releaseLook = (e: PointerEvent) => {
      if (e.pointerId !== this.lookPointerId) return;
      this.lookPointerId = null;
    };
    this.lookZone.addEventListener('pointerup', releaseLook);
    this.lookZone.addEventListener('pointercancel', releaseLook);

    // --- Dismantle Action Button (Tap or Hold + subtle thumb sweep aiming) ---
    this.btnDismantle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.notifyGesture();
      if (this.dismantlePointerId !== null) return;
      this.dismantlePointerId = e.pointerId;
      this.dismantleLastX = e.clientX;
      this.dismantleLastY = e.clientY;
      this.primaryHeld = true;
      this.btnDismantle.classList.add('pressed');
      this.btnDismantle.setPointerCapture?.(e.pointerId);
    });

    this.btnDismantle.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.dismantlePointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.dismantleLastX;
      const dy = e.clientY - this.dismantleLastY;
      this.dismantleLastX = e.clientX;
      this.dismantleLastY = e.clientY;
      this.lookDeltaX += dx * 0.65;
      this.lookDeltaY += dy * 0.5;
    });

    const releaseDismantle = (e: PointerEvent) => {
      if (e.pointerId !== this.dismantlePointerId) return;
      this.dismantlePointerId = null;
      this.primaryHeld = false;
      this.btnDismantle.classList.remove('pressed');
    };
    this.btnDismantle.addEventListener('pointerup', releaseDismantle);
    this.btnDismantle.addEventListener('pointercancel', releaseDismantle);
    this.btnDismantle.addEventListener('lostpointercapture', releaseDismantle);

    // --- Cleave Touch & Hold Button ---
    this.btnCleave.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.notifyGesture();
      if (this.cleavePointerId !== null) return;
      this.cleavePointerId = e.pointerId;
      this.cleaveLastX = e.clientX;
      this.cleaveLastY = e.clientY;
      this.secondaryHeld = true;
      this.btnCleave.classList.add('pressed');
      this.btnCleave.setPointerCapture?.(e.pointerId);
    });

    this.btnCleave.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.cleavePointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.cleaveLastX;
      const dy = e.clientY - this.cleaveLastY;
      this.cleaveLastX = e.clientX;
      this.cleaveLastY = e.clientY;
      this.lookDeltaX += dx * 0.45;
      this.lookDeltaY += dy * 0.35;
    });

    const releaseCleave = (e: PointerEvent) => {
      if (e.pointerId !== this.cleavePointerId) return;
      this.cleavePointerId = null;
      this.secondaryHeld = false;
      this.btnCleave.classList.remove('pressed', 'holding');
    };
    this.btnCleave.addEventListener('pointerup', releaseCleave);
    this.btnCleave.addEventListener('pointercancel', releaseCleave);
    this.btnCleave.addEventListener('lostpointercapture', releaseCleave);

    // --- Dash (Cursed Step) Button ---
    this.btnDash.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.notifyGesture();
      this.dashQueued = true;
      this.btnDash.classList.add('pressed');
    });
    const releaseDash = () => this.btnDash.classList.remove('pressed');
    this.btnDash.addEventListener('pointerup', releaseDash);
    this.btnDash.addEventListener('pointercancel', releaseDash);

    // --- Domain Expansion (Malevolent Shrine) Button ---
    this.btnDomain.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.notifyGesture();
      this.domainQueued = true;
      this.btnDomain.classList.add('pressed');
    });
    const releaseDomain = () => this.btnDomain.classList.remove('pressed');
    this.btnDomain.addEventListener('pointerup', releaseDomain);
    this.btnDomain.addEventListener('pointercancel', releaseDomain);
  }

  private updateJoystick(clientX: number, clientY: number): void {
    let dx = clientX - this.joystickCenterX;
    let dy = clientY - this.joystickCenterY;
    const dist = Math.hypot(dx, dy);
    if (dist > this.maxRadius) {
      dx = (dx / dist) * this.maxRadius;
      dy = (dy / dist) * this.maxRadius;
    }
    this.joystickKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    const deadzone = 0.1;
    const nx = dx / this.maxRadius;
    const ny = dy / this.maxRadius;
    this.moveX = Math.abs(nx) < deadzone ? 0 : nx;
    this.moveZ = Math.abs(ny) < deadzone ? 0 : ny;
  }

  public consumeSnapshot(): TouchSnapshot {
    const snap: TouchSnapshot = {
      moveX: this.moveX,
      moveZ: this.moveZ,
      lookDeltaX: this.lookDeltaX,
      lookDeltaY: this.lookDeltaY,
      primaryHeld: this.primaryHeld,
      secondaryHeld: this.secondaryHeld,
      dashPressed: this.dashQueued,
      domainPressed: this.domainQueued,
    };
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.dashQueued = false;
    this.domainQueued = false;
    return snap;
  }

  public syncHud(hud: TechniqueHudState, dashCooldownRatio: number): void {
    // Cleave button ring & range glow
    this.btnCleave.classList.toggle('in-range', hud.cleaveInRange && !hud.cleaveHolding);
    this.btnCleave.classList.toggle('holding', hud.cleaveHolding);
    if (this.cleaveProgressCircle) {
      const offset = CLEAVE_ARC_LEN * (1 - Math.max(0, Math.min(1, hud.cleaveProgress)));
      this.cleaveProgressCircle.style.strokeDashoffset = offset.toFixed(2);
    }
    if (this.cleaveBadge) {
      if (hud.cleaveHolding) {
        this.cleaveBadge.textContent = `${Math.round(hud.cleaveProgress * 100)}%`;
      } else if (hud.cleaveInRange) {
        this.cleaveBadge.textContent = 'HOLD!';
      } else {
        this.cleaveBadge.textContent = 'CLOSE';
      }
    }

    // Domain button radial meter
    this.btnDomain.classList.toggle('ready', hud.domainReady && !hud.domainActive);
    if (this.domainProgressCircle) {
      const frac = hud.domainActive ? 1 : Math.max(0, Math.min(1, hud.domainMeter / 100));
      const offset = DOMAIN_ARC_LEN * (1 - frac);
      this.domainProgressCircle.style.strokeDashoffset = offset.toFixed(2);
    }

    // Dash cooldown overlay
    if (this.dashCdOverlay) {
      this.dashCdOverlay.style.height = `${Math.round(Math.max(0, Math.min(1, dashCooldownRatio)) * 100)}%`;
    }
  }
}
