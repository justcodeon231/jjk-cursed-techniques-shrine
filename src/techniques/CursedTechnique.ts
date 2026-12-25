import type * as THREE from 'three';
import type { ViewmodelPose } from '../entities/FirstPersonHands';
import type { VowModifiers } from '../systems/BindingVows';

export type SorcererId = 'sukuna' | 'yuji' | 'gojo' | 'megumi' | 'geto';

export type DamageSource = 'dismantle' | 'cleave' | 'fire_arrow' | 'world_slash' | 'domain';

export interface DamageResult {
  dealt: number;
  killed: boolean;
  resisted: boolean;
  adapted?: boolean;
  adaptationPct?: number;
}

export interface AbilitySlotMeta {
  kanji: string;
  label: string;
  accentHex: string;
}

export interface SorcererAbilityMeta {
  sorcererId: SorcererId;
  sorcererName: string;
  techniqueName: string;
  kanji: string;
  primary: AbilitySlotMeta;
  secondary: AbilitySlotMeta;
  special1: AbilitySlotMeta;
  special2: AbilitySlotMeta;
  domain: AbilitySlotMeta;
}

/**
 * Shared combat target contract implemented by Cursed Spirits, Adapting Bosses,
 * Sandbox Dummies, and destructible arena/cityscape props.
 */
export interface CombatTarget {
  readonly id: string;
  readonly name: string;
  readonly position: THREE.Vector3;
  readonly radius: number;
  readonly height: number;
  readonly maxHp: number;
  hp: number;
  readonly armor: number;
  readonly isAlive: boolean;
  readonly isPillar?: boolean;
  readonly isDummy?: boolean;
  readonly isBoss?: boolean;
  takeDamage(
    rawAmount: number,
    source: DamageSource,
    hitPoint?: THREE.Vector3,
    slashAngle?: number,
  ): DamageResult;
  setPinned?(pinned: boolean): void;
  applyPull?(center: THREE.Vector3, strength: number, dt: number): void;
  applyKnockback?(direction: THREE.Vector3, force: number): void;
  applyStun?(durationSec: number): void;
  setDamageVuln?(multiplier: number, durationSec: number): void;
}

export interface TechniqueHudState {
  techniqueId: string;
  techniqueName: string;
  kanji: string;
  meta: SorcererAbilityMeta;
  cleaveInRange: boolean;
  cleaveTargetName: string;
  cleaveTargetArmor: number;
  cleaveTargetIsPillar: boolean;
  cleaveHolding: boolean;
  cleaveProgress: number;
  cleaveInSweetSpot: boolean;
  /** 0..100 Special 1 meter (Fire Arrow / Piercing Blood / Infinity / Nue / Rainbow Dragon) */
  furnaceMeter: number;
  fireArrowReady: boolean;
  fireArrowCharging: boolean;
  fireArrowCharge: number;
  /** 0..100 Special 2 meter (World Slash / Black Flash / Hollow Purple / Mahoraga / Uzumaki) */
  worldSlashMeter: number;
  worldSlashReady: boolean;
  worldSlashChanting: boolean;
  /** 0..1 hold-to-overcharge progress for Special 2 */
  special2Charge: number;
  chantStage: number;
  /** Optional stockpile counter (e.g., Geto's absorbed curses) */
  stockpileCount: number;
  zoneTimer: number;
  domainMeter: number;
  domainReady: boolean;
  domainActive: boolean;
  domainTimeRemaining: number;
  /** Remaining seconds of post-Domain CT Burnout lockout (prevents Domain spam) */
  domainBurnoutRemaining: number;
  /** 0..100 pulverized explosive dust saturation inside Malevolent Shrine */
  domainDustLevel?: number;
  /** True when Sukuna's Fire Arrow will trigger the full Thermobaric Shrine detonation */
  thermobaricReady?: boolean;
  dismantleCooldownRatio: number;
}

