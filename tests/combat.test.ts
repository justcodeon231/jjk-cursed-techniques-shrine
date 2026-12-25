import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Enemy } from '../src/entities/Enemy';
import { BindingVowSystem, createDefaultVowModifiers } from '../src/systems/BindingVows';
import {
  TechniqueRegistry,
  type CombatTarget,
  type DamageResult,
  type DamageSource,
  type TechniqueContext,
} from '../src/techniques/CursedTechnique';
import { GetoTechnique } from '../src/techniques/GetoTechnique';
import { GojoTechnique } from '../src/techniques/GojoTechnique';
import { MegumiTechnique } from '../src/techniques/MegumiTechnique';
import { ModuloYujiTechnique } from '../src/techniques/ModuloYujiTechnique';
import {
  DOMAIN_BURNOUT_DURATION,
  ShrineTechnique,
  computeAdaptiveCleaveDamage,
} from '../src/techniques/ShrineTechnique';
import { CITY_CHUNK_SIZE, InfiniteCityscape } from '../src/world/InfiniteCityscape';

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
}): CombatTarget & {
  pinned: boolean;
  stunned: number;
  knockbacks: number;
  pulls: number;
  lastSource: DamageSource | null;
} {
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
    stunned: 0,
    knockbacks: 0,
    pulls: 0,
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
    applyPull() {
      target.pulls++;
    },
    applyKnockback() {
      target.knockbacks++;
    },
    applyStun(dur: number) {
      target.stunned = Math.max(target.stunned, dur);
    },
    setDamageVuln: vi.fn(),
  };
  return target;
}

function createMockContext(targets: CombatTarget[], playerZ = 5) {
  let ce = 100;
  let invulnGranted = 0;
  let heals = 0;
  let blackFlashes = 0;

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
    isInfiniteArena: true,
    vows: createDefaultVowModifiers(),
    consumeCe(amount: number) {
      if (ce < amount) return false;
      ce -= amount;
      return true;
    },
    refundCe(amount: number) {
      ce = Math.min(100, ce + amount);
    },
    healPlayer(amount: number) {
      heals += amount;
    },
    setPlayerInvuln(dur: number) {
      invulnGranted = Math.max(invulnGranted, dur);
    },
    triggerPlayerRecoil: vi.fn(),
    targets,
    arenaHalfSize: 34,
    addTrauma: vi.fn(),
    triggerHitStop: vi.fn(),
    setPlayerPose: vi.fn(),
    snapPlayerToward: vi.fn(),
    registerComboHit: vi.fn(),
    vfx: {
      spawnDismantleMesh: () => ({ id: Math.random(), update: vi.fn(), remove: vi.fn() }),
      spawnFireArrowMesh: () => ({ id: Math.random(), update: vi.fn(), remove: vi.fn() }),
      spawnEnergyOrbMesh: () => ({ id: Math.random(), update: vi.fn(), remove: vi.fn() }),
      spawnEnergyBeam: vi.fn(),
      spawnShockwaveRing: vi.fn(),
      spawnFireExplosion: vi.fn(),
      updateWorldSlashTelegraph: vi.fn(),
      spawnWorldSlashWave: vi.fn(),
      spawnBlackFlash: () => {
        blackFlashes++;
      },
      spawnHitSparks: vi.fn(),
      spawnSlashScar: vi.fn(),
      updateCleaveGrid: vi.fn(),
      spawnDicedShatter: vi.fn(),
      spawnDomainMonument: vi.fn(),
      updateDomainVisuals: vi.fn(),
      spawnDomainRandomSlash: vi.fn(),
      spawnDamagePopup: vi.fn(),
      triggerImpactFlash: vi.fn(),
      triggerDomainBanner: vi.fn(),
      triggerChantBanner: vi.fn(),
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
    getCe: () => ce,
    getInvuln: () => invulnGranted,
    getHeals: () => heals,
    getBlackFlashes: () => blackFlashes,
  };
}

