import * as THREE from 'three';
import type { CombatTarget, DamageResult, DamageSource } from '../techniques/CursedTechnique';
import { InfiniteCityscape } from './InfiniteCityscape';

export type ArenaId = 'cityscape' | 'forest' | 'savanna' | 'shibuya';

export interface ArenaMeta {
  id: ArenaId;
  name: string;
  kanji: string;
  subtitle: string;
  baseFogHex: number;
  baseSkyHex: number;
  isInfinite: boolean;
}

export const ARENA_METAS: Record<ArenaId, ArenaMeta> = {
  cityscape: {
    id: 'cityscape',
    name: 'Endless City',
    kanji: '無限都市',
    subtitle: 'Ever-expanding destructible metropolis',
    baseFogHex: 0x0a0b14,
    baseSkyHex: 0x070810,
    isInfinite: true,
  },
  forest: {
    id: 'forest',
    name: 'Cursed Forest',
    kanji: '月夜の呪森',
    subtitle: 'Moonlit cedar grove & ancient torii',
    baseFogHex: 0x0a1319,
    baseSkyHex: 0x071017,
    isInfinite: false,
  },
  savanna: {
    id: 'savanna',
    name: 'Dusk Savanna',
    kanji: '黄昏の草原',
    subtitle: 'Golden acacia plains & boulders',
    baseFogHex: 0x2a1810,
    baseSkyHex: 0x22120b,
    isInfinite: false,
  },
  shibuya: {
    id: 'shibuya',
    name: 'Shibuya Night',
    kanji: '渋谷事変',
    subtitle: 'Rain-slicked intersection & pillars',
    baseFogHex: 0x0b0a12,
    baseSkyHex: 0x08070d,
    isInfinite: false,
  },
};

type PropKind = 'cedar' | 'acacia' | 'boulder' | 'pillar';

export class DestructibleProp implements CombatTarget {
  public readonly id: string;
  public readonly name: string;
  public readonly position: THREE.Vector3;
  public readonly radius: number;
  public readonly height: number;
  public readonly maxHp: number;
  public hp: number;
  public readonly armor: number;
  public isAlive = true;
  public readonly isPillar = true;
  public readonly propKind: PropKind;

  public readonly group = new THREE.Group();
  private readonly intactGroup = new THREE.Group();
  private readonly stumpMesh: THREE.Mesh;
  private readonly flashMats: THREE.MeshStandardMaterial[] = [];
  private flashTimer = 0;
  private shakeTimer = 0;

  constructor(index: number, kind: PropKind, x: number, z: number) {
    this.id = `prop_${kind}_${index}`;
    this.propKind = kind;
    this.position = new THREE.Vector3(x, 0, z);
    this.group.position.set(x, 0, z);

    if (kind === 'cedar') {
      this.name = 'Ancient Cedar';
      this.radius = 0.85;
      this.height = 7.4;
      this.maxHp = 210;
      this.armor = 0.2;

      const barkMat = new THREE.MeshStandardMaterial({ color: 0x2b1e19, roughness: 0.92 });
      const foliageMat = new THREE.MeshStandardMaterial({ color: 0x102821, roughness: 0.85 });
      this.flashMats.push(barkMat, foliageMat);

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.64, 5.2, 8), barkMat);
      trunk.position.y = 2.6;
      trunk.castShadow = true;
      trunk.receiveShadow = true;

