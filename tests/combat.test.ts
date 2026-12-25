import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HapticsEngine } from '../src/audio/Haptics';
import { CivilianManager } from '../src/entities/CivilianManager';
import { Enemy } from '../src/entities/Enemy';
import { EnemyManager } from '../src/entities/EnemyManager';
import { Player } from '../src/entities/Player';
import {
  BindingVowSystem,
  MAX_VOW_INTERVAL_SEC,
  MIN_VOW_INTERVAL_SEC,
  createDefaultVowModifiers,
} from '../src/systems/BindingVows';
import { DomainClashSystem } from '../src/systems/DomainClashSystem';
import { buildAnatomicalHumanoid } from '../src/rendering/HumanoidRigBuilder';
import { getAsphaltPbrSet, getGlassTowerPbrSet } from '../src/rendering/PbrTextureFactory';
import { PostProcessingPipeline } from '../src/rendering/PostProcessingPipeline';
import { createCursedPlasmaMaterial, createFresnelBarrierMaterial } from '../src/vfx/CursedShaders';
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
import { sampleCitySolarState } from '../src/world/ArenaBiome';
import { CITY_CHUNK_SIZE, CityBuildingProp, InfiniteCityscape } from '../src/world/InfiniteCityscape';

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

describe('Phase 4: Manual Release, Rubble Collapse, Solar Cycle, Thermobaric Shrine, Gojo Flight & Simple Domain', () => {
  it('never auto-fires overcharged attacks even when held past 100% or 0 CE', () => {
    const target = createMockTarget({ id: 'hold1', name: 'Target', x: 0, z: -6, maxHp: 1000, armor: 0 });
    const shrine = new ShrineTechnique();
    const mock = createMockContext([target], 5);
    shrine.setMaxPower();
    shrine.onFireArrowStart(mock.ctx);
    // Hold for 4.0 seconds (well past 100% overcharge & CE depletion)
    for (let i = 0; i < 80; i++) shrine.update(0.05, mock.ctx);
    expect(shrine.getActiveFireArrowCount()).toBe(0);
    expect(shrine.getHudState().fireArrowCharging).toBe(true);
    // Only launches on explicit release
    shrine.onFireArrowEnd(mock.ctx);
    expect(shrine.getActiveFireArrowCount()).toBe(1);

    // Same for Gojo Hollow Purple
    const gojo = new GojoTechnique();
    const gMock = createMockContext([target], 5);
    gojo.setMaxPower();
    gojo.onWorldSlashStart(gMock.ctx);
    for (let i = 0; i < 80; i++) gojo.update(0.05, gMock.ctx);
    expect(gojo.getHudState().worldSlashChanting).toBe(true);
    expect(target.hp).toBe(1000);
    gojo.onWorldSlashEnd(gMock.ctx);
    for (let i = 0; i < 12; i++) gojo.update(0.05, gMock.ctx);
    expect(target.hp).toBeLessThan(600);
  });

  it('collapses destroyed CityBuildingProp smoothly into persistent floor rubble', () => {
    const city = new InfiniteCityscape(true);
    const props = city.getActiveProps();
    const bldg = props[0] as CityBuildingProp;
    const res = bldg.takeDamage(500, 'cleave');
    expect(res.killed).toBe(true);
    expect(bldg.isAlive).toBe(false);
    expect(bldg.isCollapsing).toBe(true);
    for (let i = 0; i < 20; i++) bldg.update(0.05);
    expect(bldg.isCollapsing).toBe(false);
    expect(city.getDestroyedCount()).toBe(1);
    city.dispose();
  });

  it('transitions Endless City sky and lighting cleanly across Dawn, Day, Sunset, and Night', () => {
    const dawn = sampleCitySolarState(0.255);
    const day = sampleCitySolarState(0.5);
    const sunset = sampleCitySolarState(0.755);
    const night = sampleCitySolarState(0.02);

    expect(dawn.label).toBe('DAWN');
    expect(day.label).toBe('DAY');
    expect(sunset.label).toBe('SUNSET');
    expect(night.label).toBe('NIGHT');
    expect(day.nightFactor).toBeLessThan(0.15);
    expect(night.nightFactor).toBeGreaterThan(0.85);
    expect(day.dirIntensity).toBeGreaterThan(night.dirIntensity);
  });

  it('accumulates pulverized dust in Malevolent Shrine and triggers Thermobaric detonation via Fire Arrow', () => {
    const pillar = createMockTarget({ id: 'bldg_in', name: 'Tower', x: 0, z: -8, maxHp: 200, armor: 0.2, isPillar: true });
    const enemy = createMockTarget({ id: 'cursed_in', name: 'Curse', x: 3, z: -10, maxHp: 900, armor: 0 });
    const shrine = new ShrineTechnique();
    const mock = createMockContext([pillar, enemy], 0);
    let thermobaricCalled = 0;
    mock.ctx.vfx.spawnThermobaricDetonation = () => {
      thermobaricCalled++;
    };

    shrine.setDomainMeter(100);
    expect(shrine.onDomainActivate(mock.ctx)).toBe(true);
    // Run Shrine for 2.5s so dust saturates and Furnace primes
    for (let i = 0; i < 50; i++) shrine.update(0.05, mock.ctx);
    expect(shrine.domainDustLevel).toBeGreaterThanOrEqual(40);
    expect(shrine.getHudState().thermobaricReady).toBe(true);

    // Fire Furnace inside Malevolent Shrine -> Thermobaric detonation shatters buildings and resets dust!
    shrine.onFireArrowStart(mock.ctx);
    shrine.onFireArrowEnd(mock.ctx);
    for (let i = 0; i < 12; i++) shrine.update(0.04, mock.ctx);
    expect(thermobaricCalled).toBe(1);
    expect(pillar.isAlive).toBe(false);
    expect(shrine.domainDustLevel).toBeLessThan(15);
  });

  it('supports Gojo Limitless Flight and Auto-Countering Simple Domain with 65% damage mitigation', () => {
    const scene = new THREE.Scene();
    const player = new Player(scene);
    player.setSorcererAppearance('sukuna');
    expect(player.toggleFlight()).toBe(false);

    player.setSorcererAppearance('gojo');
    expect(player.toggleFlight()).toBe(true);
    expect(player.isFlying).toBe(true);
    expect(player.position.y).toBeGreaterThan(2.0);
    player.update(0.5, 0, -1, 0, 34, false, 1, 1, true, -0.6, 1);
    expect(player.position.y).toBeGreaterThan(6.0);

    // Simple Domain activates, mitigates damage by 65%, and auto-counters intruding enemies
    expect(player.activateSimpleDomain()).toBe(true);
    expect(player.simpleDomainActive).toBe(true);
    const hpBefore = player.hp;
    player.takeDamage(20);
    expect(hpBefore - player.hp).toBe(7); // 20 * 0.35 = 7

    const intruder = createMockTarget({
      id: 'intruder',
      name: 'Curse',
      x: player.position.x,
      z: player.position.z - 3.5,
      maxHp: 200,
      armor: 0,
    });
    let counterHits = 0;
    player.updateSimpleDomainAutoCounter(0.05, [intruder], (t, dmg) => {
      counterHits++;
      t.takeDamage(dmg, 'cleave');
    });
    expect(counterHits).toBe(1);
    expect(intruder.hp).toBe(120); // Gojo auto-counter deals 80 dmg
  });
});

