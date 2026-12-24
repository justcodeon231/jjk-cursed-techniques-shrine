import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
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
  shatterCalls: number;
} {
  let ce = 100;
  const hitStops: number[] = [];
  const domainBannerCalls: boolean[] = [];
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
    consumeCe(amount: number) {
      if (ce < amount) return false;
      ce -= amount;
      return true;
    },
    refundCe(amount: number) {
      ce = Math.min(100, ce + amount);
    },
    targets,
    arenaHalfSize: 34,
    addTrauma: vi.fn(),
    triggerHitStop: (dur: number) => {
      hitStops.push(dur);
    },
    setPlayerPose: vi.fn(),
    snapPlayerToward: vi.fn(),
    registerComboHit: vi.fn(),
    vfx: {
      spawnDismantleMesh: () => ({
        id: Math.random(),
        update: vi.fn(),
        remove: vi.fn(),
      }),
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
      triggerDomainBanner: (show: boolean) => {
        domainBannerCalls.push(show);
      },
    },
    audio: {
      playDismantle: vi.fn(),
      startCleaveHold: vi.fn(),
      updateCleaveHold: vi.fn(),
      stopCleaveHold: vi.fn(),
      playCleaveDetonate: vi.fn(),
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
    expect(registry.list()).toHaveLength(1);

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
      onDomainActivate: () => false,
      getHudState: () => shrine.getHudState(),
      reset: vi.fn(),
    };

    registry.register(mockLimitless);
    expect(registry.setActive('limitless')).toBe(true);
    expect(registry.getActive()?.id).toBe('limitless');
    expect(registry.setActive('unknown')).toBe(false);
  });
});

describe('Dismantle (解) flying slashes', () => {
  it('fires a flying slash, deducts CE, deals full damage to Grunt, and is resisted by Armored Curse', () => {
    const grunt = createMockTarget({
      id: 'g1',
      name: 'Lesser Curse',
      x: 0,
      z: -3,
      maxHp: 95,
      armor: 0,
    });
    const shrine = new ShrineTechnique();
    const mock = createMockContext([grunt], 5);

    const startCe = mock.ctx.cursedEnergy;
    shrine.onPrimaryStart(mock.ctx);
    shrine.onPrimaryEnd(mock.ctx); // Single tap
    expect(shrine.getActiveSlashCount()).toBe(1);
    expect(mock.ctx.cursedEnergy).toBe(startCe - DISMANTLE_COST);

    // Advance slash forward to reach z = -3 (~7.4m from castOrigin at 44 m/s -> ~0.2s)
    for (let i = 0; i < 6; i++) {
      shrine.update(0.04, mock.ctx);
    }

    expect(grunt.hp).toBe(95 - DISMANTLE_BASE_DAMAGE);
    expect(grunt.lastSource).toBe('dismantle');
    expect(shrine.domainMeter).toBeGreaterThan(0);

    // Holding primary fires a second rapid-barrage slash after cooldown
    shrine.onPrimaryStart(mock.ctx);
    for (let i = 0; i < 6; i++) {
      shrine.update(0.04, mock.ctx);
    }
    shrine.onPrimaryEnd(mock.ctx);
    expect(grunt.hp).toBe(0); // Clamped at 0; 2nd + 3rd barrage slashes finish the Grunt
    expect(grunt.isAlive).toBe(false);

    // Armored Special-Grade mitigates 72% of Dismantle damage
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
    for (let i = 0; i < 6; i++) {
      shrine2.update(0.04, mock2.ctx);
    }
    expect(armored.hp).toBe(280 - Math.round(DISMANTLE_BASE_DAMAGE * (1 - 0.72)));
  });
});