      const tier1 = new THREE.Mesh(new THREE.ConeGeometry(2.35, 3.0, 8), foliageMat);
      tier1.position.y = 4.6;
      tier1.castShadow = true;
      const tier2 = new THREE.Mesh(new THREE.ConeGeometry(1.8, 2.7, 8), foliageMat);
      tier2.position.y = 6.3;
      tier2.castShadow = true;
      const tier3 = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.1, 7), foliageMat);
      tier3.position.y = 7.7;

      this.intactGroup.add(trunk, tier1, tier2, tier3);
      this.stumpMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.58, 0.66, 0.7, 8),
        new THREE.MeshStandardMaterial({ color: 0x3b2a20, roughness: 0.9 }),
      );
      this.stumpMesh.position.y = 0.35;
    } else if (kind === 'acacia') {
      this.name = 'Savanna Acacia';
      this.radius = 0.85;
      this.height = 5.6;
      this.maxHp = 200;
      this.armor = 0.2;

      const barkMat = new THREE.MeshStandardMaterial({ color: 0x453121, roughness: 0.9 });
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0x3b4d22, roughness: 0.82 });
      this.flashMats.push(barkMat, canopyMat);

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.55, 4.4, 8), barkMat);
      trunk.position.y = 2.2;
      trunk.rotation.z = 0.06;
      trunk.castShadow = true;

      const crown1 = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.2, 0.72, 10), canopyMat);
      crown1.position.set(0.2, 4.6, 0);
      crown1.castShadow = true;
      const crown2 = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 1.5, 0.55, 9), canopyMat);
      crown2.position.set(-0.5, 5.2, 0.3);

      this.intactGroup.add(trunk, crown1, crown2);
      this.stumpMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.58, 0.62, 8),
        new THREE.MeshStandardMaterial({ color: 0x4f3825, roughness: 0.9 }),
      );
      this.stumpMesh.position.y = 0.31;
    } else if (kind === 'boulder') {
      this.name = 'Sandstone Boulder';
      this.radius = 1.15;
      this.height = 3.0;
      this.maxHp = 280;
      this.armor = 0.45;

      const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a5b3b, roughness: 0.88 });
      this.flashMats.push(rockMat);

      const rock1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35, 0), rockMat);
      rock1.scale.set(1.05, 1.2, 0.95);
      rock1.position.y = 1.3;
      rock1.castShadow = true;
      rock1.receiveShadow = true;
      const rock2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.82, 0), rockMat);
      rock2.position.set(0.7, 0.7, 0.45);
      rock2.castShadow = true;

      this.intactGroup.add(rock1, rock2);
      this.stumpMesh = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.95, 0),
        new THREE.MeshStandardMaterial({ color: 0x6b452c, roughness: 0.92 }),
      );
      this.stumpMesh.scale.set(1.2, 0.35, 1.1);
      this.stumpMesh.position.y = 0.22;
    } else {
      this.name = 'Concrete Pillar';
      this.radius = 0.92;
      this.height = 6.2;
      this.maxHp = 260;
      this.armor = 0.35;

      const concreteMat = new THREE.MeshStandardMaterial({ color: 0x474b57, roughness: 0.85 });
      this.flashMats.push(concreteMat);

      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.92, 6.2, 10), concreteMat);
      col.position.y = 3.1;
      col.castShadow = true;
      col.receiveShadow = true;

      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.48, 2.1),
        new THREE.MeshStandardMaterial({ color: 0x383c48, roughness: 0.78 }),
      );
      cap.position.y = 6.2;

      this.intactGroup.add(col, cap);
      this.stumpMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 0.98, 0.72, 9),
        new THREE.MeshStandardMaterial({ color: 0x2c2f38, roughness: 0.9 }),
      );
      this.stumpMesh.position.y = 0.36;
    }

    this.hp = this.maxHp;
    this.stumpMesh.visible = false;

    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(this.radius + 0.04, 0.035, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0x8f152a, transparent: true, opacity: 0.42 }),
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.07;

    this.group.add(this.intactGroup, this.stumpMesh, collar);
  }

  public takeDamage(rawAmount: number, source: DamageSource): DamageResult {
    if (!this.isAlive) return { dealt: 0, killed: false, resisted: false };

    const mitigated =
      source === 'dismantle' ? Math.max(1, Math.round(rawAmount * (1 - this.armor))) : rawAmount;
    const resisted = source === 'dismantle' && this.armor >= 0.3;

    this.hp = Math.max(0, this.hp - mitigated);
    this.flashTimer = 0.14;
    this.shakeTimer = 0.18;

    if (this.hp <= 0) {
      this.isAlive = false;
      this.intactGroup.visible = false;
      this.stumpMesh.visible = true;
      return { dealt: mitigated, killed: true, resisted };
    }
    return { dealt: mitigated, killed: false, resisted };
  }

  public setPinned(pinned: boolean): void {
    for (const m of this.flashMats) {
      m.emissive.setHex(pinned ? 0x550814 : 0x000000);
    }
  }

  public update(dt: number): void {
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      for (const m of this.flashMats) {
        m.emissive.setHex(this.flashTimer > 0 ? 0x771422 : 0x000000);
      }
    }
    if (this.shakeTimer > 0) {
      this.shakeTimer -= dt;
      this.group.position.x = this.position.x + (Math.random() - 0.5) * 0.12;
      this.group.position.z = this.position.z + (Math.random() - 0.5) * 0.12;
    } else {
      this.group.position.x = this.position.x;
      this.group.position.z = this.position.z;
    }
  }

  public reset(): void {
    this.hp = this.maxHp;
    this.isAlive = true;
    this.intactGroup.visible = true;
    this.stumpMesh.visible = false;
    this.flashTimer = 0;
    this.shakeTimer = 0;
    for (const m of this.flashMats) {
      m.emissive.setHex(0x000000);
    }
  }
}

