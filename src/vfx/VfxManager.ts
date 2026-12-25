import * as THREE from 'three';
import type { CombatTarget, TechniqueVfxHooks } from '../techniques/CursedTechnique';
import { createCursedPlasmaMaterial } from './CursedShaders';
import {
  createCursedSwarmSpiritMesh,
  createDivineDogMesh,
  createMahoragaRig,
  createMaxElephantMesh,
  createNueMesh,
  createRainbowDragonMesh,
  createUzumakiVortexMesh,
} from './ShikigamiMeshes';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  bounce: boolean;
}

interface FloatingPopup {
  el: HTMLElement;
  worldPos: THREE.Vector3;
  velY: number;
  life: number;
  maxLife: number;
}

interface TransientSlash {
  group: THREE.Group;
  life: number;
  maxLife: number;
}

interface SlashScar {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface AnimatedShikigami {
  group: THREE.Group;
  life: number;
  maxLife: number;
  updateFn: (t: number, dt: number) => void;
}

interface ThermobaricEffect {
  group: THREE.Group;
  implodeRing: THREE.Mesh;
  corePillar: THREE.Mesh;
  outerPillar: THREE.Mesh;
  crownRing: THREE.Mesh;
  blastWave: THREE.Mesh;
  craterMesh: THREE.Mesh;
  radius: number;
  life: number;
  maxLife: number;
}

/**
 * Manages all 3D visual effects:
 * - Tapered glowing crescent Dismantle projectiles & Cleave grid cage
 * - Swirling Malevolent Shrine pulverized dust cloud & 3-stage Thermobaric Furnace detonation
 * - Simple Domain glowing cyan perimeter ring & auto-counter draw-slashes
 * - Custom 3D Shikigami & Cursed Spirit models for Megumi & Geto
 * - Diced shatter shards, slash scars, impact flash, Domain banner, and damage popups
 */
export class VfxManager implements TechniqueVfxHooks {
  private readonly slashGeo: THREE.BufferGeometry;
  private readonly slashCoreGeo: THREE.BufferGeometry;
  private readonly shardGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
  private readonly scarGeo = new THREE.PlaneGeometry(1, 0.14);

  private readonly particles: Particle[] = [];
  private readonly popups: FloatingPopup[] = [];
  private readonly transientSlashes: TransientSlash[] = [];
  private readonly scars: SlashScar[] = [];
  private readonly animatedShikigamis: AnimatedShikigami[] = [];
  private readonly thermobarics: ThermobaricEffect[] = [];

  private readonly cleaveGroup = new THREE.Group();
  private readonly cleaveLines: THREE.LineSegments;
  private readonly cleavePalmOrb: THREE.Mesh;
  private readonly cleaveLineMat: THREE.LineBasicMaterial;

  private readonly worldTelegraph: THREE.Mesh;
  private readonly worldTelegraphMat: THREE.MeshBasicMaterial;

  private readonly shrineGroup = new THREE.Group();
  private readonly shrineRing: THREE.Mesh;
  private shrineTargetY = 0;

  // Malevolent Shrine Swirling Explosive Cursed Dust Cloud
  private readonly dustCloudGroup = new THREE.Group();
  private readonly dustPoints: THREE.Points;
  private readonly dustMat: THREE.PointsMaterial;
  private readonly dustVortexRing: THREE.Mesh;
  private readonly dustVortexMat: THREE.MeshBasicMaterial;

  // New Shadow Style: Simple Domain Barrier Ring
  private readonly simpleDomainGroup = new THREE.Group();
  private readonly simpleDomainOuter: THREE.Mesh;
  private readonly simpleDomainInner: THREE.Mesh;

  // Enemy Domain & Split-Sky Domain Clash Barrier Dome
  private readonly enemyDomainGroup = new THREE.Group();
  private readonly enemyDomeMesh: THREE.Mesh;
  private readonly playerClashMesh: THREE.Mesh;

  private readonly appEl: HTMLElement | null;
  private readonly worldLabelsEl: HTMLElement | null;
  private readonly impactFlashEl: HTMLElement | null;
  private readonly domainBannerEl: HTMLElement | null;
  private readonly domainVignetteEl: HTMLElement | null;
  private readonly chantBannerEl: HTMLElement | null;

