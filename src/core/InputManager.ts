import type { TouchControls } from './TouchControls';

export interface InputSnapshot {
  moveX: number;
  moveZ: number;
  ascendInput: number;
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
  pointerLocked: boolean;
}

export interface InputCallbacks {
  onMenuToggle?: () => void;
  onCameraToggle?: () => void;
  onSandboxHotkey?: (key: '1' | '2' | '3' | '4' | 'p' | 'i' | 'c') => void;
  onFirstGesture?: () => void;
  isPlaying: () => boolean;
}

export class InputManager {
  private readonly keys = new Set<string>();
  private mousePrimary = false;
  private mouseSecondary = false;
  private mouseLookX = 0;
  private mouseLookY = 0;
  private draggingLook = false;
  private dragLastX = 0;
  private dragLastY = 0;
  private dashQueued = false;
  private domainQueued = false;
  private flightToggleQueued = false;
  private simpleDomainQueued = false;
  private pointerLocked = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly touch: TouchControls,
    private readonly callbacks: InputCallbacks,
  ) {
    this.bindEvents();
  }

  public clearInputs(): void {
    this.keys.clear();
    this.mousePrimary = false;
    this.mouseSecondary = false;
    this.mouseLookX = 0;
    this.mouseLookY = 0;
    this.draggingLook = false;
    this.dashQueued = false;
    this.domainQueued = false;
    this.flightToggleQueued = false;
    this.simpleDomainQueued = false;
    this.touch.resetStates();
  }

  public exitPointerLock(): void {
    try {
      if (document.pointerLockElement) document.exitPointerLock?.();
    } catch {
      /* ignore */
    }
  }

  public tryRequestPointerLock(): void {
    if (this.touch.isVisible() || !this.callbacks.isPlaying()) return;
    try {
      if (document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
        const result = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (result && typeof result.catch === 'function') result.catch(() => {});
      }
    } catch {
      /* ignore */
    }
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      this.callbacks.onFirstGesture?.();
      const code = e.code;

      if (code === 'Escape' || code === 'KeyM') {
        this.callbacks.onMenuToggle?.();
        return;
      }

      if (!this.callbacks.isPlaying()) return;

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }

      if (!this.keys.has(code)) {
        if (code === 'ShiftLeft' || code === 'ShiftRight') {
          this.dashQueued = true;
        }
        if (code === 'Space') {
          this.flightToggleQueued = true;
        }
        if (code === 'KeyQ') this.simpleDomainQueued = true;
        if (code === 'KeyR') this.domainQueued = true;
        if (code === 'KeyV') this.callbacks.onCameraToggle?.();
        if (code === 'Digit1') this.callbacks.onSandboxHotkey?.('1');
        if (code === 'Digit2') this.callbacks.onSandboxHotkey?.('2');
        if (code === 'Digit3') this.callbacks.onSandboxHotkey?.('3');
        if (code === 'Digit4') this.callbacks.onSandboxHotkey?.('4');
        if (code === 'KeyP') this.callbacks.onSandboxHotkey?.('p');
        if (code === 'KeyI') this.callbacks.onSandboxHotkey?.('i');
        if (code === 'KeyC') this.callbacks.onSandboxHotkey?.('c');
      }

      this.keys.add(code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => this.clearInputs());

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (!this.pointerLocked) {
        this.mousePrimary = false;
        this.mouseSecondary = false;
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('mousedown', (e) => {
      this.callbacks.onFirstGesture?.();
      if (!this.callbacks.isPlaying() || this.touch.isVisible()) return;
      if (!this.pointerLocked) {
        this.tryRequestPointerLock();
        this.draggingLook = true;
        this.dragLastX = e.clientX;
        this.dragLastY = e.clientY;
      }
      if (e.button === 0) this.mousePrimary = true;
      if (e.button === 2) this.mouseSecondary = true;
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mousePrimary = false;
      if (e.button === 2) this.mouseSecondary = false;
      this.draggingLook = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.callbacks.isPlaying() || this.touch.isVisible()) return;
      if (this.pointerLocked) {
        this.mouseLookX += e.movementX || 0;
        this.mouseLookY += e.movementY || 0;
      } else if (this.draggingLook) {
        this.mouseLookX += e.clientX - this.dragLastX;
        this.mouseLookY += e.clientY - this.dragLastY;
        this.dragLastX = e.clientX;
        this.dragLastY = e.clientY;
      }
    });
  }

  public consumeSnapshot(): InputSnapshot {
    const touchSnap = this.touch.consumeSnapshot();

    let kbX = 0;
    let kbZ = 0;
    let ascendInput = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kbX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kbX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) kbZ -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) kbZ += 1;
    if (this.keys.has('Space')) ascendInput += 1;
    if (this.keys.has('ControlLeft') || this.keys.has('ControlRight')) ascendInput -= 1;

    if (kbX !== 0 && kbZ !== 0) {
      const inv = 1 / Math.SQRT2;
      kbX *= inv;
      kbZ *= inv;
    }

    const snap: InputSnapshot = {
      moveX: Math.max(-1, Math.min(1, kbX + touchSnap.moveX)),
      moveZ: Math.max(-1, Math.min(1, kbZ + touchSnap.moveZ)),
      ascendInput,
      lookDeltaX: this.mouseLookX + touchSnap.lookDeltaX,
      lookDeltaY: this.mouseLookY + touchSnap.lookDeltaY,
      primaryHeld: this.mousePrimary || touchSnap.primaryHeld,
      secondaryHeld: this.mouseSecondary || this.keys.has('KeyE') || touchSnap.secondaryHeld,
      fireHeld: this.keys.has('KeyF') || touchSnap.fireHeld,
      worldHeld: this.keys.has('KeyX') || touchSnap.worldHeld,
      dashPressed: this.dashQueued || touchSnap.dashPressed,
      domainPressed: this.domainQueued || touchSnap.domainPressed,
      flightTogglePressed: this.flightToggleQueued || touchSnap.flightTogglePressed,
      simpleDomainPressed: this.simpleDomainQueued || touchSnap.simpleDomainPressed,
      pointerLocked: this.pointerLocked,
    };

    this.mouseLookX = 0;
    this.mouseLookY = 0;
    this.dashQueued = false;
    this.domainQueued = false;
    this.flightToggleQueued = false;
    this.simpleDomainQueued = false;
    return snap;
  }
}