export type SolarSpeedMode = 'paused' | 'normal' | 'fast';
export type TimePreset = 'dawn' | 'day' | 'sunset' | 'night';
export type WeatherMode = 'clear' | 'rain' | 'storm';

export interface CitySolarState {
  timeOfDay: number;
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  nightFactor: number;
  skyColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  dirColor: THREE.Color;
  dirIntensity: number;
  rimIntensity: number;
  label: string;
}

const SOLAR_KEYS = [
  { t: 0.0, sky: 0x050710, fog: 0x080a14, hemiSky: 0x2f3c60, hemiGnd: 0x0d0912, dir: 0x9ab8e8, dirInt: 0.62, hemiInt: 0.48, fogDen: 0.0155 },
  { t: 0.2, sky: 0x161224, fog: 0x221728, hemiSky: 0x5c425c, hemiGnd: 0x181014, dir: 0xe88e5a, dirInt: 0.68, hemiInt: 0.54, fogDen: 0.014 },
  { t: 0.27, sky: 0x553644, fog: 0x9e5e44, hemiSky: 0xd99c80, hemiGnd: 0x2b1e1b, dir: 0xeb9e52, dirInt: 0.96, hemiInt: 0.66, fogDen: 0.012 },
  { t: 0.36, sky: 0x426f9e, fog: 0x6f92b5, hemiSky: 0x9ec0de, hemiGnd: 0x2a303b, dir: 0xf2e8d5, dirInt: 1.22, hemiInt: 0.76, fogDen: 0.0095 },
  { t: 0.5, sky: 0x38699e, fog: 0x698eb3, hemiSky: 0xa6c7e2, hemiGnd: 0x2e3340, dir: 0xf5f5f5, dirInt: 1.32, hemiInt: 0.82, fogDen: 0.009 },
  { t: 0.67, sky: 0x42648f, fog: 0x7a8fa6, hemiSky: 0xa8bbd4, hemiGnd: 0x2a2c36, dir: 0xe6cca5, dirInt: 1.12, hemiInt: 0.72, fogDen: 0.0105 },
  { t: 0.76, sky: 0x4f2028, fog: 0x9c462b, hemiSky: 0xd97d56, hemiGnd: 0x241215, dir: 0xe66530, dirInt: 0.98, hemiInt: 0.62, fogDen: 0.0125 },
  { t: 0.84, sky: 0x120e1e, fog: 0x191020, hemiSky: 0x483354, hemiGnd: 0x120b14, dir: 0x92b2e8, dirInt: 0.64, hemiInt: 0.5, fogDen: 0.0145 },
  { t: 1.0, sky: 0x050710, fog: 0x080a14, hemiSky: 0x2f3c60, hemiGnd: 0x0d0912, dir: 0x9ab8e8, dirInt: 0.62, hemiInt: 0.48, fogDen: 0.0155 },
];

export function sampleCitySolarState(rawTime: number): CitySolarState {
  const timeOfDay = ((rawTime % 1) + 1) % 1;
  let k0 = SOLAR_KEYS[0];
  let k1 = SOLAR_KEYS[1];
  for (let i = 0; i < SOLAR_KEYS.length - 1; i++) {
    if (timeOfDay >= SOLAR_KEYS[i].t && timeOfDay <= SOLAR_KEYS[i + 1].t) {
      k0 = SOLAR_KEYS[i];
      k1 = SOLAR_KEYS[i + 1];
      break;
    }
  }
  const span = Math.max(0.0001, k1.t - k0.t);
  const alpha = Math.max(0, Math.min(1, (timeOfDay - k0.t) / span));

  const elev = (timeOfDay - 0.25) * Math.PI * 2;
  const sunDir = new THREE.Vector3(Math.cos(elev), Math.sin(elev), 0.32).normalize();
  const moonDir = new THREE.Vector3(-Math.cos(elev), -Math.sin(elev), -0.32).normalize();

  // nightFactor: 0 at bright midday, 1 at midnight
  const nightFactor = Math.max(0, Math.min(1, 1 - (sunDir.y + 0.18) / 0.58));

  const skyColor = new THREE.Color(k0.sky).lerp(new THREE.Color(k1.sky), alpha);
  const fogColor = new THREE.Color(k0.fog).lerp(new THREE.Color(k1.fog), alpha);
  const hemiSky = new THREE.Color(k0.hemiSky).lerp(new THREE.Color(k1.hemiSky), alpha);
  const hemiGround = new THREE.Color(k0.hemiGnd).lerp(new THREE.Color(k1.hemiGnd), alpha);
  const dirColor = new THREE.Color(k0.dir).lerp(new THREE.Color(k1.dir), alpha);
  const dirIntensity = k0.dirInt + (k1.dirInt - k0.dirInt) * alpha;
  const hemiIntensity = k0.hemiInt + (k1.hemiInt - k0.hemiInt) * alpha;
  const fogDensity = k0.fogDen + (k1.fogDen - k0.fogDen) * alpha;

  const label =
    timeOfDay >= 0.21 && timeOfDay < 0.33
      ? 'DAWN'
      : timeOfDay >= 0.33 && timeOfDay < 0.69
        ? 'DAY'
        : timeOfDay >= 0.69 && timeOfDay < 0.83
          ? 'SUNSET'
          : 'NIGHT';

  return {
    timeOfDay,
    sunDir,
    moonDir,
    nightFactor,
    skyColor,
    fogColor,
    fogDensity,
    hemiSky,
    hemiGround,
    hemiIntensity,
    dirColor,
    dirIntensity,
    rimIntensity: 0.18 + nightFactor * 0.42,
    label,
  };
}