export interface TechniqueVfxHooks {
  spawnDismantleMesh(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    rollAngle: number,
    scale?: number,
    colorHex?: number,
  ): { id: number; update(pos: THREE.Vector3, dir: THREE.Vector3): void; remove(): void };
  spawnFireArrowMesh(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    scale?: number,
  ): { id: number; update(pos: THREE.Vector3, dir: THREE.Vector3): void; remove(): void };
  spawnEnergyOrbMesh(
    origin: THREE.Vector3,
    colorHex: number,
    coreHex: number,
    radius: number,
  ): { id: number; update(pos: THREE.Vector3, scale?: number): void; remove(): void };
  spawnEnergyBeam(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    length: number,
    width: number,
    colorHex: number,
    coreHex?: number,
    duration?: number,
  ): void;
  spawnShockwaveRing(center: THREE.Vector3, maxRadius: number, colorHex: number): void;
  spawnFireExplosion(center: THREE.Vector3, radius: number, supercharged: boolean): void;
  updateDomainDustCloud?(active: boolean, center: THREE.Vector3, radius: number, intensity: number): void;
  spawnThermobaricDetonation?(center: THREE.Vector3, radius: number): void;
  spawnDivineDogLunge?(origin: THREE.Vector3, direction: THREE.Vector3, distance: number): void;
  spawnMaxElephantManifest?(origin: THREE.Vector3, direction: THREE.Vector3, scale: number): void;
  spawnNueSwoop?(strikePos: THREE.Vector3, scale: number): void;
  spawnMahoragaRig?(
    origin: THREE.Vector3,
  ): { update(pos: THREE.Vector3, facingYaw: number, dt: number, swinging: boolean): void; remove(): void };
  spawnCursedSwarmSpirit?(
    origin: THREE.Vector3,
  ): { id: number; update(pos: THREE.Vector3, dir?: THREE.Vector3): void; remove(): void };
  spawnRainbowDragonSweep?(origin: THREE.Vector3, direction: THREE.Vector3, length: number, scale: number): void;
  spawnUzumakiVortex?(origin: THREE.Vector3, direction: THREE.Vector3, radius: number, length: number): void;
  updateWorldSlashTelegraph(
    active: boolean,
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    progress: number,
    colorHex?: number,
  ): void;
  spawnWorldSlashWave(origin: THREE.Vector3, direction: THREE.Vector3, width: number, length: number): void;
  spawnBlackFlash(pos: THREE.Vector3): void;
  spawnHitSparks(pos: THREE.Vector3, color: number, count: number): void;
  spawnSlashScar(pos: THREE.Vector3, normal: THREE.Vector3, angle: number, length: number): void;
  updateCleaveGrid(
    active: boolean,
    target: CombatTarget | null,
    progress: number,
    handPos: THREE.Vector3,
    inSweetSpot?: boolean,
    colorHex?: number,
  ): void;
  spawnDicedShatter(target: CombatTarget, isPillar: boolean, intensity: number): void;
  spawnDomainMonument(center: THREE.Vector3, radius: number, colorHex?: number): void;
  updateDomainVisuals(active: boolean, remaining: number, totalDuration: number, fogHex?: number): void;
  spawnDomainRandomSlash(
    center: THREE.Vector3,
    radius: number,
    targetPos?: THREE.Vector3,
    colorHex?: number,
  ): void;
  spawnDamagePopup(
    pos: THREE.Vector3,
    text: string,
    kind: 'dismantle' | 'resist' | 'cleave' | 'fire' | 'world' | 'black_flash' | 'domain',
  ): void;
  triggerImpactFlash(duration?: number, kind?: 'crimson' | 'black_flash' | 'world'): void;
  triggerDomainBanner(show: boolean, jpText?: string, enText?: string): void;
  triggerChantBanner(stage: number, customText?: string): void;
}

export interface TechniqueAudioHooks {
  playDismantle(pitchVar?: number): void;
  startCleaveHold(): void;
  updateCleaveHold(progress: number, dt: number): void;
  stopCleaveHold(): void;
  playCleaveDetonate(intensity: number): void;
  playFireCharge(): void;
  playFireExplosion(supercharged: boolean): void;
  playThermobaricDetonation?(): void;
  playChantBeat(stage: number): void;
  playWorldSlash(): void;
  playBlackFlash(): void;
  playArmorResist(): void;
  playDomainExpansion(): void;
  stopDomainAmbience(): void;
  playDomainSlash(): void;
}

export interface TechniqueContext {
  playerPos: THREE.Vector3;
  castOrigin: THREE.Vector3;
  playerForward: THREE.Vector3;
  cameraForward: THREE.Vector3;
  aimOrigin: THREE.Vector3;
  aimDirection: THREE.Vector3;
  aimPoint: THREE.Vector3;
  cursedEnergy: number;
  maxCursedEnergy: number;
  infiniteCe: boolean;
  isInfiniteArena: boolean;
  vows: VowModifiers;
  consumeCe(amount: number): boolean;
  refundCe(amount: number): void;
  healPlayer(amount: number): void;
  setPlayerInvuln(durationSec: number): void;
  triggerPlayerRecoil(strength: number): void;
  targets: CombatTarget[];
  arenaHalfSize: number;
  addTrauma(amount: number): void;
  triggerHitStop(durationSec: number): void;
  setPlayerPose(pose: ViewmodelPose): void;
  snapPlayerToward(pos: THREE.Vector3, desiredDist: number, dt: number): void;
  registerComboHit(killed: boolean): void;
  vfx: TechniqueVfxHooks;
  audio: TechniqueAudioHooks;
}

export interface CursedTechnique {
  readonly id: SorcererId;
  readonly name: string;
  readonly kanji: string;
  readonly accentColor: number;
  readonly meta: SorcererAbilityMeta;
  update(dt: number, ctx: TechniqueContext): void;
  onPrimaryStart(ctx: TechniqueContext): void;
  onPrimaryEnd(ctx: TechniqueContext): void;
  onSecondaryStart(ctx: TechniqueContext): void;
  onSecondaryEnd(ctx: TechniqueContext): void;
  onFireArrowStart(ctx: TechniqueContext): void;
  onFireArrowEnd(ctx: TechniqueContext): void;
  onWorldSlashStart(ctx: TechniqueContext): void;
  onWorldSlashEnd(ctx: TechniqueContext): void;
  onDomainActivate(ctx: TechniqueContext): boolean;
  setMaxPower(): void;
  addBonusHeat?(amount: number): void;
  triggerPerfectDodgeZone?(ctx: TechniqueContext): void;
  getHudState(): TechniqueHudState;
  reset(): void;
}

export class TechniqueRegistry {
  private readonly techniques = new Map<SorcererId, CursedTechnique>();
  private activeId: SorcererId | null = null;

  public register(technique: CursedTechnique): void {
    this.techniques.set(technique.id, technique);
    if (!this.activeId) {
      this.activeId = technique.id;
    }
  }

  public get(id: SorcererId): CursedTechnique | undefined {
    return this.techniques.get(id);
  }

  public list(): CursedTechnique[] {
    return Array.from(this.techniques.values());
  }

  public setActive(id: SorcererId): boolean {
    if (!this.techniques.has(id)) return false;
    const prev = this.getActive();
    if (prev && prev.id !== id) prev.reset();
    this.activeId = id;
    return true;
  }

  public getActive(): CursedTechnique | null {
    if (!this.activeId) return null;
    return this.techniques.get(this.activeId) ?? null;
  }
}
