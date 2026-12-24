import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Enemy } from '../src/entities/Enemy';
import { BindingVowSystem, createDefaultVowModifiers } from '../src/systems/BindingVows';
import {
  TechniqueRegistry,
  type CombatTarget,
  type CursedTechnique,
  type DamageResult,
  type DamageSource,
  type TechniqueContext,
} from '../src/techniques/CursedTechnique';
import {
  CLEAVE_RANGE,
  DISMANTLE_BASE_DAMAGE,
  DISMANTLE_COST,
  DOMAIN_RADIUS,
  ShrineTechnique,
  computeAdaptiveCleaveDamage,
} from '../src/techniques/ShrineTechnique';

function createMockTarget(opts: {
  id: string;
  name: string;
  x: number;
  z: number;
  maxHp: number;
  armor: number;
  radius?: number;
  height?: number;
  isPillar?: boolean;
}): CombatTarget & { pinned: boolean; lastSource: DamageSource | null } {
  const target = {
    id: opts.id,
    name: opts.name,
    position: new THREE.Vector3(opts.x, 0, opts.z),
    radius: opts.radius ?? 0.75,
    height: opts.height ?? 2.2,
    maxHp: opts.maxHp,
    hp: opts.maxHp,
    armor: opts.armor,
    isAlive: true,
    isPillar: opts.isPillar ?? false,
    pinned: false,
    lastSource: null as DamageSource | null,
    takeDamage(rawAmount: number, source: DamageSource): DamageResult {
      target.lastSource = source;
      if (!target.isAlive) return { dealt: 0, killed: false, resisted: false };
      let dealt = rawAmount;
      let resisted = false;
      if (source === 'dismantle' && target.armor > 0) {
        dealt = Math.max(1, Math.round(rawAmount * (1 - target.armor)));
        resisted = target.armor >= 0.4;
      }
      target.hp = Math.max(0, target.hp - dealt);
      if (target.hp <= 0) target.isAlive = false;
      return { dealt, killed: !target.isAlive, resisted };
    },
    setPinned(pinned: boolean) {
      target.pinned = pinned;
    },
  };
  return target;
}

function createMockContext(targets: CombatTarget[], playerZ = 5): {
  ctx: TechniqueContext;
  hitStops: number[];
  domainBannerCalls: boolean[];
  chantStages: number[];
  fireExplosions: Array<{ radius: number; supercharged: boolean }>;
  blackFlashes: number;
  shatterCalls: number;
} {
  let ce = 100;
  const hitStops: number[] = [];
  const domainBannerCalls: boolean[] = [];
  const chantStages: number[] = [];
  const fireExplosions: Array<{ radius: number; supercharged: boolean }> = [];
  let blackFlashes = 0;
  let shatterCalls = 0;

  const ctx: TechniqueContext = {
    playerPos: new THREE.Vector3(0, 0, playerZ),
    castOrigin: new THREE.Vector3(0, 1.4, playerZ - 0.6),
    playerForward: new THREE.Vector3(0, 0, -1),
    cameraForward: new THREE.Vector3(0, 0, -1),
    aimOrigin: new THREE.Vector3(0, 1.5, playerZ + 2),
    aimDirection: new THREE.Vector3(0, 0, -1),
    aimPoint: new THREE.Vector3(0, 1.3, playerZ - 12),
    get cursedEnergy() {
      return ce;
    },
    maxCursedEnergy: 100,
    infiniteCe: false,
    vows: createDefaultVowModifiers(),
    consumeCe(amount: number) {
      if (ce < amount) return false;
      ce -= amount;
      return true;
    },
    refundCe(amount: number) {
      ce = Math.min(100, ce + amount);
    },
    healPlayer: vi.fn(),
    targets,
    arenaHalfSize: 34,
    addTrauma: vi.fn(),
    triggerHitStop: (dur: number) => hitStops.push(dur),
    setPlayerPose: vi.fn(),
    snapPlayerToward: vi.fn(),
    registerComboHit: vi.fn(),
    vfx: {
      spawnDismantleMesh: () => ({ id: Math.random(), update: vi.fn(), remove: vi.fn() }),
      spawnFireArrowMesh: () => ({ id: Math.random(), update: vi.fn(), remove: vi.fn() }),
      spawnFireExplosion: (_c, radius, supercharged) =>
        fireExplosions.push({ radius, supercharged }),
      updateWorldSlashTelegraph: vi.fn(),
      spawnWorldSlashWave: vi.fn(),
      spawnBlackFlash: () => {
        blackFlashes++;
      },
      spawnHitSparks: vi.fn(),
      spawnSlashScar: vi.fn(),
      updateCleaveGrid: vi.fn(),
      spawnDicedShatter: () => {
        shatterCalls++;
      },
      spawnDomainMonument: vi.fn(),
      updateDomainVisuals: vi.fn(),
      spawnDomainRandomSlash: vi.fn(),
      spawnDamagePopup: vi.fn(),
      triggerImpactFlash: vi.fn(),
      triggerDomainBanner: (show: boolean) => domainBannerCalls.push(show),
      triggerChantBanner: (stage: number) => chantStages.push(stage),
    },
    audio: {
      playDismantle: vi.fn(),
      startCleaveHold: vi.fn(),
      updateCleaveHold: vi.fn(),
      stopCleaveHold: vi.fn(),
      playCleaveDetonate: vi.fn(),
      playFireCharge: vi.fn(),
      playFireExplosion: vi.fn(),
      playChantBeat: vi.fn(),
      playWorldSlash: vi.fn(),
      playBlackFlash: vi.fn(),
      playArmorResist: vi.fn(),
      playDomainExpansion: vi.fn(),
      stopDomainAmbience: vi.fn(),
      playDomainSlash: vi.fn(),
    },
  };

  return {
    ctx,
    hitStops,
    domainBannerCalls,
    chantStages,
    fireExplosions,
    get blackFlashes() {
      return blackFlashes;
    },
    get shatterCalls() {
      return shatterCalls;
    },
  };
}