/**
 * Multi-biome 3D Arena Manager supporting:
 * - Endless City with dynamic Day–Night Solar Cycle (default)
 * - Moonlit Cursed Forest
 * - Golden Dusk Savanna
 * - Shibuya Night
 */
export class ArenaManager {
  public readonly halfSize = 34;
  public currentArena: ArenaId = 'cityscape';
  public props: DestructibleProp[] = [];
  public cityscape: InfiniteCityscape | null = null;

  private readonly root = new THREE.Group();
  private ambientMotes: THREE.Points | null = null;
  private moteTime = 0;

  // Dynamic City Day–Night Solar Cycle + Weather (Clear / Rain / Storm)
  private timeOfDay = 0.24; // Starts at Golden Dawn so the sun visibly rises over the skyline!
  private solarSpeed: SolarSpeedMode = 'normal';
  private weatherMode: WeatherMode = 'clear';
  private rainLines: THREE.LineSegments | null = null;
  private lightningFlash = 0;
  private lightningCooldown = 5.5;
  private currentFogHex = ARENA_METAS.cityscape.baseFogHex;
  private cityHemi: THREE.HemisphereLight | null = null;
  private cityKeyLight: THREE.DirectionalLight | null = null;
  private cityRimLight: THREE.DirectionalLight | null = null;
  private skyOrbGroup: THREE.Group | null = null;
  private sunMesh: THREE.Group | null = null;
  private moonMesh: THREE.Group | null = null;

  constructor(private readonly scene: THREE.Scene, initialArena: ArenaId = 'cityscape') {
    this.scene.add(this.root);
    this.createRainCurtain();
    this.loadArena(initialArena);
  }

  private createRainCurtain(): void {
    const streakCount = 380;
    const positions = new Float32Array(streakCount * 6);
    for (let i = 0; i < streakCount; i++) {
      const x = (Math.random() - 0.5) * 44;
      const y = Math.random() * 24;
      const z = (Math.random() - 0.5) * 44;
      positions[i * 6] = x;
      positions[i * 6 + 1] = y;
      positions[i * 6 + 2] = z;
      positions[i * 6 + 3] = x + 0.14;
      positions[i * 6 + 4] = y - 1.15;
      positions[i * 6 + 5] = z + 0.08;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xaad4ff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(geo, mat);
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);
  }

  public getWeatherMode(): WeatherMode {
    return this.weatherMode;
  }

  public setWeatherMode(mode: WeatherMode): void {
    this.weatherMode = mode;
    if (this.rainLines) {
      this.rainLines.visible = mode === 'rain' || mode === 'storm';
    }
    this.cityscape?.setWetRoad(mode === 'rain' || mode === 'storm');
  }

  public getMeta(): ArenaMeta {
    return ARENA_METAS[this.currentArena];
  }

  public isInfinite(): boolean {
    return ARENA_METAS[this.currentArena].isInfinite;
  }

  public getCurrentFogHex(): number {
    return this.currentFogHex;
  }

  public getTimeOfDay(): number {
    return this.timeOfDay;
  }

  public getTimeLabel(): string {
    return sampleCitySolarState(this.timeOfDay).label;
  }

  public getSolarSpeed(): SolarSpeedMode {
    return this.solarSpeed;
  }

  public setSolarSpeed(mode: SolarSpeedMode): void {
    this.solarSpeed = mode;
  }

  public setTimeOfDay(t: number): void {
    this.timeOfDay = ((t % 1) + 1) % 1;
    if (this.currentArena === 'cityscape') {
      this.applyCitySolarState();
    }
  }

  public setTimePreset(preset: TimePreset): void {
    const map: Record<TimePreset, number> = {
      dawn: 0.255,
      day: 0.48,
      sunset: 0.755,
      night: 0.02,
    };
    this.setTimeOfDay(map[preset]);
  }

