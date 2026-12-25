import type { TechniqueHudState } from '../techniques/CursedTechnique';

const CLEAVE_ARC_LEN = 245.04; // 2 * pi * 39
const DOMAIN_ARC_LEN = 219.91; // 2 * pi * 35
const OUTER_ARC_LEN = 188.5; // 2 * pi * 30

export interface TouchSnapshot {
  moveX: number;
  moveZ: number;
  lookDeltaX: number;
  lookDeltaY: number;
  primaryHeld: boolean;
  secondaryHeld: boolean;
  fireHeld: boolean;
  worldHeld: boolean;
  dashPressed: boolean;
  domainPressed: boolean;
  flightTogglePressed: boolean;
  simpleDomainPressed: boolean;
}

/**
 * Multi-touch mobile controller with a clean 2-ring ergonomic action arc:
 * Inner arc: Dismantle (解), Cleave (捌), Dash (步), Domain Expansion (領域)
 * Outer arc: Special 1 (竈), Special 2 (断)
 * Left auxiliary pills: Simple Domain (簡易 SD) & Gojo Limitless Flight (浮 FLY)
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
  private readonly btnFire: HTMLButtonElement;
  private readonly btnWorld: HTMLButtonElement;
  private readonly btnFly: HTMLButtonElement | null;
  private readonly btnSimpleDomain: HTMLButtonElement | null;
  private readonly btnToggleTouch: HTMLButtonElement | null;

  private readonly cleaveProgressCircle: SVGCircleElement | null;
  private readonly cleaveBadge: HTMLElement | null;
  private readonly domainProgressCircle: SVGCircleElement | null;
  private readonly fireProgressCircle: SVGCircleElement | null;
  private readonly worldProgressCircle: SVGCircleElement | null;
  private readonly dashCdOverlay: HTMLElement | null;
  private readonly desktopStrip: HTMLElement | null;

  private enabled = false;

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

  private firePointerId: number | null = null;
  private fireLastX = 0;
  private fireLastY = 0;

  private moveX = 0;
  private moveZ = 0;
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private primaryHeld = false;
  private secondaryHeld = false;
  private fireHeld = false;
  private worldHeld = false;
  private dashQueued = false;
  private domainQueued = false;
  private flightToggleQueued = false;
  private simpleDomainQueued = false;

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
    this.btnFire = this.mustGet('btn-touch-fire') as HTMLButtonElement;
    this.btnWorld = this.mustGet('btn-touch-world') as HTMLButtonElement;
    this.btnFly = document.getElementById('btn-touch-fly') as HTMLButtonElement | null;
    this.btnSimpleDomain = document.getElementById('btn-touch-sd') as HTMLButtonElement | null;
    this.btnToggleTouch = document.getElementById('btn-toggle-touch') as HTMLButtonElement | null;

    this.cleaveProgressCircle = document.getElementById(
      'touch-cleave-progress',
    ) as SVGCircleElement | null;
    this.cleaveBadge = document.getElementById('touch-cleave-badge');
    this.domainProgressCircle = document.getElementById(
      'touch-domain-progress',
    ) as SVGCircleElement | null;
    this.fireProgressCircle = document.getElementById(
      'touch-fire-progress',
    ) as SVGCircleElement | null;
    this.worldProgressCircle = document.getElementById(
      'touch-world-progress',
    ) as SVGCircleElement | null;
    this.dashCdOverlay = document.getElementById('touch-dash-cd');
    this.desktopStrip = document.getElementById('desktop-ability-strip');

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
    if (this.desktopStrip) this.desktopStrip.classList.toggle('hidden', visible);
    if (this.btnToggleTouch) {
      this.btnToggleTouch.textContent = visible ? 'ON' : 'OFF';
      this.btnToggleTouch.setAttribute('aria-pressed', String(visible));
      this.btnToggleTouch.classList.toggle('active', visible);
    }
    if (!visible) this.resetStates();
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
    this.firePointerId = null;
    this.moveX = 0;
    this.moveZ = 0;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.primaryHeld = false;
    this.secondaryHeld = false;
    this.fireHeld = false;
    this.worldHeld = false;
    this.dashQueued = false;
    this.domainQueued = false;
    this.flightToggleQueued = false;
    this.simpleDomainQueued = false;
    this.joystickKnob.style.transform = 'translate(0px, 0px)';
    this.joystickZone.classList.remove('active');
    this.btnDismantle.classList.remove('pressed');
    this.btnCleave.classList.remove('pressed', 'holding', 'sweet-spot', 'max-charge');
    this.btnDash.classList.remove('pressed');
    this.btnDomain.classList.remove('pressed');
    this.btnFire.classList.remove('pressed', 'max-charge', 'thermobaric-ready');
    this.btnWorld.classList.remove('pressed', 'max-charge');
  }

  private notifyGesture(): void {
    this.onFirstGesture?.();
  }

  private bindEvents(): void {
    this.touchLayer.addEventListener('contextmenu', (e) => e.preventDefault());

    this.btnToggleTouch?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.notifyGesture();
      this.toggleTouchVisible();
    });

    this.btnFly?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.notifyGesture();
      this.flightToggleQueued = true;
    });

    this.btnSimpleDomain?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.notifyGesture();
      this.simpleDomainQueued = true;
    });

    // Virtual Joystick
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

    // Look Drag Zone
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
      this.lookDeltaX += (e.clientX - this.lookLastX) * 1.4;
      this.lookDeltaY += (e.clientY - this.lookLastY) * 1.1;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
    });
    const releaseLook = (e: PointerEvent) => {
      if (e.pointerId !== this.lookPointerId) return;
      this.lookPointerId = null;
    };
    this.lookZone.addEventListener('pointerup', releaseLook);
    this.lookZone.addEventListener('pointercancel', releaseLook);

    // Dismantle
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
      this.lookDeltaX += (e.clientX - this.dismantleLastX) * 0.65;
      this.lookDeltaY += (e.clientY - this.dismantleLastY) * 0.5;
      this.dismantleLastX = e.clientX;
      this.dismantleLastY = e.clientY;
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

    // Cleave Touch & Hold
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
      this.lookDeltaX += (e.clientX - this.cleaveLastX) * 0.45;
      this.lookDeltaY += (e.clientY - this.cleaveLastY) * 0.35;
      this.cleaveLastX = e.clientX;
      this.cleaveLastY = e.clientY;
    });
    const releaseCleave = (e: PointerEvent) => {
      if (e.pointerId !== this.cleavePointerId) return;
      this.cleavePointerId = null;
      this.secondaryHeld = false;
      this.btnCleave.classList.remove('pressed', 'holding', 'sweet-spot');
    };
    this.btnCleave.addEventListener('pointerup', releaseCleave);
    this.btnCleave.addEventListener('pointercancel', releaseCleave);
    this.btnCleave.addEventListener('lostpointercapture', releaseCleave);

    // Fire Arrow (Hold to draw, release to launch)
    this.btnFire.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.notifyGesture();
      if (this.firePointerId !== null) return;
      this.firePointerId = e.pointerId;
      this.fireLastX = e.clientX;
      this.fireLastY = e.clientY;
      this.fireHeld = true;
      this.btnFire.classList.add('pressed');
      this.btnFire.setPointerCapture?.(e.pointerId);
    });
    this.btnFire.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.firePointerId) return;
      e.preventDefault();
      this.lookDeltaX += (e.clientX - this.fireLastX) * 0.6;
      this.lookDeltaY += (e.clientY - this.fireLastY) * 0.45;
      this.fireLastX = e.clientX;
      this.fireLastY = e.clientY;
    });
    const releaseFire = (e: PointerEvent) => {
      if (e.pointerId !== this.firePointerId) return;
      this.firePointerId = null;
      this.fireHeld = false;
      this.btnFire.classList.remove('pressed');
    };
    this.btnFire.addEventListener('pointerup', releaseFire);
    this.btnFire.addEventListener('pointercancel', releaseFire);
    this.btnFire.addEventListener('lostpointercapture', releaseFire);

    // World Cutting Slash / Hollow Purple / Black Flash / Uzumaki (Hold to Overcharge!)
    this.btnWorld.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.notifyGesture();
      this.worldHeld = true;
      this.btnWorld.classList.add('pressed');
      this.btnWorld.setPointerCapture?.(e.pointerId);
    });
    const releaseWorld = () => {
      this.worldHeld = false;
      this.btnWorld.classList.remove('pressed');
    };
    this.btnWorld.addEventListener('pointerup', releaseWorld);
    this.btnWorld.addEventListener('pointercancel', releaseWorld);
    this.btnWorld.addEventListener('lostpointercapture', releaseWorld);

    // Dash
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

    // Domain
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
      fireHeld: this.fireHeld,
      worldHeld: this.worldHeld,
      dashPressed: this.dashQueued,
      domainPressed: this.domainQueued,
      flightTogglePressed: this.flightToggleQueued,
      simpleDomainPressed: this.simpleDomainQueued,
    };
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.dashQueued = false;
    this.domainQueued = false;
    this.flightToggleQueued = false;
    this.simpleDomainQueued = false;
    return snap;
  }

  private setBtnText(btn: HTMLElement, kanji: string, sub: string): void {
    const k = btn.querySelector('.touch-kanji');
    const s = btn.querySelector('.touch-sub');
    if (k && k.textContent !== kanji) k.textContent = kanji;
    if (s && s.textContent !== sub) s.textContent = sub;
  }

  public syncHud(
    hud: TechniqueHudState,
    dashCooldownRatio: number,
    canFly = false,
    isFlying = false,
    simpleDomainActive = false,
    simpleDomainCooldown = 0,
    unlocks: { special1: boolean; domain: boolean; special2: boolean } = {
      special1: true,
      domain: true,
      special2: true,
    },
  ): void {
    // Sync dynamic sorcerer kanji & labels on all 5 technique buttons
    this.setBtnText(this.btnDismantle, hud.meta.primary.kanji, hud.meta.primary.label);
    this.setBtnText(this.btnCleave, hud.meta.secondary.kanji, hud.meta.secondary.label);
    this.setBtnText(
      this.btnFire,
      unlocks.special1 ? (hud.thermobaricReady ? '開' : hud.meta.special1.kanji) : '🔒',
      !unlocks.special1
        ? 'W2'
        : hud.fireArrowCharging && hud.fireArrowCharge >= 0.99
          ? 'MAX!'
          : hud.thermobaricReady
            ? 'IGNITE!'
            : hud.meta.special1.label,
    );
    this.setBtnText(
      this.btnWorld,
      unlocks.special2 ? hud.meta.special2.kanji : '🔒',
      !unlocks.special2
        ? 'W4'
        : hud.worldSlashChanting && hud.special2Charge >= 0.99
          ? 'MAX!'
          : hud.meta.special2.label,
    );
    this.setBtnText(
      this.btnDomain,
      unlocks.domain ? hud.meta.domain.kanji : '🔒',
      !unlocks.domain
        ? 'W3'
        : hud.domainBurnoutRemaining > 0
          ? `${Math.ceil(hud.domainBurnoutRemaining)}s`
          : hud.meta.domain.label,
    );

    this.btnFire.classList.toggle('ability-locked', !unlocks.special1);
    this.btnDomain.classList.toggle('ability-locked', !unlocks.domain);
    this.btnWorld.classList.toggle('ability-locked', !unlocks.special2);

    this.btnCleave.classList.toggle('in-range', hud.cleaveInRange && !hud.cleaveHolding);
    this.btnCleave.classList.toggle('holding', hud.cleaveHolding);
    this.btnCleave.classList.toggle('sweet-spot', hud.cleaveInSweetSpot);
    this.btnCleave.classList.toggle('max-charge', hud.cleaveHolding && hud.cleaveProgress >= 0.99);
    if (this.cleaveProgressCircle) {
      const offset = CLEAVE_ARC_LEN * (1 - Math.max(0, Math.min(1, hud.cleaveProgress)));
      this.cleaveProgressCircle.style.strokeDashoffset = offset.toFixed(2);
    }
    if (this.cleaveBadge) {
      if (hud.cleaveInSweetSpot) this.cleaveBadge.textContent = '黒閃 NOW!';
      else if (hud.cleaveHolding && hud.cleaveProgress >= 0.99) this.cleaveBadge.textContent = 'MAX!';
      else if (hud.cleaveHolding) this.cleaveBadge.textContent = `${Math.round(hud.cleaveProgress * 100)}%`;
      else if (hud.cleaveInRange) this.cleaveBadge.textContent = 'HOLD!';
      else this.cleaveBadge.textContent = 'CLOSE';
    }

    this.btnDomain.classList.toggle('ready', hud.domainReady && !hud.domainActive);
    if (this.domainProgressCircle) {
      const frac = hud.domainActive
        ? 1
        : hud.domainBurnoutRemaining > 0
          ? 0
          : Math.max(0, Math.min(1, hud.domainMeter / 100));
      this.domainProgressCircle.style.strokeDashoffset = (DOMAIN_ARC_LEN * (1 - frac)).toFixed(2);
    }

    this.btnFire.classList.toggle('ready', hud.fireArrowReady);
    this.btnFire.classList.toggle('max-charge', hud.fireArrowCharging && hud.fireArrowCharge >= 0.99);
    this.btnFire.classList.toggle('thermobaric-ready', Boolean(hud.thermobaricReady));
    if (this.fireProgressCircle) {
      const frac = hud.fireArrowCharging
        ? hud.fireArrowCharge
        : Math.max(0, Math.min(1, hud.furnaceMeter / 100));
      this.fireProgressCircle.style.strokeDashoffset = (OUTER_ARC_LEN * (1 - frac)).toFixed(2);
    }

    this.btnWorld.classList.toggle('ready', hud.worldSlashReady);
    this.btnWorld.classList.toggle('max-charge', hud.worldSlashChanting && hud.special2Charge >= 0.99);
    if (this.worldProgressCircle) {
      const frac = hud.worldSlashChanting
        ? Math.max(0.15, hud.special2Charge)
        : Math.max(0, Math.min(1, hud.worldSlashMeter / 100));
      this.worldProgressCircle.style.strokeDashoffset = (OUTER_ARC_LEN * (1 - frac)).toFixed(2);
    }

    if (this.dashCdOverlay) {
      this.dashCdOverlay.style.height = `${Math.round(Math.max(0, Math.min(1, dashCooldownRatio)) * 100)}%`;
    }

    if (this.btnFly) {
      this.btnFly.classList.toggle('hidden', !canFly);
      this.btnFly.classList.toggle('active', isFlying);
      this.btnFly.textContent = isFlying ? '浮 FLYING' : '浮 FLY';
    }
    if (this.btnSimpleDomain) {
      this.btnSimpleDomain.classList.toggle('active', simpleDomainActive);
      this.btnSimpleDomain.classList.toggle('on-cd', !simpleDomainActive && simpleDomainCooldown > 0);
      this.btnSimpleDomain.textContent = simpleDomainActive
        ? '簡易 ACTIVE'
        : simpleDomainCooldown > 0
          ? `簡易 ${Math.ceil(simpleDomainCooldown)}s`
          : '簡易 SD';
    }
  }
}