describe('Phase 5: Domain Clashes, 4 Special-Grade Bosses, 52m City & Weaponized Rubble, Tailored Vows, Civilians', () => {
  it('runs Domain Clash tug-of-war: Simple Domain blocks enemy sure-hit ticks and player hits shatter enemy domain', () => {
    const clash = new DomainClashSystem();
    const center = new THREE.Vector3(0, 0, 0);
    expect(clash.startEnemyDomain('volc_1', center, 26, '蓋棺鉄囲山', 'COFFIN OF THE IRON MOUNTAIN', 0xff5a1f)).toBe(true);
    expect(clash.phase).toBe('enemy_domain');

    // Simple Domain protects from sure-hit ticks
    const protectedEv = clash.update(0.9, new THREE.Vector3(2, 0, 2), true);
    expect(protectedEv).toBeNull();

    // Without Simple Domain, sure-hit ticks
    const tickEv = clash.update(0.9, new THREE.Vector3(2, 0, 2), false);
    expect(tickEv?.type).toBe('enemy_tick');

    // Trigger tug-of-war Domain Clash and overwhelm to 100%
    expect(clash.triggerClash(0x38bdf8)).toBe(true);
    expect(clash.isClashing()).toBe(true);
    clash.pushPlayerAdvantage(55);
    const winEv = clash.update(0.05, new THREE.Vector3(2, 0, 2), false);
    expect(winEv?.type).toBe('player_won');
    expect(clash.phase).toBe('player_won');
  });

  it('rotates all 4 Special-Grade Bosses across Waves 3, 6, 9, 12 and spawns iconic enemy rigs', () => {
    expect(EnemyManager.getBossKindForWave(3)).toBe('volcano_boss');
    expect(EnemyManager.getBossKindForWave(6)).toBe('soul_boss');
    expect(EnemyManager.getBossKindForWave(9)).toBe('forest_boss');
    expect(EnemyManager.getBossKindForWave(12)).toBe('boss');

    const volc = new Enemy('v1', 'volcano_boss', new THREE.Vector3(0, 0, -10), null);
    const soul = new Enemy('s1', 'soul_boss', new THREE.Vector3(5, 0, -10), null);
    const forest = new Enemy('f1', 'forest_boss', new THREE.Vector3(-5, 0, -10), null);
    const assassin = new Enemy('a1', 'speedster', new THREE.Vector3(2, 0, -8), null);
    const finger = new Enemy('fb1', 'finger_bearer', new THREE.Vector3(-2, 0, -8), null);

    expect(volc.isBoss).toBe(true);
    expect(soul.isBoss).toBe(true);
    expect(forest.isBoss).toBe(true);
    expect(assassin.name).toContain('Assassin');
    expect(finger.name).toContain('Finger');
  });

  it('uses spacious 52m city blocks, diagonal slash shear, crash callbacks, and weaponized rubble blasts', () => {
    expect(CITY_CHUNK_SIZE).toBe(52);
    const city = new InfiniteCityscape(true);
    let crashed = 0;
    city.onBuildingCrash = () => {
      crashed++;
    };
    const bldg = city.getActiveProps()[0] as CityBuildingProp;
    const res = bldg.takeDamage(999, 'dismantle');
    expect(res.killed).toBe(true);
    expect(bldg.collapseMode).toBe('slice_split');
    for (let i = 0; i < 20; i++) city.update(0.05, new THREE.Vector3(0, 0, 0));
    expect(crashed).toBeGreaterThanOrEqual(1);
    expect(city.looseRubble.length).toBeGreaterThan(0);

    // Blast loose rubble outward
    const launched = city.applyRubbleBlast(bldg.position, 15, 24);
    expect(launched).toBeGreaterThan(0);
    city.dispose();
  });

  it('tailors Binding Vows to the active sorcerer and enforces the rare 5–10 minute random timer', () => {
    const vows = new BindingVowSystem();
    expect(vows.timeUntilNextVowSec).toBeGreaterThanOrEqual(MIN_VOW_INTERVAL_SEC);
    expect(vows.timeUntilNextVowSec).toBeLessThanOrEqual(MAX_VOW_INTERVAL_SEC);
    expect(vows.isVowReadyToManifest()).toBe(false);

    vows.tickSurvivalTimer(MAX_VOW_INTERVAL_SEC + 1);
    expect(vows.isVowReadyToManifest()).toBe(true);

    const gojoChoices = vows.rollChoices(3, 'gojo');
    expect(gojoChoices).toHaveLength(3);
    expect(gojoChoices.some((v) => v.sorcerer === 'gojo')).toBe(true);

    const sukunaChoices = vows.rollChoices(3, 'sukuna');
    expect(sukunaChoices.some((v) => v.sorcerer === 'sukuna')).toBe(true);
  });

  it('spawns reactive Endless City civilians that panic near curses and supports Haptics toggle', () => {
    const scene = new THREE.Scene();
    const civs = new CivilianManager(scene, true);
    civs.reset(new THREE.Vector3(0, 0, 0), true);
    expect(civs.civilians.length).toBe(10);

    const firstPos = civs.civilians[0].position.clone();
    civs.triggerPanicNear(firstPos, 6);
    expect(civs.civilians[0].panicking).toBe(true);
    expect(civs.checkHeroicRescue(firstPos)).toBe(true);
    expect(civs.rescueCount).toBe(1);

    const haptics = new HapticsEngine();
    expect(haptics.isEnabled()).toBe(true);
    expect(haptics.toggle()).toBe(false);
    expect(haptics.toggle()).toBe(true);
  });
});

