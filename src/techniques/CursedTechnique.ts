import type * as THREE from 'three';

export type DamageSource = 'dismantle' | 'cleave' | 'domain';

export interface DamageResult {
  dealt: number;
  killed: boolean;
  resisted: boolean;
}

/**
 * Shared combat target contract implemented by Cursed Spirits, Sandbox Dummies,
 * and destructible Shibuya concrete pillars.
 */
export interface CombatTarget {
  readonly id: string;
  readonly name: string;
  readonly position: THREE.Vector3;
  readonly radius: number;
  readonly height: number;
  readonly maxHp: number;
  hp: number;
  /** Damage reduction against non-adaptive slashes (0.0 to 0.85). Bypassed by Cleave & Domain. */
  readonly armor: number;
  readonly isAlive: boolean;
  readonly isPillar?: boolean;
  readonly isDummy?: boolean;
  takeDamage(
    rawAmount: number,
    source: DamageSource,
    hitPoint?: THREE.Vector3,
    slashAngle?: number,
  ): DamageResult;
  setPinned?(pinned: boolean): void;
}

export interface TechniqueHudState {
  techniqueId: string;
  techniqueName: string;
  kanji: string;
  cleaveInRange: boolean;
  cleaveTargetName: string;
  cleaveTargetArmor: number;
  cleaveTargetIsPillar: boolean;
  cleaveHolding: boolean;
  /** 0..1 progress of touch-and-hold Cleave grid wrap */
  cleaveProgress: number;
  /** 0..100 Domain Expansion meter */
  domainMeter: number;
  domainReady: boolean;
  domainActive: boolean;
  domainTimeRemaining: number;
  dismantleCooldownRatio: number;
}

export interface TechniqueVfxHooks {
  spawnDismantleMesh(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    rollAngle: number,
    scale?: number,
  ): { id: number; update(pos: THREE.Vector3, dir: THREE.Vector3): void; remove(): void };
  spawnHitSparks(pos: THREE.Vector3, color: number, count: number): void;
  spawnSlashScar(pos: THREE.Vector3, normal: THREE.Vector3, angle: number, length: number): void;
  updateCleaveGrid(
    active: boolean,
    target: CombatTarget | null,
    progress: number,
    handPos: THREE.Vector3,
  ): void;
  spawnDicedShatter(target: CombatTarget, isPillar: boolean, intensity: number): void;
  spawnDomainMonument(center: THREE.Vector3, radius: number): void;
  updateDomainVisuals(active: boolean, remaining: number, totalDuration: number): void;
  spawnDomainRandomSlash(center: THREE.Vector3, radius: number, targetPos?: THREE.Vector3): void;
  spawnDamagePopup(
    pos: THREE.Vector3,
    text: string,
    kind: 'dismantle' | 'resist' | 'cleave' | 'domain',
  ): void;
  triggerImpactFlash(duration?: number): void;
  triggerDomainBanner(show: boolean): void;
}

export interface TechniqueAudioHooks {
  playDismantle(pitchVar?: number): void;
  startCleaveHold(): void;
  updateCleaveHold(progress: number, dt: number): void;
  stopCleaveHold(): void;
  playCleaveDetonate(intensity: number): void;
  playArmorResist(): void;
  playDomainExpansion(): void;
  stopDomainAmbience(): void;
  playDomainSlash(): void;
}

export interface TechniqueContext {
  playerPos: THREE.Vector3;
  /** Hand/cast world position for Dismantle launch & Cleave palm contact */
  castOrigin: THREE.Vector3;
  playerForward: THREE.Vector3;
  cameraForward: THREE.Vector3;
  aimOrigin: THREE.Vector3;
  aimDirection: THREE.Vector3;
  aimPoint: THREE.Vector3;
  cursedEnergy: number;
  maxCursedEnergy: number;
  infiniteCe: boolean;
  consumeCe(amount: number): boolean;
  refundCe(amount: number): void;
  targets: CombatTarget[];
  arenaHalfSize: number;
  addTrauma(amount: number): void;
  triggerHitStop(durationSec: number): void;
  setPlayerPose(pose: 'idle' | 'slash_left' | 'slash_right' | 'cleave_hold' | 'domain'): void;
  snapPlayerToward(pos: THREE.Vector3, desiredDist: number, dt: number): void;
  registerComboHit(killed: boolean): void;
  vfx: TechniqueVfxHooks;
  audio: TechniqueAudioHooks;
}

/**
 * Reusable Cursed Technique interface so future techniques
 * (Limitless, Ten Shadows, Boogie Woogie, etc.) plug cleanly into GameEngine.
 */
export interface CursedTechnique {
  readonly id: string;
  readonly name: string;
  readonly kanji: string;
  readonly accentColor: number;
  update(dt: number, ctx: TechniqueContext): void;
  onPrimaryStart(ctx: TechniqueContext): void;
  onPrimaryEnd(ctx: TechniqueContext): void;
  onSecondaryStart(ctx: TechniqueContext): void;
  onSecondaryEnd(ctx: TechniqueContext): void;
  onDomainActivate(ctx: TechniqueContext): boolean;
  getHudState(): TechniqueHudState;
  reset(): void;
}

export class TechniqueRegistry {
  private readonly techniques = new Map<string, CursedTechnique>();
  private activeId: string | null = null;

  public register(technique: CursedTechnique): void {
    this.techniques.set(technique.id, technique);
    if (!this.activeId) {
      this.activeId = technique.id;
    }
  }

  public get(id: string): CursedTechnique | undefined {
    return this.techniques.get(id);
  }

  public list(): CursedTechnique[] {
    return Array.from(this.techniques.values());
  }

  public setActive(id: string): boolean {
    if (!this.techniques.has(id)) return false;
    const prev = this.getActive();
    if (prev && prev.id !== id) {
      prev.reset();
    }
    this.activeId = id;
    return true;
  }

  public getActive(): CursedTechnique | null {
    if (!this.activeId) return null;
    return this.techniques.get(this.activeId) ?? null;
  }
}