  public getActiveProps(): CombatTarget[] {
    if (this.cityscape) return this.cityscape.getActiveProps();
    return this.props;
  }

  public getSectorLabel(): string | null {
    if (!this.cityscape) return null;
    return `BLK ${this.cityscape.currentSectorX},${this.cityscape.currentSectorZ} · ${this.getTimeLabel()}`;
  }

  public loadArena(arenaId: ArenaId): void {
    this.currentArena = arenaId;
    this.clearCurrent();

    const meta = ARENA_METAS[arenaId];
    this.currentFogHex = meta.baseFogHex;
    this.scene.background = new THREE.Color(meta.baseSkyHex);
    this.scene.fog = new THREE.FogExp2(
      meta.baseFogHex,
      arenaId === 'savanna' ? 0.0115 : arenaId === 'cityscape' ? 0.012 : 0.0145,
    );

    if (arenaId === 'cityscape') {
      this.buildCityscape();
    } else if (arenaId === 'forest') {
      this.buildForest();
    } else if (arenaId === 'savanna') {
      this.buildSavanna();
    } else {
      this.buildShibuya();
    }
  }

  private clearCurrent(): void {
    if (this.cityscape) {
      this.cityscape.dispose();
      this.cityscape = null;
    }
    while (this.root.children.length > 0) {
      const child = this.root.children[0];
      this.root.remove(child);
    }
    this.props = [];
    this.ambientMotes = null;
    this.cityHemi = null;
    this.cityKeyLight = null;
    this.cityRimLight = null;
    this.skyOrbGroup = null;
    this.sunMesh = null;
    this.moonMesh = null;
  }

  private buildCityscape(): void {
    const hemi = new THREE.HemisphereLight(0x4a5980, 0x160a10, 0.9);
    const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.35);
    keyLight.position.set(28, 36, 18);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    const d = 34;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;

    const rim = new THREE.DirectionalLight(0xdc143c, 0.42);
    rim.position.set(-22, 14, -24);

    this.cityHemi = hemi;
    this.cityKeyLight = keyLight;
    this.cityRimLight = rim;
    this.root.add(hemi, keyLight, keyLight.target, rim);