describe('TechniqueRegistry extensibility', () => {
  it('registers ShrineTechnique and supports switching to future techniques', () => {
    const registry = new TechniqueRegistry();
    const shrine = new ShrineTechnique();
    registry.register(shrine);

    expect(registry.getActive()?.id).toBe('shrine');
    const mockLimitless: CursedTechnique = {
      id: 'limitless',
      name: 'Limitless',
      kanji: '無下限',
      accentColor: 0x3b82f6,
      update: vi.fn(),
      onPrimaryStart: vi.fn(),
      onPrimaryEnd: vi.fn(),
      onSecondaryStart: vi.fn(),
      onSecondaryEnd: vi.fn(),
      onFireArrowStart: vi.fn(),
      onFireArrowEnd: vi.fn(),
      onWorldSlashActivate: () => false,
      onDomainActivate: () => false,
      getHudState: () => shrine.getHudState(),
      reset: vi.fn(),
    };
    registry.register(mockLimitless);
    expect(registry.setActive('limitless')).toBe(true);
    expect(registry.getActive()?.id).toBe('limitless');
  });
});

describe('Dismantle (解) flying slashes', () => {
  it('fires a flying slash, deducts CE, deals full damage to Grunt, and is resisted by Armored Curse', () => {
    const grunt = createMockTarget({ id: 'g1', name: 'Lesser Curse', x: 0, z: -3, maxHp: 95, armor: 0 });
    const shrine = new ShrineTechnique();
    const mock = createMockContext([grunt], 5);

    const startCe = mock.ctx.cursedEnergy;
    shrine.onPrimaryStart(mock.ctx);
    shrine.onPrimaryEnd(mock.ctx);
    expect(shrine.getActiveSlashCount()).toBe(1);
    expect(mock.ctx.cursedEnergy).toBe(startCe - DISMANTLE_COST);

    for (let i = 0; i < 6; i++) shrine.update(0.04, mock.ctx);
    expect(grunt.hp).toBe(95 - DISMANTLE_BASE_DAMAGE);
    expect(shrine.furnaceMeter).toBeGreaterThan(0);
    expect(shrine.worldSlashMeter).toBeGreaterThan(0);

    const armored = createMockTarget({
      id: 'a1',
      name: 'Armored Special-Grade',
      x: 0,
      z: -3,
      maxHp: 280,
      armor: 0.72,
      radius: 1.05,
    });
    const shrine2 = new ShrineTechnique();
    const mock2 = createMockContext([armored], 5);
    shrine2.onPrimaryStart(mock2.ctx);
    shrine2.onPrimaryEnd(mock2.ctx);
    for (let i = 0; i < 6; i++) shrine2.update(0.04, mock2.ctx);
    expect(armored.hp).toBe(280 - Math.round(DISMANTLE_BASE_DAMAGE * (1 - 0.72)));
  });
});