  private impactFlashTimer = 0;
  private mangaImpactTimer = 0;
  private nextSlashId = 1;
  private readonly baseFogColor = new THREE.Color(0x0a1319);
  private readonly domainFogColor = new THREE.Color(0x2d060d);
  private readonly projVec = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene) {
    this.appEl = document.getElementById('app');
    this.worldLabelsEl = document.getElementById('world-labels');
    this.impactFlashEl = document.getElementById('impact-flash');
    this.domainBannerEl = document.getElementById('domain-banner');
    this.domainVignetteEl = document.getElementById('domain-vignette');
    this.chantBannerEl = document.getElementById('chant-banner');

    this.slashGeo = this.buildCrescentGeometry(2.3, 0.42, 16);
    this.slashCoreGeo = this.buildCrescentGeometry(2.15, 0.14, 16);

    // Enemy Domain / Split-Sky Domain Clash Dome
    this.enemyDomeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(26, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshBasicMaterial({
        color: 0xff4500,
        transparent: true,
        opacity: 0.16,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    this.playerClashMesh = new THREE.Mesh(
      new THREE.SphereGeometry(25.6, 24, 14, 0, Math.PI, 0, Math.PI * 0.5),
      new THREE.MeshBasicMaterial({
        color: 0xff2647,
        transparent: true,
        opacity: 0.22,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.playerClashMesh.visible = false;
    this.enemyDomainGroup.add(this.enemyDomeMesh, this.playerClashMesh);
    this.enemyDomainGroup.visible = false;
    this.scene.add(this.enemyDomainGroup);

    // Swirling Explosive Cursed Dust Cloud for Sukuna's Malevolent Shrine
    const dustCount = 320;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 2 + Math.sqrt(Math.random()) * 24;
      dustPos[i * 3] = Math.cos(a) * r;
      dustPos[i * 3 + 1] = 0.5 + Math.random() * 11;
      dustPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    this.dustMat = new THREE.PointsMaterial({
      color: 0xff6b35,
      size: 0.46,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, this.dustMat);
    this.dustVortexMat = new THREE.MeshBasicMaterial({
      color: 0xd9481e,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dustVortexRing = new THREE.Mesh(
      new THREE.CylinderGeometry(24.5, 25.5, 6.5, 32, 1, true),
      this.dustVortexMat,
    );
    this.dustVortexRing.position.y = 3.25;
    this.dustCloudGroup.add(this.dustPoints, this.dustVortexRing);
    this.dustCloudGroup.visible = false;
    this.scene.add(this.dustCloudGroup);

    // New Shadow Style: Simple Domain Barrier Ring (6.2m radius)
    this.simpleDomainOuter = new THREE.Mesh(
      new THREE.RingGeometry(5.95, 6.28, 48),
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.simpleDomainOuter.rotation.x = -Math.PI / 2;
    this.simpleDomainInner = new THREE.Mesh(
      new THREE.RingGeometry(4.4, 4.55, 24),
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.simpleDomainInner.rotation.x = -Math.PI / 2;
    this.simpleDomainGroup.add(this.simpleDomainOuter, this.simpleDomainInner);
    this.simpleDomainGroup.visible = false;
    this.scene.add(this.simpleDomainGroup);

    // World Cutting Slash spatial-rift telegraph beam
    this.worldTelegraphMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamGeo = new THREE.PlaneGeometry(0.45, 52);
    beamGeo.rotateX(-Math.PI / 2);
    beamGeo.translate(0, 0, 26);
    this.worldTelegraph = new THREE.Mesh(beamGeo, this.worldTelegraphMat);
    this.worldTelegraph.visible = false;
    this.scene.add(this.worldTelegraph);

    // Cleave 3D spiderweb / grid overlay
    const maxSegments = 48;
    const linePos = new Float32Array(maxSegments * 2 * 3);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
    this.cleaveLineMat = new THREE.LineBasicMaterial({
      color: 0xff2647,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthTest: false,
    });
    this.cleaveLines = new THREE.LineSegments(lineGeo, this.cleaveLineMat);
    this.cleaveLines.renderOrder = 10;

    this.cleavePalmOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 12, 12),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
      }),
    );

    this.cleaveGroup.add(this.cleaveLines, this.cleavePalmOrb);
    this.cleaveGroup.visible = false;
    this.scene.add(this.cleaveGroup);

    // Malevolent Shrine 3D Monument
    const { group, ring } = this.buildMalevolentShrine();
    this.shrineGroup = group;
    this.shrineRing = ring;
    this.shrineGroup.visible = false;
    this.shrineRing.visible = false;
    this.scene.add(this.shrineGroup, this.shrineRing);
  }

  public setBaseFogHex(hex: number): void {
    this.baseFogColor.setHex(hex);
  }

  private buildCrescentGeometry(width: number, thickness: number, segments: number): THREE.BufferGeometry {
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const angle = (t - 0.5) * Math.PI * 0.92;
      const taper = Math.sin(t * Math.PI);
      const x = Math.sin(angle) * (width * 0.56);
      const zFront = Math.cos(angle) * 0.42;
      const zBack = zFront - thickness * taper;
      positions.push(x, 0, zFront, x, 0, zBack);
      if (i < segments) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private buildMalevolentShrine(): { group: THREE.Group; ring: THREE.Mesh } {
    const group = new THREE.Group();
    const darkWood = new THREE.MeshStandardMaterial({
      color: 0x1a0b0e,
      roughness: 0.72,
      metalness: 0.25,
    });
    const crimsonLacquer = new THREE.MeshStandardMaterial({
      color: 0x8f1126,
      roughness: 0.45,
      metalness: 0.35,
      emissive: 0x2b0309,
    });
    const boneMat = new THREE.MeshStandardMaterial({
      color: 0xe6dccb,
      roughness: 0.55,
      metalness: 0.1,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0xff2647,
      transparent: true,
      opacity: 0.92,
    });

    // Stone dais base
    const base = new THREE.Mesh(new THREE.BoxGeometry(10.5, 1.4, 8.2), darkWood);
    base.position.y = 0.7;
    group.add(base);

    // 4 Corner Pillars
    for (const sx of [-3.6, 3.6]) {
      for (const sz of [-2.4, 2.4]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 5.2, 10), crimsonLacquer);
        col.position.set(sx, 3.9, sz);
        group.add(col);
      }
    }

    // Inner shrine sanctuary dark core with glowing eyes slit
    const core = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.4, 3.0), darkWood);
    core.position.set(0, 3.1, 0);
    group.add(core);

    const mawGlow = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 0.12), glowMat);
    mawGlow.position.set(0, 2.8, 1.56);
    group.add(mawGlow);

    // Lower curved pagoda roof
    const roof1 = new THREE.Mesh(new THREE.ConeGeometry(8.2, 2.3, 4), darkWood);
    roof1.rotation.y = Math.PI / 4;
    roof1.scale.set(1.05, 1, 0.85);
    roof1.position.y = 7.2;
    group.add(roof1);

    // Ridge accent
    const ridge1 = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.35, 0.45), crimsonLacquer);
    ridge1.position.y = 6.3;
    group.add(ridge1);

    // Upper roof tier
    const roof2 = new THREE.Mesh(new THREE.ConeGeometry(5.6, 2.2, 4), darkWood);
    roof2.rotation.y = Math.PI / 4;
    roof2.scale.set(1.1, 1, 0.82);
    roof2.position.y = 9.4;
    group.add(roof2);

    // Stylized Horned Skull Motif on front eaves
    for (let i = -1; i <= 1; i += 2) {
      const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 0), boneMat);
      skull.scale.set(0.95, 1.1, 0.8);
      skull.position.set(i * 0.0, 5.8, 2.75);
      if (i === -1) group.add(skull);

      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.24, 2.1, 6), boneMat);
      horn.position.set(i * 1.15, 6.65, 2.85);
      horn.rotation.z = -i * 0.65;
      horn.rotation.x = 0.25;
      group.add(horn);

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), glowMat);
      eye.position.set(i * 0.34, 5.9, 3.45);
      group.add(eye);
    }

    // Open-Barrier glowing ground sigil ring
    const ringGeo = new THREE.RingGeometry(24.8, 26.2, 72);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff2647,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.08;

    return { group, ring };
  }

  public spawnDismantleMesh(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    rollAngle: number,
    scale = 1,
  ): { id: number; update(pos: THREE.Vector3, dir: THREE.Vector3): void; remove(): void } {
    const id = this.nextSlashId++;
    const group = new THREE.Group();

    const outer = new THREE.Mesh(
      this.slashGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff1f45,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const core = new THREE.Mesh(
      this.slashCoreGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.98,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    core.position.y = 0.01;
    group.add(outer, core);
    group.scale.setScalar(scale);

    const align = (pos: THREE.Vector3, dir: THREE.Vector3) => {
      group.position.copy(pos);
      const target = pos.clone().add(dir);
      group.lookAt(target);
      group.rotateZ(rollAngle);
    };

    align(origin, direction);
    this.scene.add(group);

    return {
      id,
      update: align,
      remove: () => {
        this.scene.remove(group);
        outer.material.dispose();
        core.material.dispose();
      },
    };
  }

  public spawnHitSparks(pos: THREE.Vector3, color: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(0.6 + Math.random() * 0.9);
      this.scene.add(mesh);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 14,
        2.5 + Math.random() * 8,
        (Math.random() - 0.5) * 14,
      );
      this.particles.push({
        mesh,
        vel,
        rotVel: new THREE.Vector3(6, 8, 5),
        life: 0,
        maxLife: 0.25 + Math.random() * 0.28,
        gravity: 20,
        bounce: false,
      });
    }
  }

  public spawnSlashScar(
    pos: THREE.Vector3,
    normal: THREE.Vector3,
    angle: number,
    length: number,
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff2647,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.scarGeo, mat);
    mesh.scale.set(length, 1, 1);
    mesh.position.copy(pos).addScaledVector(normal, 0.04);
    mesh.lookAt(mesh.position.clone().add(normal));
    mesh.rotateZ(angle);
    this.scene.add(mesh);
    this.scars.push({ mesh, life: 0, maxLife: 1.4 });
  }

  public spawnFireArrowMesh(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    scale = 1,
  ): { id: number; update(pos: THREE.Vector3, dir: THREE.Vector3): void; remove(): void } {
    const id = this.nextSlashId++;
    const group = new THREE.Group();

    const shaftMat = new THREE.MeshBasicMaterial({
      color: 0xfff0b8,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
    });
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xff5a14,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
    });

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 2.8, 8), shaftMat);
    shaft.rotation.x = Math.PI / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.95, 8), flameMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 1.5;
    const aura = new THREE.Mesh(new THREE.SphereGeometry(0.48, 10, 10), flameMat);
    aura.scale.set(0.85, 0.85, 2.2);

    group.add(shaft, tip, aura);
    group.scale.setScalar(scale);
    const align = (pos: THREE.Vector3, dir: THREE.Vector3) => {
      group.position.copy(pos);
      group.lookAt(pos.clone().add(dir));
    };
    align(origin, direction);
    this.scene.add(group);

    return {
      id,
      update: align,
      remove: () => {
        this.scene.remove(group);
        shaftMat.dispose();
        flameMat.dispose();
      },
    };
  }

  public spawnEnergyOrbMesh(
    origin: THREE.Vector3,
    colorHex: number,
    coreHex: number,
    radius: number,
  ): { id: number; update(pos: THREE.Vector3, scale?: number): void; remove(): void } {
    const id = this.nextSlashId++;
    const group = new THREE.Group();
    const outerMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: coreHex,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outer = new THREE.Mesh(new THREE.SphereGeometry(radius, 14, 14), outerMat);
    const core = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.56, 12, 12), coreMat);
    group.add(outer, core);
    group.position.copy(origin);
    this.scene.add(group);

    return {
      id,
      update: (pos: THREE.Vector3, scale = 1) => {
        group.position.copy(pos);
        group.scale.setScalar(scale);
      },
      remove: () => {
        this.scene.remove(group);
        outer.geometry.dispose();
        core.geometry.dispose();
        outerMat.dispose();
        coreMat.dispose();
      },
    };
  }

  public spawnEnergyBeam(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    length: number,
    width: number,
    colorHex: number,
    coreHex = 0xffffff,
    duration = 0.28,
  ): void {
    const group = new THREE.Group();
    const outerMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: coreHex,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const cylOuter = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.45, width * 0.45, length, 10), outerMat);
    cylOuter.rotation.x = Math.PI / 2;
    cylOuter.position.z = length * 0.5;
    const cylCore = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.2, width * 0.2, length, 8), coreMat);
    cylCore.rotation.x = Math.PI / 2;
    cylCore.position.z = length * 0.5;
    group.add(cylOuter, cylCore);
    group.position.copy(origin);
    group.lookAt(origin.clone().add(direction));
    this.scene.add(group);
    this.transientSlashes.push({ group, life: 0, maxLife: duration });
  }

  public spawnShockwaveRing(center: THREE.Vector3, maxRadius: number, colorHex: number): void {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(maxRadius * 0.45, maxRadius * 0.65, 32), mat);
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);
    group.position.set(center.x, 0.12, center.z);
    this.scene.add(group);
    this.transientSlashes.push({ group, life: 0, maxLife: 0.32 });
  }

  public spawnFireExplosion(center: THREE.Vector3, radius: number, supercharged: boolean): void {
    const group = new THREE.Group();
    const pillarMat = createCursedPlasmaMaterial(
      supercharged ? 0xfff8dc : 0xffdf94,
      supercharged ? 0xff4500 : 0xff6a1a,
      supercharged ? 2.4 : 1.9,
      0.92,
    );
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.45, radius * 0.65, supercharged ? 24 : 15, 20, 1, true),
      pillarMat,
    );
    pillar.position.y = supercharged ? 12 : 7.5;
    const flashLight = new THREE.PointLight(0xff6a1a, supercharged ? 48 : 28, radius * 4.5, 1.6);
    flashLight.position.y = 3.2;
    group.add(pillar, flashLight);
    group.position.set(center.x, 0.05, center.z);
    this.scene.add(group);
    this.transientSlashes.push({ group, life: 0, maxLife: supercharged ? 0.68 : 0.48 });

    this.spawnHitSparks(center, 0xff6a1a, supercharged ? 36 : 24);
    this.spawnHitSparks(center, 0xffe08a, 14);
  }

  public updateWorldSlashTelegraph(
    active: boolean,
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    progress: number,
    colorHex = 0xff2647,
  ): void {
    if (!active) {
      this.worldTelegraph.visible = false;
      return;
    }
    this.worldTelegraph.visible = true;
    this.worldTelegraph.position.copy(origin);
    this.worldTelegraph.lookAt(origin.clone().add(direction));
    this.worldTelegraph.scale.set(0.35 + progress * 2.2, 1, 1);
    this.worldTelegraphMat.color.setHex(progress > 0.7 ? 0xffffff : colorHex);
    this.worldTelegraphMat.opacity = 0.35 + progress * 0.6;
  }

  public spawnWorldSlashWave(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    width: number,
    length: number,
  ): void {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xff1e45,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const corePlane = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.55, length), mat);
    corePlane.rotation.x = -Math.PI / 2;
    corePlane.position.z = length * 0.5;

    const outerPlane = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.15, length), outerMat);
    outerPlane.rotation.x = -Math.PI / 2;
    outerPlane.position.set(0, -0.04, length * 0.5);

    group.add(corePlane, outerPlane);
    group.position.copy(origin);
    group.lookAt(origin.clone().add(direction));
    this.scene.add(group);
    this.transientSlashes.push({ group, life: 0, maxLife: 0.36 });
  }

  public spawnBlackFlash(pos: THREE.Vector3): void {
    this.spawnHitSparks(pos, 0x050508, 16);
    this.spawnHitSparks(pos, 0xff1138, 22);
    this.spawnHitSparks(pos, 0xffffff, 8);
  }

  public updateCleaveGrid(
    active: boolean,
    target: CombatTarget | null,
    progress: number,
    handPos: THREE.Vector3,
    inSweetSpot = false,
    colorHex = 0xff2647,
  ): void {
    if (!active || !target || !target.isAlive) {
      this.cleaveGroup.visible = false;
      return;
    }

    this.cleaveGroup.visible = true;
    const posAttr = this.cleaveLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    arr.fill(0);

    const cx = target.position.x;
    const cy = target.position.y + target.height * 0.52;
    const cz = target.position.z;
    const r = target.radius * (1.18 + (1 - progress) * 0.22);
    const halfH = target.height * 0.56;

    const segCount = Math.min(46, Math.floor(6 + progress * 40));
    let ptr = 0;

    for (let i = 0; i < segCount; i++) {
      const theta = i * 2.39996 + progress * 1.4;
      const band = ((i % 7) / 6 - 0.5) * 2 * halfH;
      const tilt = ((i % 5) - 2) * 0.32;

      const ox = Math.cos(theta) * r;
      const oz = Math.sin(theta) * r;
      const tx = -Math.sin(theta) * r * 1.18;
      const tz = Math.cos(theta) * r * 1.18;

      arr[ptr++] = cx + ox - tx;
      arr[ptr++] = cy + band - tilt * r;
      arr[ptr++] = cz + oz - tz;

      arr[ptr++] = cx + ox + tx;
      arr[ptr++] = cy + band + tilt * r;
      arr[ptr++] = cz + oz + tz;
    }

    posAttr.needsUpdate = true;
    this.cleaveLineMat.color.setHex(inSweetSpot ? 0xdfb15b : progress > 0.8 ? 0xffffff : colorHex);
    this.cleaveLineMat.opacity = 0.55 + progress * 0.45;

    this.cleavePalmOrb.position.copy(handPos);
    const pulse = 0.7 + progress * 1.4 + Math.sin(performance.now() * 0.03) * 0.25;
    this.cleavePalmOrb.scale.setScalar(pulse);
  }

  public spawnDicedShatter(target: CombatTarget, isPillar: boolean, intensity: number): void {
    const count = isPillar ? 24 : 18;
    const baseColor = isPillar ? 0x5c606b : target.armor > 0.4 ? 0x262933 : 0x1e0c14;
    const seamColor = 0xff2647;
    const cy = target.position.y + target.height * 0.5;

    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: i % 4 === 0 ? seamColor : baseColor,
        roughness: 0.6,
        metalness: 0.25,
        emissive: i % 4 === 0 ? 0x8f0f24 : 0x140407,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.shardGeo, mat);
      const sx = (isPillar ? 0.42 : 0.24) * (0.6 + Math.random() * 1.1);
      const sy = (isPillar ? 0.36 : 0.22) * (0.6 + Math.random() * 1.1);
      const sz = (isPillar ? 0.42 : 0.24) * (0.6 + Math.random() * 1.1);
      mesh.scale.set(sx, sy, sz);
      mesh.position.set(
        target.position.x + (Math.random() - 0.5) * target.radius * 1.4,
        cy + (Math.random() - 0.5) * target.height * 0.75,
        target.position.z + (Math.random() - 0.5) * target.radius * 1.4,
      );
      this.scene.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const spd = (4 + Math.random() * 8) * intensity;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * spd, 4 + Math.random() * 7 * intensity, Math.sin(angle) * spd),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 12,
        ),
        life: 0,
        maxLife: 1.0 + Math.random() * 0.7,
        gravity: 22,
        bounce: true,
      });
    }
  }

  public spawnDomainMonument(center: THREE.Vector3, _radius: number, colorHex = 0xff2647): void {
    this.shrineGroup.position.set(center.x, -10.5, center.z - 8.5);
    this.shrineTargetY = 0;
    this.shrineGroup.visible = true;

    this.shrineRing.position.set(center.x, 0.08, center.z);
    if (this.shrineRing.material instanceof THREE.MeshBasicMaterial) {
      this.shrineRing.material.color.setHex(colorHex);
    }
    this.shrineRing.visible = true;
  }

  public updateDomainVisuals(
    active: boolean,
    remaining: number,
    _totalDuration: number,
    fogHex?: number,
  ): void {
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (active) {
      this.shrineGroup.position.y = THREE.MathUtils.lerp(
        this.shrineGroup.position.y,
        this.shrineTargetY,
        0.09,
      );
      if (this.shrineRing.material instanceof THREE.MeshBasicMaterial) {
        this.shrineRing.material.opacity = 0.55 + Math.sin(performance.now() * 0.008) * 0.22;
      }
      if (fog) {
        fog.color.lerp(fogHex !== undefined ? new THREE.Color(fogHex) : this.domainFogColor, 0.05);
      }
      this.domainVignetteEl?.classList.add('active');
      if (remaining < 1.2) this.shrineTargetY = -10;
    } else {
      if (this.shrineGroup.visible) {
        this.shrineGroup.position.y -= 0.35;
        if (this.shrineGroup.position.y < -11) {
          this.shrineGroup.visible = false;
          this.shrineRing.visible = false;
        }
      }
      if (fog) fog.color.lerp(this.baseFogColor, 0.05);
      this.domainVignetteEl?.classList.remove('active');
    }
  }

  public spawnDomainRandomSlash(
    center: THREE.Vector3,
    radius: number,
    targetPos?: THREE.Vector3,
    colorHex = 0xff2647,
  ): void {
    const pos = targetPos
      ? targetPos.clone()
      : new THREE.Vector3(
          center.x + (Math.random() * 2 - 1) * radius * 0.78,
          0.9 + Math.random() * 4.5,
          center.z + (Math.random() * 2 - 1) * radius * 0.78,
        );

    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: Math.random() > 0.35 ? colorHex : 0xffffff,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const arc = new THREE.Mesh(this.slashCoreGeo, mat);
    arc.scale.set(targetPos ? 1.45 : 2.1, 1, 1.35);
    group.add(arc);
    group.position.copy(pos);
    group.rotation.set(
      (Math.random() - 0.5) * Math.PI,
      Math.random() * Math.PI * 2,
      (Math.random() - 0.5) * Math.PI,
    );
    this.scene.add(group);
    this.transientSlashes.push({ group, life: 0, maxLife: 0.14 });
  }

  public spawnDamagePopup(
    pos: THREE.Vector3,
    text: string,
    kind: 'dismantle' | 'resist' | 'cleave' | 'fire' | 'world' | 'black_flash' | 'domain',
  ): void {
    if (!this.worldLabelsEl) return;
    const el = document.createElement('div');
    el.className = `dmg-popup ${kind}`;
    el.textContent = text;
    this.worldLabelsEl.appendChild(el);
    const big = kind === 'cleave' || kind === 'black_flash' || kind === 'world' || kind === 'fire';
    this.popups.push({
      el,
      worldPos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.45, 0.35, 0)),
      velY: big ? 2.4 : 1.7,
      life: 0,
      maxLife: big ? 0.98 : 0.65,
    });
  }

  public triggerImpactFlash(
    duration = 0.14,
    kind: 'crimson' | 'black_flash' | 'world' = 'crimson',
  ): void {
    this.impactFlashTimer = Math.max(this.impactFlashTimer, duration);
    if (kind === 'black_flash' || kind === 'world') {
      this.triggerMangaImpactFrame(0.095);
    }
    if (this.impactFlashEl) {
      this.impactFlashEl.classList.remove('black-flash', 'world-flash');
      if (kind === 'black_flash') this.impactFlashEl.classList.add('black-flash');
      if (kind === 'world') this.impactFlashEl.classList.add('world-flash');
      this.impactFlashEl.classList.add('active');
    }
  }

  public triggerDomainBanner(show: boolean, jpText?: string, enText?: string): void {
    if (!this.domainBannerEl) return;
    if (jpText) {
      const jpEl = this.domainBannerEl.querySelector('.domain-banner-jp');
      if (jpEl) jpEl.textContent = jpText;
    }
    if (enText) {
      const enEl = this.domainBannerEl.querySelector('.domain-banner-en');
      if (enEl) enEl.textContent = enText;
    }
    this.domainBannerEl.classList.toggle('show', show);
    if (show) {
      window.setTimeout(() => {
        this.domainBannerEl?.classList.remove('show');
      }, 2600);
    }
  }

  public triggerChantBanner(stage: number, customText?: string): void {
    if (!this.chantBannerEl) return;
    if (stage <= 0) {
      this.chantBannerEl.classList.remove('show');
      return;
    }
    if (customText) {
      this.chantBannerEl.textContent = customText;
    } else {
      const lines = [
        '龍鱗 — SCALE OF THE DRAGON',
        '反発 — RECOIL',
        '番の流星 — TWIN METEORS',
      ];
      this.chantBannerEl.textContent = lines[Math.min(2, stage - 1)];
    }
    this.chantBannerEl.classList.add('show');
  }

  public updateDomainDustCloud(
    active: boolean,
    center: THREE.Vector3,
    radius: number,
    intensity: number,
  ): void {
    if (!active || intensity <= 0.02) {
      this.dustCloudGroup.visible = false;
      return;
    }
    this.dustCloudGroup.visible = true;
    this.dustCloudGroup.position.set(center.x, 0, center.z);
    const scale = radius / 26;
    this.dustCloudGroup.scale.set(scale, 1, scale);
    this.dustCloudGroup.rotation.y += 0.018 + intensity * 0.025;
    this.dustMat.opacity = 0.25 + intensity * 0.65;
    this.dustMat.size = 0.36 + intensity * 0.34;
    this.dustMat.color.setHex(intensity >= 0.75 ? 0xff9f45 : 0xd9542b);
    this.dustVortexMat.opacity = 0.06 + intensity * 0.16;
  }

  public spawnThermobaricDetonation(center: THREE.Vector3, radius: number): void {
    const group = new THREE.Group();
    group.position.set(center.x, 0.06, center.z);

    // Stage 1: Vacuum implosion ring sucking oxygen inward
    const implodeRing = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.85, radius * 1.05, 40),
      new THREE.MeshBasicMaterial({
        color: 0xffd580,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    implodeRing.rotation.x = -Math.PI / 2;
    implodeRing.position.y = 1.2;

    // Stage 2: Colossal 68m Towering Incandescent Flame Pillar (inner white-gold + outer crimson-orange)
    const corePillar = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.32, radius * 0.48, 68, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xfff8dc,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    corePillar.position.y = 34;

    const outerPillar = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.62, radius * 0.86, 66, 22, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xff5a1f,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    outerPillar.position.y = 33;

    // Towering mushroom fire crown at the top of the pillar
    const crownRing = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.72, radius * 0.22, 12, 28),
      new THREE.MeshBasicMaterial({
        color: 0xff7b24,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    crownRing.rotation.x = Math.PI / 2;
    crownRing.position.y = 44;

    // Stage 3: Ground-level Overpressure Shockwave Ring + Scorched Crater Decal
    const blastWave = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 1.0, 44),
      new THREE.MeshBasicMaterial({
        color: 0xffa042,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    blastWave.rotation.x = -Math.PI / 2;
    blastWave.position.y = 0.28;

    const craterMesh = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.92, 36),
      new THREE.MeshBasicMaterial({
        color: 0x1c0805,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      }),
    );
    craterMesh.rotation.x = -Math.PI / 2;
    craterMesh.position.y = 0.04;

    group.add(implodeRing, corePillar, outerPillar, crownRing, blastWave, craterMesh);
    this.scene.add(group);
    this.thermobarics.push({
      group,
      implodeRing,
      corePillar,
      outerPillar,
      crownRing,
      blastWave,
      craterMesh,
      radius,
      life: 0,
      maxLife: 2.35,
    });

    this.spawnHitSparks(center.clone().add(new THREE.Vector3(0, 2, 0)), 0xff6a1a, 42);
    this.spawnHitSparks(center.clone().add(new THREE.Vector3(0, 6, 0)), 0xfff0b3, 24);
  }

  public updateSimpleDomainRing(active: boolean, pos: THREE.Vector3, radius = 6.2): void {
    if (!active) {
      this.simpleDomainGroup.visible = false;
      return;
    }
    this.simpleDomainGroup.visible = true;
    this.simpleDomainGroup.position.set(pos.x, Math.max(0.08, pos.y + 0.08), pos.z);
    const scale = radius / 6.2;
    this.simpleDomainGroup.scale.set(scale, 1, scale);
    this.simpleDomainOuter.rotation.z += 0.025;
    this.simpleDomainInner.rotation.z -= 0.04;
  }

  public spawnSimpleDomainCounterSlash(origin: THREE.Vector3, targetPos: THREE.Vector3): void {
    const mid = origin.clone().lerp(targetPos, 0.55);
    mid.y = Math.max(1.1, targetPos.y + 1.0);
    const dir = targetPos.clone().sub(origin).normalize();
    this.spawnEnergyBeam(origin.clone().add(new THREE.Vector3(0, 1.2, 0)), dir, origin.distanceTo(targetPos) + 1.2, 0.32, 0x38bdf8, 0xffffff, 0.16);
    this.spawnHitSparks(mid, 0x7dd3fc, 14);
  }

  public spawnDivineDogLunge(origin: THREE.Vector3, direction: THREE.Vector3, distance: number): void {
    const dog = createDivineDogMesh();
    const start = origin.clone();
    const dir = direction.clone().normalize();
    dog.position.copy(start);
    dog.lookAt(start.clone().add(dir));
    this.scene.add(dog);
    this.animatedShikigamis.push({
      group: dog,
      life: 0,
      maxLife: 0.36,
      updateFn: (t) => {
        const ease = 1 - Math.pow(1 - t, 2);
        dog.position.copy(start).addScaledVector(dir, distance * ease);
        dog.position.y = Math.max(0.55, start.y + Math.sin(t * Math.PI) * 0.75);
        const s = t > 0.78 ? 1 - (t - 0.78) / 0.22 : 1;
        dog.scale.setScalar(Math.max(0.05, s));
      },
    });
  }

  public spawnMaxElephantManifest(origin: THREE.Vector3, direction: THREE.Vector3, scale: number): void {
    const elephant = createMaxElephantMesh();
    const dir = direction.clone().normalize();
    const basePos = origin.clone().add(new THREE.Vector3(0, 2.2, 0)).addScaledVector(dir, 1.5);
    elephant.position.copy(basePos);
    elephant.lookAt(basePos.clone().add(dir));
    elephant.scale.setScalar(0.85 * scale);
    this.scene.add(elephant);
    this.animatedShikigamis.push({
      group: elephant,
      life: 0,
      maxLife: 0.72,
      updateFn: (t) => {
        elephant.position.y = basePos.y + Math.sin(t * Math.PI) * 0.45;
        const fade = t > 0.7 ? 1 - (t - 0.7) / 0.3 : Math.min(1, t * 5);
        elephant.scale.setScalar(Math.max(0.05, 0.85 * scale * fade));
      },
    });
  }

  public spawnNueSwoop(strikePos: THREE.Vector3, scale: number): void {
    const nue = createNueMesh();
    const startY = strikePos.y + 11;
    nue.position.set(strikePos.x, startY, strikePos.z);
    nue.scale.setScalar(1.1 * scale);
    this.scene.add(nue);
    this.animatedShikigamis.push({
      group: nue,
      life: 0,
      maxLife: 0.65,
      updateFn: (t) => {
        nue.position.y = startY - Math.sin(t * Math.PI) * 4.5;
        nue.rotation.y += 0.08;
        const s = t > 0.72 ? 1 - (t - 0.72) / 0.28 : 1;
        nue.scale.setScalar(Math.max(0.05, 1.1 * scale * s));
      },
    });
  }

  public spawnMahoragaRig(
    origin: THREE.Vector3,
  ): { update(pos: THREE.Vector3, facingYaw: number, dt: number, swinging: boolean): void; remove(): void } {
    const rig = createMahoragaRig(this.scene, origin);
    return {
      update: (pos, yaw, dt, swinging) => rig.update(pos, yaw, dt, swinging),
      remove: () => rig.remove(this.scene),
    };
  }

  public spawnCursedSwarmSpirit(
    origin: THREE.Vector3,
  ): { id: number; update(pos: THREE.Vector3, dir?: THREE.Vector3): void; remove(): void } {
    const id = this.nextSlashId++;
    const spirit = createCursedSwarmSpiritMesh();
    spirit.position.copy(origin);
    this.scene.add(spirit);
    return {
      id,
      update: (pos: THREE.Vector3, dir?: THREE.Vector3) => {
        spirit.position.copy(pos);
        if (dir && dir.lengthSq() > 0.001) {
          spirit.lookAt(pos.clone().add(dir));
        }
        spirit.rotation.z += 0.14;
      },
      remove: () => {
        this.scene.remove(spirit);
        spirit.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) {
              for (const m of obj.material) m.dispose();
            } else {
              obj.material.dispose();
            }
          }
        });
      },
    };
  }

  public spawnRainbowDragonSweep(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    length: number,
    scale: number,
  ): void {
    const dragon = createRainbowDragonMesh(Math.min(22, length * 0.55));
    const dir = direction.clone().normalize();
    const start = origin.clone();
    dragon.position.copy(start);
    dragon.lookAt(start.clone().add(dir));
    dragon.scale.setScalar(0.95 * scale);
    this.scene.add(dragon);
    this.animatedShikigamis.push({
      group: dragon,
      life: 0,
      maxLife: 0.62,
      updateFn: (t) => {
        dragon.position.copy(start).addScaledVector(dir, length * 0.65 * t);
        dragon.rotation.z = Math.sin(t * Math.PI * 4) * 0.22;
        const s = t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1;
        dragon.scale.setScalar(Math.max(0.05, 0.95 * scale * s));
      },
    });
  }

  public spawnUzumakiVortex(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    radius: number,
    length: number,
  ): void {
    const vortex = createUzumakiVortexMesh(Math.max(1.2, radius * 0.42));
    const dir = direction.clone().normalize();
    const start = origin.clone().addScaledVector(dir, 2.2);
    vortex.position.copy(start);
    vortex.lookAt(start.clone().add(dir));
    this.scene.add(vortex);
    this.animatedShikigamis.push({
      group: vortex,
      life: 0,
      maxLife: 0.72,
      updateFn: (t, dt) => {
        vortex.position.copy(start).addScaledVector(dir, Math.min(18, length * 0.35) * t);
        vortex.rotation.z += dt * 11;
        const s = t < 0.2 ? 0.5 + t * 2.5 : t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
        vortex.scale.setScalar(Math.max(0.05, s));
      },
    });
  }

  public triggerMangaImpactFrame(durationSec = 0.095): void {
    this.mangaImpactTimer = Math.max(this.mangaImpactTimer, durationSec);
    this.appEl?.classList.add('manga-impact');
  }

  public updateEnemyDomainVisuals(
    active: boolean,
    center: THREE.Vector3,
    radius: number,
    enemyColorHex: number,
    isClashing: boolean,
    playerColorHex: number,
    balance: number,
  ): void {
    if (!active) {
      this.enemyDomainGroup.visible = false;
      return;
    }
    this.enemyDomainGroup.visible = true;
    this.enemyDomainGroup.position.set(center.x, 0, center.z);
    const scale = radius / 26;
    this.enemyDomainGroup.scale.set(scale, scale, scale);
    const enemyMat = this.enemyDomeMesh.material as THREE.MeshBasicMaterial;
    enemyMat.color.setHex(enemyColorHex);
    enemyMat.opacity = isClashing ? 0.22 : 0.17;

    this.playerClashMesh.visible = isClashing;
    if (isClashing) {
      const pMat = this.playerClashMesh.material as THREE.MeshBasicMaterial;
      pMat.color.setHex(playerColorHex);
      pMat.opacity = 0.16 + (balance / 100) * 0.2;
      this.playerClashMesh.rotation.y += 0.02;
    }
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, width: number, height: number): void {
    if (this.impactFlashTimer > 0) {
      this.impactFlashTimer -= dt;
      if (this.impactFlashTimer <= 0) {
        this.impactFlashEl?.classList.remove('active');
      }
    }
    if (this.mangaImpactTimer > 0) {
      this.mangaImpactTimer -= dt;
      if (this.mangaImpactTimer <= 0) {
        this.appEl?.classList.remove('manga-impact');
      }
    }

    // Update animated 3-stage Thermobaric Shrine Detonations
    for (let i = this.thermobarics.length - 1; i >= 0; i--) {
      const tb = this.thermobarics[i];
      tb.life += dt;
      const t = tb.life;
      const implodeMat = tb.implodeRing.material as THREE.MeshBasicMaterial;
      const coreMat = tb.corePillar.material as THREE.MeshBasicMaterial;
      const outerMat = tb.outerPillar.material as THREE.MeshBasicMaterial;
      const crownMat = tb.crownRing.material as THREE.MeshBasicMaterial;
      const waveMat = tb.blastWave.material as THREE.MeshBasicMaterial;
      const craterMat = tb.craterMesh.material as THREE.MeshBasicMaterial;

      if (t < 0.35) {
        // Stage 1: Vacuum Implosion sucking dust & oxygen inward
        const p = t / 0.35;
        const s = Math.max(0.08, 1 - p * 0.92);
        tb.implodeRing.scale.setScalar(s);
        implodeMat.opacity = 0.9 * (1 - p * 0.35);
      } else {
        implodeMat.opacity = 0;
        // Stage 2: Colossal 68m Towering Incandescent Flame Pillar
        const pillarT = Math.min(1, (t - 0.35) / 1.55);
        const rise = Math.min(1, (t - 0.35) / 0.22);
        const fade = Math.max(0, 1 - Math.pow(pillarT, 1.5));
        tb.corePillar.scale.set(0.6 + rise * 0.55, 0.1 + rise * 0.9, 0.6 + rise * 0.55);
        tb.outerPillar.scale.set(0.5 + rise * 0.65, 0.1 + rise * 0.9, 0.5 + rise * 0.65);
        tb.outerPillar.rotation.y += dt * 3.5;
        coreMat.opacity = 0.94 * fade;
        outerMat.opacity = 0.82 * fade;

        // Mushroom Fire Crown expanding at top
        tb.crownRing.scale.setScalar(0.4 + pillarT * 1.35);
        tb.crownRing.position.y = 32 + pillarT * 24;
        crownMat.opacity = 0.78 * fade;

        // Stage 3: Ground Overpressure Shockwave & Scorched Crater
        const waveT = Math.min(1, (t - 0.35) / 0.95);
        tb.blastWave.scale.setScalar(1 + waveT * (tb.radius * 1.25));
        waveMat.opacity = Math.max(0, 0.92 * (1 - waveT));
        craterMat.opacity = Math.max(0, 0.68 * (1 - Math.max(0, (t - 1.2) / 1.15)));
      }

      if (tb.life >= tb.maxLife) {
        this.scene.remove(tb.group);
        tb.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            (obj.material as THREE.Material).dispose();
          }
        });
        this.thermobarics.splice(i, 1);
      }
    }

    // Update animated 3D Shikigami & Cursed Spirit manifestations
    for (let i = this.animatedShikigamis.length - 1; i >= 0; i--) {
      const s = this.animatedShikigamis[i];
      s.life += dt;
      const t = Math.min(1, s.life / s.maxLife);
      s.updateFn(t, dt);
      if (s.life >= s.maxLife) {
        this.scene.remove(s.group);
        s.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) {
              for (const m of obj.material) m.dispose();
            } else {
              obj.material.dispose();
            }
          }
        });
        this.animatedShikigamis.splice(i, 1);
      }
    }

    // Update particles / diced shards
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;

      if (p.bounce && p.mesh.position.y < 0.12) {
        p.mesh.position.y = 0.12;
        p.vel.y *= -0.35;
        p.vel.x *= 0.72;
        p.vel.z *= 0.72;
      }

      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      if (p.mesh.material instanceof THREE.Material && 'opacity' in p.mesh.material) {
        (p.mesh.material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial).opacity = alpha;
      }

      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        if (p.mesh.material instanceof THREE.Material) p.mesh.material.dispose();
        this.particles.splice(i, 1);
      }
    }

    // Update transient Domain slashes & GLSL plasma explosions
    for (let i = this.transientSlashes.length - 1; i >= 0; i--) {
      const s = this.transientSlashes[i];
      s.life += dt;
      const t = s.life / s.maxLife;
      const child = s.group.children[0] as THREE.Mesh;
      if (child?.material instanceof THREE.MeshBasicMaterial) {
        child.material.opacity = Math.max(0, 1 - t);
      } else if (child?.material instanceof THREE.ShaderMaterial) {
        if (child.material.uniforms['uTime']) child.material.uniforms['uTime'].value += dt;
        if (child.material.uniforms['uOpacity']) {
          child.material.uniforms['uOpacity'].value = Math.max(0, (1 - t) * 0.95);
        }
      }
      const lightChild = s.group.children[1];
      if (lightChild instanceof THREE.PointLight) {
        lightChild.intensity *= Math.max(0, 1 - dt * 4.5);
      }
      s.group.scale.multiplyScalar(1 + dt * 3);
      if (s.life >= s.maxLife) {
        this.scene.remove(s.group);
        if (child?.material instanceof THREE.Material) child.material.dispose();
        this.transientSlashes.splice(i, 1);
      }
    }

    // Update slash scars
    for (let i = this.scars.length - 1; i >= 0; i--) {
      const s = this.scars[i];
      s.life += dt;
      if (s.mesh.material instanceof THREE.MeshBasicMaterial) {
        s.mesh.material.opacity = Math.max(0, 0.85 * (1 - s.life / s.maxLife));
      }
      if (s.life >= s.maxLife) {
        this.scene.remove(s.mesh);
        if (s.mesh.material instanceof THREE.Material) s.mesh.material.dispose();
        this.scars.splice(i, 1);
      }
    }

    // Update projected 2D damage popups
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life += dt;
      pop.worldPos.y += pop.velY * dt;
      pop.velY *= Math.max(0, 1 - dt * 2.5);

      this.projVec.copy(pop.worldPos).project(camera);
      if (this.projVec.z >= 1 || this.projVec.z <= -1) {
        pop.el.style.opacity = '0';
      } else {
        const x = (this.projVec.x * 0.5 + 0.5) * width;
        const y = (-this.projVec.y * 0.5 + 0.5) * height;
        pop.el.style.left = `${x.toFixed(1)}px`;
        pop.el.style.top = `${y.toFixed(1)}px`;
        pop.el.style.opacity = String(Math.max(0, 1 - pop.life / pop.maxLife));
      }

      if (pop.life >= pop.maxLife) {
        pop.el.remove();
        this.popups.splice(i, 1);
      }
    }
  }

  public clearTransient(): void {
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      if (p.mesh.material instanceof THREE.Material) p.mesh.material.dispose();
    }
    this.particles.length = 0;
    for (const s of this.transientSlashes) {
      this.scene.remove(s.group);
    }
    this.transientSlashes.length = 0;
    for (const s of this.scars) {
      this.scene.remove(s.mesh);
    }
    this.scars.length = 0;
    for (const s of this.animatedShikigamis) {
      this.scene.remove(s.group);
    }
    this.animatedShikigamis.length = 0;
    for (const tb of this.thermobarics) {
      this.scene.remove(tb.group);
    }
    this.thermobarics.length = 0;
    for (const pop of this.popups) {
      pop.el.remove();
    }
    this.popups.length = 0;
    this.cleaveGroup.visible = false;
    this.shrineGroup.visible = false;
    this.shrineRing.visible = false;
    this.dustCloudGroup.visible = false;
    this.simpleDomainGroup.visible = false;
    this.enemyDomainGroup.visible = false;
    this.mangaImpactTimer = 0;
    this.appEl?.classList.remove('manga-impact');
    this.domainVignetteEl?.classList.remove('active');
    this.domainBannerEl?.classList.remove('show');
    this.impactFlashEl?.classList.remove('active');
  }
}