    // Orbiting Sun & Moon Sky Rig
    const skyRig = new THREE.Group();
    const sunGroup = new THREE.Group();
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(5.6, 18, 18),
      new THREE.MeshBasicMaterial({ color: 0xfff3c4, fog: false }),
    );
    const sunHalo = new THREE.Mesh(
      new THREE.SphereGeometry(10.5, 16, 16),
      new THREE.MeshBasicMaterial({
        color: 0xff8c42,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    sunGroup.add(sunDisc, sunHalo);

    const moonGroup = new THREE.Group();
    const moonDisc = new THREE.Mesh(
      new THREE.SphereGeometry(4.0, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xdce8ff, fog: false }),
    );
    const moonHalo = new THREE.Mesh(
      new THREE.SphereGeometry(7.2, 14, 14),
      new THREE.MeshBasicMaterial({
        color: 0x6ea8ff,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    moonGroup.add(moonDisc, moonHalo);

    skyRig.add(sunGroup, moonGroup);
    this.skyOrbGroup = skyRig;
    this.sunMesh = sunGroup;
    this.moonMesh = moonGroup;
    this.root.add(skyRig);

    this.cityscape = new InfiniteCityscape(false);
    this.root.add(this.cityscape.root);
    this.addFloatingMotes(0xff4765, 65);
    this.applyCitySolarState();
  }

  private applyCitySolarState(playerPos?: THREE.Vector3): void {
    const solar = sampleCitySolarState(this.timeOfDay);
    this.currentFogHex = solar.fogColor.getHex();
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(solar.skyColor);
    } else {
      this.scene.background = solar.skyColor.clone();
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(solar.fogColor);
      this.scene.fog.density = solar.fogDensity;
    }

    if (this.cityHemi) {
      this.cityHemi.color.copy(solar.hemiSky);
      this.cityHemi.groundColor.copy(solar.hemiGround);
      this.cityHemi.intensity = solar.hemiIntensity;
    }

    const px = playerPos?.x ?? 0;
    const pz = playerPos?.z ?? 0;
    if (this.skyOrbGroup && this.sunMesh && this.moonMesh) {
      this.skyOrbGroup.position.set(px, 0, pz);
      const orbitDist = 96;
      this.sunMesh.position.copy(solar.sunDir).multiplyScalar(orbitDist);
      this.sunMesh.visible = solar.sunDir.y > -0.18;
      this.moonMesh.position.copy(solar.moonDir).multiplyScalar(orbitDist);
      this.moonMesh.visible = solar.moonDir.y > -0.18;
    }

    if (this.cityKeyLight) {
      const activeDir = solar.sunDir.y >= -0.05 ? solar.sunDir : solar.moonDir;
      this.cityKeyLight.position.set(
        px + activeDir.x * 42,
        Math.max(8, activeDir.y * 54),
        pz + activeDir.z * 42,
      );
      this.cityKeyLight.target.position.set(px, 0, pz);
      this.cityKeyLight.target.updateMatrixWorld();
      this.cityKeyLight.color.copy(solar.dirColor);
      this.cityKeyLight.intensity = solar.dirIntensity;
    }

    if (this.cityRimLight) {
      this.cityRimLight.intensity = solar.rimIntensity;
    }

    this.cityscape?.setDaylightFactor(solar.nightFactor);
  }

  private makeGroundTexture(kind: ArenaId): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (kind === 'forest') {
        ctx.fillStyle = '#0f1b16';
        ctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 7000; i++) {
          const x = Math.random() * 512;
          const y = Math.random() * 512;
          const moss = Math.random() > 0.35;
          ctx.fillStyle = moss
            ? `rgb(${16 + Math.floor(Math.random() * 22)}, ${34 + Math.floor(Math.random() * 28)}, ${22 + Math.floor(Math.random() * 18)})`
            : `rgb(${28 + Math.floor(Math.random() * 18)}, ${24 + Math.floor(Math.random() * 14)}, ${18 + Math.floor(Math.random() * 10)})`;
          ctx.fillRect(x, y, 2, 2);
        }
        // Faint mossy stone path slabs
        ctx.fillStyle = 'rgba(130, 150, 145, 0.08)';
        for (let y = 16; y < 496; y += 64) {
          ctx.fillRect(216, y, 80, 44);
        }
      } else if (kind === 'savanna') {
        ctx.fillStyle = '#5c4125';
        ctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 7500; i++) {
          const x = Math.random() * 512;
          const y = Math.random() * 512;
          const grass = Math.random() > 0.42;
          ctx.fillStyle = grass
            ? `rgb(${132 + Math.floor(Math.random() * 44)}, ${98 + Math.floor(Math.random() * 34)}, ${40 + Math.floor(Math.random() * 20)})`
            : `rgb(${95 + Math.floor(Math.random() * 30)}, ${64 + Math.floor(Math.random() * 22)}, ${36 + Math.floor(Math.random() * 15)})`;
          ctx.fillRect(x, y, 3, 2);
        }
      } else {
        ctx.fillStyle = '#12131a';
        ctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 6500; i++) {
          const v = 14 + Math.floor(Math.random() * 24);
          ctx.fillStyle = `rgb(${v}, ${v + 1}, ${v + 6})`;
          ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
        }
        ctx.fillStyle = 'rgba(218, 214, 206, 0.14)';
        for (let x = 28; x < 484; x += 64) ctx.fillRect(x, 224, 34, 64);
        for (let y = 28; y < 484; y += 64) ctx.fillRect(224, y, 64, 34);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private addSharedCenterRing(colorHex: number): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4.55, 4.72, 64),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.3,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    this.root.add(ring);
  }

  private addFloatingMotes(colorHex: number, count: number): void {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() * 2 - 1) * 32;
      pos[i * 3 + 1] = 0.8 + Math.random() * 6.5;
      pos[i * 3 + 2] = (Math.random() * 2 - 1) * 32;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: colorHex,
      size: 0.22,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ambientMotes = new THREE.Points(geo, mat);
    this.root.add(this.ambientMotes);
  }

  private buildForest(): void {
    const hemi = new THREE.HemisphereLight(0x527a8c, 0x121d18, 0.82);
    const moon = new THREE.DirectionalLight(0xcbe8ff, 1.15);
    moon.position.set(22, 36, 16);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1024, 1024);
    const d = 32;
    moon.shadow.camera.left = -d;
    moon.shadow.camera.right = d;
    moon.shadow.camera.top = d;
    moon.shadow.camera.bottom = -d;
    const rim = new THREE.DirectionalLight(0xdc143c, 0.45);
    rim.position.set(-22, 12, -24);
    this.root.add(hemi, moon, rim);

    // Moon orb in night sky
    const moonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(4.5, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xdff2ff }),
    );
    moonMesh.position.set(42, 48, -68);
    this.root.add(moonMesh);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(this.halfSize * 2.4, this.halfSize * 2.4),
      new THREE.MeshStandardMaterial({
        map: this.makeGroundTexture('forest'),
        roughness: 0.88,
        metalness: 0.06,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.root.add(floor);
    this.addSharedCenterRing(0xdc143c);

    // Ancient crimson Torii gate at north edge of clearing
    const toriiMat = new THREE.MeshStandardMaterial({ color: 0x8f1526, roughness: 0.65 });
    const toriiCapMat = new THREE.MeshStandardMaterial({ color: 0x16141a, roughness: 0.7 });
    const torii = new THREE.Group();
    torii.position.set(0, 0, -24);
    const pL = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 8.2, 10), toriiMat);
    pL.position.set(-4.2, 4.1, 0);
    const pR = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 8.2, 10), toriiMat);
    pR.position.set(4.2, 4.1, 0);
    const beam1 = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.65, 0.85), toriiCapMat);
    beam1.position.set(0, 8.3, 0);
    const beam2 = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.5, 0.65), toriiMat);
    beam2.position.set(0, 6.7, 0);
    torii.add(pL, pR, beam1, beam2);
    this.root.add(torii);

    // Outer treeline perimeter silhouette
    const outerTrunk = new THREE.MeshStandardMaterial({ color: 0x1a1310, roughness: 0.95 });
    const outerPine = new THREE.MeshStandardMaterial({ color: 0x0a1c17, roughness: 0.9 });
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const dist = 37 + (i % 3) * 4.5;
      const t = new THREE.Group();
      t.position.set(Math.cos(a) * dist, 0, Math.sin(a) * dist);
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 7, 6), outerTrunk);
      tr.position.y = 3.5;
      const cn = new THREE.Mesh(new THREE.ConeGeometry(3.2, 9.5, 7), outerPine);
      cn.position.y = 8.5;
      t.add(tr, cn);
      this.root.add(t);
    }

    // 10 Destructible Ancient Cedars inside the arena
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const r = i % 2 === 0 ? 14.5 : 21.5;
      const prop = new DestructibleProp(i, 'cedar', Math.cos(a) * r, Math.sin(a) * r);
      this.props.push(prop);
      this.root.add(prop.group);
    }

    // Glowing cursed fireflies / forest spores
    this.addFloatingMotes(0x9fffe0, 95);
  }

  private buildSavanna(): void {
    const hemi = new THREE.HemisphereLight(0xffb86c, 0x3b2414, 0.95);
    const sun = new THREE.DirectionalLight(0xffcb80, 1.35);
    sun.position.set(-28, 22, -26);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const d = 32;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    const warmBounce = new THREE.DirectionalLight(0xdc3c28, 0.38);
    warmBounce.position.set(22, 10, 22);
    this.root.add(hemi, sun, warmBounce);

    // Low golden-crimson sunset sun on the horizon
    const sunOrb = new THREE.Mesh(
      new THREE.SphereGeometry(7.2, 18, 18),
      new THREE.MeshBasicMaterial({ color: 0xff8a3d }),
    );
    sunOrb.position.set(-55, 19, -78);
    this.root.add(sunOrb);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(this.halfSize * 2.5, this.halfSize * 2.5),
      new THREE.MeshStandardMaterial({
        map: this.makeGroundTexture('savanna'),
        roughness: 0.92,
        metalness: 0.04,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.root.add(floor);
    this.addSharedCenterRing(0xff7733);

    // Distant sandstone mesas around the horizon
    const mesaMat = new THREE.MeshStandardMaterial({ color: 0x3d2217, roughness: 0.95 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const dist = 54 + (i % 3) * 10;
      const h = 8 + (i % 4) * 4.5;
      const mesa = new THREE.Mesh(
        new THREE.CylinderGeometry(8 + (i % 3) * 3, 13 + (i % 3) * 4, h, 7),
        mesaMat,
      );
      mesa.position.set(Math.cos(a) * dist, h / 2 - 0.5, Math.sin(a) * dist);
      this.root.add(mesa);
    }

    // Dry savanna grass tufts scattered around the clearing
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x9c7b32, roughness: 0.9 });
    for (let i = 0; i < 36; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 7 + Math.random() * 24;
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.85, 5), grassMat);
      tuft.position.set(Math.cos(a) * r, 0.35, Math.sin(a) * r);
      this.root.add(tuft);
    }

    // 10 Destructible Acacia Trees & Sandstone Boulders
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      const r = i % 2 === 0 ? 13.5 : 20.5;
      const kind: PropKind = i % 2 === 0 ? 'acacia' : 'boulder';
      const prop = new DestructibleProp(i, kind, Math.cos(a) * r, Math.sin(a) * r);
      this.props.push(prop);
      this.root.add(prop.group);
    }

    // Golden sunset dust motes
    this.addFloatingMotes(0xffc978, 85);
  }

  private buildShibuya(): void {
    const hemi = new THREE.HemisphereLight(0x3a4259, 0x160b0f, 0.72);
    const moon = new THREE.DirectionalLight(0xcdd8f5, 0.95);
    moon.position.set(22, 38, 18);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1024, 1024);
    const d = 32;
    moon.shadow.camera.left = -d;
    moon.shadow.camera.right = d;
    moon.shadow.camera.top = d;
    moon.shadow.camera.bottom = -d;
    const rim = new THREE.DirectionalLight(0xdc143c, 0.52);
    rim.position.set(-20, 12, -26);
    this.root.add(hemi, moon, rim);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(this.halfSize * 2.2, this.halfSize * 2.2),
      new THREE.MeshStandardMaterial({
        map: this.makeGroundTexture('shibuya'),
        roughness: 0.48,
        metalness: 0.22,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.root.add(floor);
    this.addSharedCenterRing(0xdc143c);

    // Distant city towers
    const bMat = new THREE.MeshStandardMaterial({ color: 0x0b0c14, roughness: 0.8 });
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2;
      const dist = 46 + (i % 3) * 8;
      const h = 22 + ((i * 7) % 34);
      const b = new THREE.Mesh(new THREE.BoxGeometry(11, h, 10), bMat);
      b.position.set(Math.cos(angle) * dist, h / 2 - 0.5, Math.sin(angle) * dist);
      b.lookAt(0, h / 2 - 0.5, 0);
      this.root.add(b);
    }

    // 4 Corner streetlamps
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x20232d, metalness: 0.6, roughness: 0.4 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd7a3 });
    for (const [x, z] of [
      [-18, -18],
      [18, -18],
      [-18, 18],
      [18, 18],
    ]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 7.6, 8), poleMat);
      pole.position.set(x, 3.8, z);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.18, 0.35), bulbMat);
      lamp.position.set(x, 7.55, z);
      const light = new THREE.PointLight(0xffb878, 16, 22, 1.8);
      light.position.set(x, 7.2, z);
      this.root.add(pole, lamp, light);
    }

    // 8 Destructible concrete pillars
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const prop = new DestructibleProp(i, 'pillar', Math.cos(a) * 13.5, Math.sin(a) * 13.5);
      this.props.push(prop);
      this.root.add(prop.group);
    }
  }

  public resetProps(): void {
    if (this.cityscape) {
      this.cityscape.resetDestroyed();
    } else {
      for (const p of this.props) p.reset();
    }
  }

  public update(dt: number, playerPos?: THREE.Vector3): void {
    if (this.cityscape && playerPos) {
      this.cityscape.update(dt, playerPos);
      const speedRate = this.solarSpeed === 'fast' ? 1 / 32 : this.solarSpeed === 'normal' ? 1 / 120 : 0;
      if (speedRate > 0) {
        this.timeOfDay = (this.timeOfDay + dt * speedRate) % 1;
      }
      this.applyCitySolarState(playerPos);
    } else {
      for (const p of this.props) p.update(dt);
    }
    if (this.ambientMotes) {
      this.moteTime += dt;
      if (playerPos && this.cityscape) {
        this.ambientMotes.position.set(playerPos.x, Math.sin(this.moteTime * 0.8) * 0.25, playerPos.z);
      } else {
        this.ambientMotes.position.y = Math.sin(this.moteTime * 0.8) * 0.25;
      }
      this.ambientMotes.rotation.y = this.moteTime * 0.025;
    }

    // Dynamic Rain / Storm Weather
    if (this.rainLines && this.rainLines.visible) {
      const px = playerPos?.x ?? 0;
      const pz = playerPos?.z ?? 0;
      this.rainLines.position.set(px, 0, pz);
      const posAttr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const fall = (this.weatherMode === 'storm' ? 32 : 22) * dt;
      for (let i = 0; i < arr.length; i += 6) {
        arr[i + 1] -= fall;
        arr[i + 4] -= fall;
        if (arr[i + 1] < 0) {
          arr[i + 1] += 24;
          arr[i + 4] += 24;
        }
      }
      posAttr.needsUpdate = true;

      if (this.weatherMode === 'storm') {
        this.lightningCooldown -= dt;
        if (this.lightningCooldown <= 0) {
          this.lightningFlash = 0.22;
          this.lightningCooldown = 5.5 + Math.random() * 7.5;
        }
        if (this.lightningFlash > 0) {
          this.lightningFlash -= dt;
          if (this.cityKeyLight) {
            this.cityKeyLight.intensity += 2.6 * (this.lightningFlash / 0.22);
          }
        }
      }
    }
  }
}