describe('Ever-Expanding Infinite Cityscape', () => {
  it('streams a 3x3 grid of chunks around player and remembers destroyed props', () => {
    const city = new InfiniteCityscape(true);
    expect(city.getLoadedChunkCount()).toBe(9);
    const propsAtOrigin = city.getActiveProps();
    expect(propsAtOrigin.length).toBeGreaterThan(10);

    // Destroy one prop and roam 2 sectors away then return
    const firstProp = propsAtOrigin[0];
    firstProp.takeDamage(999, 'cleave');
    expect(city.getDestroyedCount()).toBe(1);

    city.update(0.016, new THREE.Vector3(CITY_CHUNK_SIZE * 2, 0, -CITY_CHUNK_SIZE));
    expect(city.currentSectorX).toBe(2);
    expect(city.currentSectorZ).toBe(-1);
    expect(city.getLoadedChunkCount()).toBe(9);

    city.update(0.016, new THREE.Vector3(0, 0, 0));
    expect(city.getDestroyedCount()).toBe(1);
    city.dispose();
  });
});

describe('5-Sorcerer Roster Registry', () => {
  it('registers and switches across Sukuna, Modulo Yuji, Gojo, Megumi, and Geto', () => {
    const reg = new TechniqueRegistry();
    reg.register(new ShrineTechnique());
    reg.register(new ModuloYujiTechnique());
    reg.register(new GojoTechnique());
    reg.register(new MegumiTechnique());
    reg.register(new GetoTechnique());

    expect(reg.list()).toHaveLength(5);
    for (const id of ['sukuna', 'yuji', 'gojo', 'megumi', 'geto'] as const) {
      expect(reg.setActive(id)).toBe(true);
      expect(reg.getActive()?.id).toBe(id);
    }
  });
});

describe('Hold-to-Overcharge CE Drain & Non-Spammable Domain Burnout', () => {
  it('drains CE while holding Fire Arrow to scale damage higher than a quick tap', () => {
    const tQuick = createMockTarget({ id: 'q', name: 'Target', x: 0, z: -5, maxHp: 800, armor: 0 });
    const s1 = new ShrineTechnique();
    const m1 = createMockContext([tQuick], 5);
    s1.setFurnaceMeter(100);
    s1.onFireArrowStart(m1.ctx);
    s1.onFireArrowEnd(m1.ctx); // quick tap
    for (let i = 0; i < 8; i++) s1.update(0.04, m1.ctx);
    const quickDmg = 800 - tQuick.hp;

    const tHeld = createMockTarget({ id: 'h', name: 'Target', x: 0, z: -5, maxHp: 800, armor: 0 });
    const s2 = new ShrineTechnique();
    const m2 = createMockContext([tHeld], 5);
    s2.setFurnaceMeter(100);
    s2.onFireArrowStart(m2.ctx);
    for (let i = 0; i < 20; i++) s2.update(0.05, m2.ctx); // hold 1.0s draining CE
    const ceAfterHold = m2.getCe();
    s2.onFireArrowEnd(m2.ctx);
    for (let i = 0; i < 8; i++) s2.update(0.04, m2.ctx);
    const heldDmg = 800 - tHeld.hp;

    expect(ceAfterHold).toBeLessThan(80);
    expect(heldDmg).toBeGreaterThan(quickDmg * 1.5);
  });

  it('enforces 18s Domain Burnout after Domain Expansion ends so it cannot be spammed', () => {
    const shrine = new ShrineTechnique();
    const mock = createMockContext([], 0);
    shrine.setDomainMeter(100);
    expect(shrine.onDomainActivate(mock.ctx)).toBe(true);

    // Run domain to expiration (10s)
    for (let i = 0; i < 210; i++) shrine.update(0.05, mock.ctx);
    expect(shrine.isDomainActive()).toBe(false);
    expect(shrine.domainBurnoutRemaining).toBeGreaterThan(DOMAIN_BURNOUT_DURATION - 1);

    // Attempting to charge or re-activate during burnout fails
    shrine.addDomainMeter(100);
    expect(shrine.domainMeter).toBe(0);
    shrine.setDomainMeter(100);
    expect(shrine.onDomainActivate(mock.ctx)).toBe(false);
  });
});