describe('Cleave (捌) touch & hold + Black Flash (黒閃)', () => {
  it('supports range gating, late-latch, armor bypass, and Black Flash sweet-spot 2.5x crit', () => {
    expect(computeAdaptiveCleaveDamage(280, 0.72, 1)).toBeGreaterThanOrEqual(280);

    const far = createMockTarget({ id: 'far', name: 'Far', x: 0, z: -10, maxHp: 95, armor: 0 });
    const shrineFar = new ShrineTechnique();
    const mockFar = createMockContext([far], 5);
    shrineFar.update(0.016, mockFar.ctx);
    expect(shrineFar.getHudState().cleaveInRange).toBe(false);

    // Late-latch + Black Flash sweet spot release (86%..99%)
    const bossTarget = createMockTarget({
      id: 'bf',
      name: 'Boss',
      x: 0,
      z: 5 - (CLEAVE_RANGE + 2.0),
      maxHp: 920,
      armor: 0.45,
      radius: 1.2,
    });
    const shrine = new ShrineTechnique();
    const mock = createMockContext([bossTarget], 5);

    shrine.onSecondaryStart(mock.ctx);
    mock.ctx.playerPos.set(0, 0, bossTarget.position.z + 2.4);
    // Hold until progress enters sweet spot (~0.88..0.96)
    for (let i = 0; i < 18; i++) {
      shrine.update(0.045, mock.ctx);
      if (shrine.getHudState().cleaveInSweetSpot) break;
    }
    expect(shrine.getHudState().cleaveInSweetSpot).toBe(true);

    shrine.onSecondaryEnd(mock.ctx);
    expect(mock.blackFlashes).toBe(1);
    expect(shrine.zoneTimer).toBeGreaterThanOrEqual(9.9);
    expect(bossTarget.hp).toBe(0); // 2.5x Black Flash obliterates 920 HP target
  });
});

describe('Divine Flame: Fire Arrow (竈・開)', () => {
  it('detonates in AoE and supercharges when fired inside Malevolent Shrine', () => {
    const t1 = createMockTarget({ id: 'f1', name: 'Curse 1', x: 0, z: -6, maxHp: 200, armor: 0 });
    const t2 = createMockTarget({ id: 'f2', name: 'Curse 2', x: 4, z: -6, maxHp: 200, armor: 0 });
    const shrine = new ShrineTechnique();
    const mock = createMockContext([t1, t2], 5);

    // Activate Domain first to verify Thermobaric supercharge
    shrine.setDomainMeter(100);
    shrine.onDomainActivate(mock.ctx);
    shrine.setFurnaceMeter(100);
    shrine.onFireArrowStart(mock.ctx);
    shrine.onFireArrowEnd(mock.ctx);
    expect(shrine.getActiveFireArrowCount()).toBe(1);

    for (let i = 0; i < 8; i++) shrine.update(0.04, mock.ctx);
    expect(mock.fireExplosions).toHaveLength(1);
    expect(mock.fireExplosions[0].supercharged).toBe(true);
    expect(t1.isAlive).toBe(false);
    expect(t2.isAlive).toBe(false);
  });
});

describe('World Cutting Slash (世界を断つ斬撃) & Adapting Boss', () => {
  it('chants 3 beats, cleaves multiple targets, and bypasses Adapting Boss resistance', () => {
    const boss = new Enemy('boss_1', 'boss', new THREE.Vector3(0, 0, -10), null);
    // Force boss to adapt heavily to Dismantle
    boss.takeDamage(50, 'dismantle');
    boss.takeDamage(50, 'dismantle');
    boss.takeDamage(50, 'dismantle');
    expect(boss.getAdaptation('dismantle')).toBeCloseTo(0.45, 5);

    const hpBeforeWorld = boss.hp;
    const shrine = new ShrineTechnique();
    const mock = createMockContext([boss], 5);

    shrine.setWorldSlashMeter(100);
    expect(shrine.onWorldSlashActivate(mock.ctx)).toBe(true);

    for (let i = 0; i < 20; i++) shrine.update(0.05, mock.ctx);
    expect(mock.chantStages).toContain(1);
    expect(mock.chantStages).toContain(2);
    expect(mock.chantStages).toContain(3);
    // Full 440 World Slash damage dealt with zero armor/adaptation reduction
    expect(hpBeforeWorld - boss.hp).toBe(440);
  });
});

describe('Binding Vow System & Domain Expansion', () => {
  it('rolls 3 distinct vows, applies modifiers, and gates Malevolent Shrine at 100%', () => {
    const vows = new BindingVowSystem();
    const choices = vows.rollChoices(3);
    expect(choices).toHaveLength(3);
    expect(new Set(choices.map((c) => c.id)).size).toBe(3);

    vows.selectVow('glass_sorcerer');
    expect(vows.modifiers.allDamageMult).toBeCloseTo(1.35);
    expect(vows.modifiers.enemyDamageTakenMult).toBeCloseTo(1.25);

    const inside = createMockTarget({ id: 'in', name: 'In', x: 0, z: -10, maxHp: 280, armor: 0.72 });
    const outside = createMockTarget({ id: 'out', name: 'Out', x: 0, z: -(DOMAIN_RADIUS + 8), maxHp: 120, armor: 0 });
    const shrine = new ShrineTechnique();
    const mock = createMockContext([inside, outside], 0);
    shrine.setDomainMeter(100);
    expect(shrine.onDomainActivate(mock.ctx)).toBe(true);
    for (let i = 0; i < 16; i++) shrine.update(0.05, mock.ctx);
    expect(inside.hp).toBeLessThan(inside.maxHp);
    expect(outside.hp).toBe(outside.maxHp);
  });
});