describe('Phase 6: Live-Action Photorealism — Anatomical Rigs, PBR Textures, Post-Processing & GLSL Shaders', () => {
  it('builds articulated anatomical humanoids with zero BoxGeometry limbs', () => {
    const rig = buildAnatomicalHumanoid({
      skinColor: 0xdfb8a0,
      coatColor: 0x0f1420,
      pantsColor: 0x161c2d,
      bootColor: 0x101116,
      sashColor: 0x38bdf8,
      hairColor: 0xf4f7ff,
      headless: true,
    });
    let boxCount = 0;
    let meshCount = 0;
    rig.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        meshCount++;
        if (obj.geometry instanceof THREE.BoxGeometry) boxCount++;
      }
    });
    expect(meshCount).toBeGreaterThanOrEqual(12);
    expect(boxCount).toBe(0);
    expect(rig.leftElbow).toBeDefined();
    expect(rig.rightKnee).toBeDefined();
  });

  it('cycles PostProcessingPipeline quality presets cleanly and creates valid GLSL ShaderMaterials', () => {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera();
    const post = new PostProcessingPipeline(null, scene, cam, 1280, 720, false);
    expect(post.quality).toBe('cinematic');
    expect(post.cycleQuality(1280, 720)).toBe('balanced');
    expect(post.cycleQuality(1280, 720)).toBe('performance');
    expect(post.cycleQuality(1280, 720)).toBe('cinematic');

    const plasma = createCursedPlasmaMaterial(0xfff4c2, 0xff4500);
    const barrier = createFresnelBarrierMaterial(0x38bdf8);
    expect(plasma).toBeInstanceOf(THREE.ShaderMaterial);
    expect(barrier).toBeInstanceOf(THREE.ShaderMaterial);
    expect(plasma.uniforms['uTime'].value).toBe(0);
    expect(barrier.uniforms['uOpacity'].value).toBeGreaterThan(0);

    // Headless PBR texture factory safely returns null textures without throwing
    expect(getAsphaltPbrSet(true).map).toBeNull();
    expect(getGlassTowerPbrSet(true).normalMap).toBeNull();
  });
});