describe('Cleave (捌) close-range touch & hold', () => {
  it('detects targets only within CLEAVE_RANGE and rejects far targets', () => {
    const far = createMockTarget({
      id: 'far',
      name: 'Far Curse',
      x: 0,
      z: -10,
      maxHp: 95,
      armor: 0,
    });
    const shrine = new ShrineTechnique();
    const mock = createMockContext([far], 5);
    shrine.update(0.016, mock.ctx);
    expect(shrine.getHudState().cleaveInRange).toBe(false);

    shrine.onSecondaryStart(mock.ctx);
    expect(shrine.getActiveCleaveTarget()).toBeNull();
  });

  it('supports late-latch when holding Cleave and stepping into range', () => {
    const target = createMockTarget({
      id: 'late',
      name: 'Armored Curse',
      x: 0,
      z: 5 - (CLEAVE_RANGE + 2.5),
      maxHp: 280,
      armor: 0.72,
    });
    const shrine = new ShrineTechnique();
    const mock = createMockContext([target], 5);

    shrine.onSecondaryStart(mock.ctx);
    shrine.update(0.05, mock.ctx);
    expect(shrine.getActiveCleaveTarget()).toBeNull();

    // Player walks within Cleave reach while still holding the action button
    mock.ctx.playerPos.set(0, 0, target.position.z + 2.4);
    shrine.update(0.05, mock.ctx);
    expect(shrine.getActiveCleaveTarget()?.id).toBe('late');
    expect(target.pinned).toBe(true);
  });

  it('bypasses armor completely and one-shots Armored Special-Grade & Concrete Pillar on full hold', () => {
    expect(computeAdaptiveCleaveDamage(280, 0.72, 1)).toBeGreaterThanOrEqual(280);
    expect(computeAdaptiveCleaveDamage(260, 0.35, 1)).toBeGreaterThanOrEqual(260);
    expect(computeAdaptiveCleaveDamage(280, 0.72, 1)).toBeGreaterThan(
      computeAdaptiveCleaveDamage(280, 0.72, 0.4),
    );

    const armored = createMockTarget({
      id: 'a_cleave',
      name: 'Armored Special-Grade',
      x: 0,
      z: 2.2,
      maxHp: 280,
      armor: 0.72,
      radius: 1.05,
    });
    const shrine = new ShrineTechnique();
    const mock = createMockContext([armored], 5);

    shrine.onSecondaryStart(mock.ctx);
    expect(shrine.getActiveCleaveTarget()?.id).toBe('a_cleave');

    // Hold for full duration until auto-detonation (~1.01s + beat)
    for (let i = 0; i < 30; i++) {
      shrine.update(0.05, mock.ctx);
    }

    expect(armored.hp).toBe(0);
    expect(armored.isAlive).toBe(false);
    expect(armored.lastSource).toBe('cleave');
    expect(mock.hitStops.length).toBeGreaterThan(0);
    expect(mock.shatterCalls).toBe(1);
    expect(shrine.domainMeter).toBeGreaterThanOrEqual(20);
  });
});

describe('Domain Expansion: Malevolent Shrine (伏魔御廚子)', () => {
  it('gates activation at 100% meter and slashes only targets inside DOMAIN_RADIUS', () => {
    const inside = createMockTarget({
      id: 'in',
      name: 'Armored Curse',
      x: 0,
      z: -10,
      maxHp: 280,
      armor: 0.72,
    });
    const outside = createMockTarget({
      id: 'out',
      name: 'Distant Curse',
      x: 0,
      z: -(DOMAIN_RADIUS + 8),
      maxHp: 120,
      armor: 0,
    });

    const shrine = new ShrineTechnique();
    const mock = createMockContext([inside, outside], 0);

    // Blocked below 100%
    shrine.setDomainMeter(80);
    expect(shrine.onDomainActivate(mock.ctx)).toBe(false);

    // Activated at 100%
    shrine.setDomainMeter(100);
    expect(shrine.onDomainActivate(mock.ctx)).toBe(true);
    expect(shrine.isDomainActive()).toBe(true);
    expect(shrine.domainMeter).toBe(0);
    expect(mock.domainBannerCalls[0]).toBe(true);

    // Simulate 1.2s of Domain ticks (armor-piercing)
    for (let i = 0; i < 24; i++) {
      shrine.update(0.05, mock.ctx);
    }

    expect(inside.hp).toBeLessThan(inside.maxHp);
    expect(inside.lastSource).toBe('domain');
    expect(outside.hp).toBe(outside.maxHp);
  });
});