describe('Modulo Yuji, Gojo, Megumi & Geto signature mechanics', () => {
  it('Modulo Yuji: Divergent Fist double-hits, Black Flash At Will heals via RCT & crits', () => {
    const enemy = createMockTarget({ id: 'y1', name: 'Curse', x: 0, z: 0, maxHp: 600, armor: 0 });
    const yuji = new ModuloYujiTechnique();
    const mock = createMockContext([enemy], 5);

    yuji.onPrimaryStart(mock.ctx);
    yuji.onPrimaryEnd();
    const hpAfterFirst = enemy.hp;
    expect(hpAfterFirst).toBeLessThan(600);
    // Advance 0.25s for delayed Divergent Fist impact
    for (let i = 0; i < 6; i++) yuji.update(0.05, mock.ctx);
    expect(enemy.hp).toBeLessThan(hpAfterFirst);

    yuji.setMaxPower();
    yuji.onWorldSlashStart(mock.ctx);
    yuji.onWorldSlashEnd(mock.ctx);
    expect(mock.getBlackFlashes()).toBeGreaterThanOrEqual(1);
    expect(mock.getHeals()).toBeGreaterThanOrEqual(25);
  });

  it('Gojo: Infinity grants invuln, Red knocks back, Hollow Purple bypasses Boss adaptation, Unlimited Void stuns', () => {
    const boss = new Enemy('b_gojo', 'boss', new THREE.Vector3(0, 0, -6), null);
    boss.takeDamage(50, 'dismantle');
    boss.takeDamage(50, 'dismantle');

    const gojo = new GojoTechnique();
    const mock = createMockContext([boss], 5);

    gojo.onFireArrowStart(mock.ctx);
    expect(mock.getInvuln()).toBeGreaterThanOrEqual(5);

    gojo.setMaxPower();
    expect(gojo.onDomainActivate(mock.ctx)).toBe(true);
    expect(boss.isStunned()).toBe(true);

    const hpBeforePurple = boss.hp;
    gojo.onWorldSlashStart(mock.ctx);
    for (let i = 0; i < 10; i++) gojo.update(0.05, mock.ctx);
    gojo.onWorldSlashEnd(mock.ctx);
    for (let i = 0; i < 12; i++) gojo.update(0.05, mock.ctx);
    expect(boss.hp).toBeLessThan(hpBeforePurple - 400);
  });

  it('Megumi: Allied Mahoraga autonomously hunts enemies & Geto: Uzumaki scales with stockpiled curses', () => {
    const target = createMockTarget({ id: 'm1', name: 'Curse', x: 0, z: 0, maxHp: 500, armor: 0 });
    const megumi = new MegumiTechnique();
    const mMock = createMockContext([target], 5);
    megumi.setMaxPower();
    megumi.onWorldSlashStart(mMock.ctx);
    for (let i = 0; i < 20; i++) megumi.update(0.05, mMock.ctx);
    expect(target.hp).toBeLessThan(500);

    const gTarget = createMockTarget({ id: 'g1', name: 'Curse', x: 0, z: -8, maxHp: 900, armor: 0 });
    const geto = new GetoTechnique();
    const gMock = createMockContext([gTarget], 5);
    geto.setMaxPower(); // 6 stockpiled curses
    geto.onWorldSlashStart(gMock.ctx);
    geto.onWorldSlashEnd(gMock.ctx);
    expect(900 - gTarget.hp).toBeGreaterThanOrEqual(280 + 6 * 55);
    expect(geto.stockpiledCurses).toBe(0);
  });

  it('BindingVowSystem & Cleave adaptive formula remain intact', () => {
    expect(computeAdaptiveCleaveDamage(280, 0.72, 1)).toBeGreaterThanOrEqual(280);
    const vows = new BindingVowSystem();
    expect(vows.rollChoices(3)).toHaveLength(3);
  });
});
