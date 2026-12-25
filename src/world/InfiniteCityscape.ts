import * as THREE from 'three';
import type { CombatTarget, DamageResult, DamageSource } from '../techniques/CursedTechnique';

export const CITY_CHUNK_SIZE = 52;
export type DistrictKind = 'plaza' | 'downtown' | 'avenue' | 'overpass';

/** Deterministic integer hash for (cx, cz) -> 0..1 */
export function chunkHash(cx: number, cz: number, salt = 0): number {
  let n = Math.imul(cx, 374761393) + Math.imul(cz, 668265263) + Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function getDistrictForChunk(cx: number, cz: number): DistrictKind {
  if (cx === 0 && cz === 0) return 'plaza';
  const h = chunkHash(cx, cz, 7);
  if (h < 0.34) return 'downtown';
  if (h < 0.64) return 'avenue';
  if (h < 0.84) return 'overpass';
  return 'plaza';
}

interface FallingDebris {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
}

export interface LooseRubbleChunk {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  armed: boolean;
  life: number;
}

export class CityBuildingProp implements CombatTarget {
  public readonly id: string;
  public readonly name: string;
  public readonly position: THREE.Vector3;
  public readonly radius: number;
  public readonly height: number;
  public readonly maxHp: number;
  public hp: number;
  public readonly armor: number;
  public isAlive: boolean;
  public readonly isPillar = true;
  public isCollapsing = false;
  public collapseMode: 'crumble' | 'slice_split' = 'crumble';

  public readonly group = new THREE.Group();
  private readonly intactMesh: THREE.Mesh;
  private readonly upperSplitMesh: THREE.Mesh;
  private readonly rubbleGroup = new THREE.Group();
  private readonly debrisGroup = new THREE.Group();
  private readonly fallingDebris: FallingDebris[] = [];
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly rubbleMaterials: THREE.MeshStandardMaterial[] = [];
  private flashTimer = 0;
  private shakeTimer = 0;
  private collapseTimer = 0;
  private readonly collapseDuration = 0.82;
  private collapseDirX = 0.6;
  private collapseDirZ = 0.4;
  private crashTriggered = false;

  constructor(
    id: string,
    name: string,
    x: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    maxHp: number,
    armor: number,
    destroyedAlready: boolean,
    matTemplate: THREE.MeshStandardMaterial,
    private readonly onDestroyed: (id: string, pos: THREE.Vector3, radius: number, isSlashSplit: boolean) => void,
    private readonly onCrashImpact?: (impactPos: THREE.Vector3, radius: number) => void,
  ) {
    this.id = id;
    this.name = name;
    this.position = new THREE.Vector3(x, 0, z);
    this.radius = Math.max(width, depth) * 0.52;
    this.height = height;
    this.maxHp = maxHp;
    this.hp = destroyedAlready ? 0 : maxHp;
    this.armor = armor;
    this.isAlive = !destroyedAlready;

    this.group.position.set(x, 0, z);
    this.mat = matTemplate.clone();
    this.intactMesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), this.mat);
    this.intactMesh.position.y = height * 0.5;
    this.intactMesh.castShadow = true;
    this.intactMesh.receiveShadow = true;
    this.intactMesh.visible = !destroyedAlready;

    // Upper half mesh revealed during diagonal slash-split collapse
    this.upperSplitMesh = new THREE.Mesh(new THREE.BoxGeometry(width, height * 0.54, depth), this.mat);
    this.upperSplitMesh.position.y = height * 0.72;
    this.upperSplitMesh.castShadow = true;
    this.upperSplitMesh.visible = false;

    this.buildRubblePile(width, depth);
    this.rubbleGroup.visible = destroyedAlready;

    this.group.add(this.intactMesh, this.upperSplitMesh, this.rubbleGroup, this.debrisGroup);
  }

  private buildRubblePile(width: number, depth: number): void {
    const slabMatLight = new THREE.MeshStandardMaterial({
      color: 0x626878,
      roughness: 0.92,
      metalness: 0.08,
    });
    const slabMatMid = new THREE.MeshStandardMaterial({
      color: 0x484d5c,
      roughness: 0.94,
      metalness: 0.1,
    });
    const rebarMat = new THREE.MeshStandardMaterial({
      color: 0x2a2d36,
      roughness: 0.65,
      metalness: 0.55,
    });
    this.rubbleMaterials.push(slabMatLight, slabMatMid, rebarMat);

    // Cracked dust/concrete base pad
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.max(width, depth) * 0.62, Math.max(width, depth) * 0.72, 0.24, 9),
      slabMatMid,
    );
    base.position.y = 0.12;
    base.receiveShadow = true;
    this.rubbleGroup.add(base);

    // 8 tilted jagged concrete slabs & broken blocks scattered on the floor
    const chunkCount = 8;
    for (let i = 0; i < chunkCount; i++) {
      const angle = (i / chunkCount) * Math.PI * 2 + (i % 2) * 0.35;
      const dist = (i === 0 ? 0.08 : 0.22 + ((i * 37) % 10) * 0.04) * Math.max(width, depth);
      const cw = Math.max(0.75, width * (0.22 + (i % 3) * 0.08));
      const ch = 0.45 + (i % 4) * 0.32;
      const cd = Math.max(0.75, depth * (0.2 + ((i + 1) % 3) * 0.08));
      const chunk = new THREE.Mesh(
        new THREE.BoxGeometry(cw, ch, cd),
        i % 2 === 0 ? slabMatLight : slabMatMid,
      );
      chunk.position.set(Math.cos(angle) * dist, ch * 0.42, Math.sin(angle) * dist);
      chunk.rotation.set(
        ((i % 3) - 1) * 0.38,
        angle + 0.4,
        (((i + 1) % 3) - 1) * 0.42,
      );
      chunk.castShadow = true;
      chunk.receiveShadow = true;
      this.rubbleGroup.add(chunk);
    }

    // 3 protruding bent rebar beams
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + 0.3;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.8 + i * 0.45, 5), rebarMat);
      bar.position.set(Math.cos(a) * width * 0.18, 0.85, Math.sin(a) * depth * 0.18);
      bar.rotation.set(0.35 * Math.cos(a), 0, 0.45 * Math.sin(a));
      this.rubbleGroup.add(bar);
    }
  }

  private spawnCollapseDebris(): void {
    const chunkMat = this.rubbleMaterials[0] ?? this.mat;
    const count = 14;
    for (let i = 0; i < count; i++) {
      const size = 0.45 + Math.random() * 0.95;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(size, size * (0.55 + Math.random() * 0.6), size * 0.85),
        chunkMat,
      );
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * this.radius * 0.85;
      const y = 1.2 + Math.random() * Math.min(this.height * 0.75, 11);
      mesh.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
      mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.debrisGroup.add(mesh);
      this.fallingDebris.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(angle) * (3.5 + Math.random() * 5.5),
          2.5 + Math.random() * 4.5,
          Math.sin(angle) * (3.5 + Math.random() * 5.5),
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9,
        ),
        life: 1.8 + Math.random() * 0.8,
      });
    }
  }

  public takeDamage(rawAmount: number, source: DamageSource): DamageResult {
    if (!this.isAlive) return { dealt: 0, killed: false, resisted: false };
    const mitigated =
      source === 'dismantle' ? Math.max(1, Math.round(rawAmount * (1 - this.armor))) : rawAmount;
    const resisted = source === 'dismantle' && this.armor >= 0.35;

    this.hp = Math.max(0, this.hp - mitigated);
    this.flashTimer = 0.14;
    this.shakeTimer = 0.2;

    // Progressive visible structural damage
    const hpRatio = this.hp / Math.max(1, this.maxHp);
    if (hpRatio < 0.65 && hpRatio > 0) {
      const dmgTilt = hpRatio < 0.3 ? 0.085 : 0.038;
      this.intactMesh.rotation.z = dmgTilt;
      this.intactMesh.rotation.x = dmgTilt * 0.45;
      this.mat.color.setHex(hpRatio < 0.3 ? 0x8b7e7e : 0xc8c0c0);
    }

    if (this.hp <= 0) {
      this.isAlive = false;
      this.isCollapsing = true;
      this.collapseTimer = 0;
      this.crashTriggered = false;
      const isSlashSplit = source === 'dismantle' || source === 'cleave' || source === 'world_slash';
      this.collapseMode = isSlashSplit ? 'slice_split' : 'crumble';
      this.collapseDirX = (Math.random() > 0.5 ? 1 : -1) * (0.55 + Math.random() * 0.35);
      this.collapseDirZ = (Math.random() > 0.5 ? 1 : -1) * (0.45 + Math.random() * 0.35);

      if (isSlashSplit) {
        // Shear cleanly into lower half + diagonally sliding upper skyscraper half
        this.intactMesh.scale.set(1, 0.46, 1);
        this.intactMesh.position.y = this.height * 0.23;
        this.upperSplitMesh.visible = true;
        this.upperSplitMesh.position.set(0, this.height * 0.72, 0);
        this.upperSplitMesh.rotation.set(0, 0, 0);
      }

      this.rubbleGroup.visible = true;
      this.rubbleGroup.scale.set(0.25, 0.15, 0.25);
      this.spawnCollapseDebris();
      this.onDestroyed(this.id, this.position, this.radius, isSlashSplit);
      return { dealt: mitigated, killed: true, resisted };
    }
    return { dealt: mitigated, killed: false, resisted };
  }

  public setPinned(pinned: boolean): void {
    this.mat.emissive.setHex(pinned ? 0x550814 : 0x000000);
  }

  public update(dt: number): void {
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.mat.emissive.setHex(this.flashTimer > 0 ? 0x8a1828 : 0x000000);
    }

    if (this.isCollapsing) {
      this.collapseTimer += dt;
      const t = Math.min(1, this.collapseTimer / this.collapseDuration);
      const ease = t * t;

      if (this.collapseMode === 'slice_split') {
        // Upper half visibly shears off diagonally along a 35° cut plane and crashes onto the street!
        const slide = ease * Math.min(11, this.height * 0.65);
        this.upperSplitMesh.position.set(
          this.collapseDirX * slide,
          Math.max(0.4, this.height * 0.72 * (1 - ease * 0.96)),
          this.collapseDirZ * slide,
        );
        this.upperSplitMesh.rotation.z = -this.collapseDirX * ease * 1.15;
        this.upperSplitMesh.rotation.x = this.collapseDirZ * ease * 0.95;
        this.intactMesh.scale.y = Math.max(0.04, 0.46 * (1 - ease * 0.92));
        this.intactMesh.position.y = Math.max(0.18, this.height * 0.23 * (1 - ease));

        if (!this.crashTriggered && t >= 0.72) {
          this.crashTriggered = true;
          const crashPos = new THREE.Vector3(
            this.position.x + this.collapseDirX * slide,
            0,
            this.position.z + this.collapseDirZ * slide,
          );
          this.onCrashImpact?.(crashPos, this.radius + 3.2);
        }
      } else {
        // Standard violent downward crumble
        this.intactMesh.scale.set(1 + ease * 0.08, Math.max(0.04, 1 - ease * 0.96), 1 + ease * 0.08);
        this.intactMesh.position.y = Math.max(0.2, this.height * 0.5 * (1 - ease));
        this.intactMesh.rotation.z = this.collapseDirX * ease * 0.55;
        this.intactMesh.rotation.x = this.collapseDirZ * ease * 0.55;
      }

      this.group.position.x = this.position.x + (Math.random() - 0.5) * 0.35 * (1 - t);
      this.group.position.z = this.position.z + (Math.random() - 0.5) * 0.35 * (1 - t);

      const rScale = 0.25 + 0.75 * Math.min(1, t * 1.35);
      this.rubbleGroup.scale.set(rScale, rScale, rScale);

      if (t >= 1) {
        this.isCollapsing = false;
        this.intactMesh.visible = false;
        this.upperSplitMesh.visible = false;
        this.rubbleGroup.scale.set(1, 1, 1);
        this.group.position.x = this.position.x;
        this.group.position.z = this.position.z;
      }
    } else if (this.shakeTimer > 0) {
      this.shakeTimer -= dt;
      this.group.position.x = this.position.x + (Math.random() - 0.5) * 0.16;
      this.group.position.z = this.position.z + (Math.random() - 0.5) * 0.16;
    } else {
      this.group.position.x = this.position.x;
      this.group.position.z = this.position.z;
    }

    // Update tumbling falling concrete debris chunks
    for (let i = this.fallingDebris.length - 1; i >= 0; i--) {
      const d = this.fallingDebris[i];
      d.life -= dt;
      d.vel.y -= 24 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rotVel.x * dt;
      d.mesh.rotation.y += d.rotVel.y * dt;
      d.mesh.rotation.z += d.rotVel.z * dt;
      if (d.mesh.position.y < 0.24) {
        d.mesh.position.y = 0.24;
        d.vel.y = Math.abs(d.vel.y) * 0.28;
        d.vel.x *= 0.62;
        d.vel.z *= 0.62;
        d.rotVel.multiplyScalar(0.55);
      }
      if (d.life <= 0) {
        this.debrisGroup.remove(d.mesh);
        d.mesh.geometry.dispose();
        this.fallingDebris.splice(i, 1);
      }
    }
  }

  public dispose(): void {
    this.intactMesh.geometry.dispose();
    this.upperSplitMesh.geometry.dispose();
    this.mat.dispose();
    this.rubbleGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    for (const d of this.fallingDebris) d.mesh.geometry.dispose();
    this.fallingDebris.length = 0;
    for (const m of this.rubbleMaterials) m.dispose();
  }
}

interface CityChunk {
  key: string;
  cx: number;
  cz: number;
  district: DistrictKind;
  group: THREE.Group;
  props: CityBuildingProp[];
}

/**
 * Deterministic 3x3 chunk-streamed Endless Metropolis (36m x 36m city blocks).
 * Streams infinitely in every direction with zero boundary walls, remembering
 * shattered skyscrapers/pillars as the player roams.
 */
export class InfiniteCityscape {
  public readonly root = new THREE.Group();
  public currentSectorX = 0;
  public currentSectorZ = 0;

  private readonly chunks = new Map<string, CityChunk>();
  private readonly destroyedPropIds = new Set<string>();
  public readonly looseRubble: LooseRubbleChunk[] = [];
  private readonly looseRubbleGroup = new THREE.Group();
  private readonly looseRubbleGeo = new THREE.BoxGeometry(0.95, 0.72, 0.88);
  private readonly looseRubbleMat = new THREE.MeshStandardMaterial({
    color: 0x626878,
    roughness: 0.9,
    metalness: 0.1,
  });
  public onBuildingCrash?: (impactPos: THREE.Vector3, radius: number) => void;

  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly towerMat: THREE.MeshStandardMaterial;
  private readonly concreteMat: THREE.MeshStandardMaterial;
  private readonly neonMat: THREE.MeshBasicMaterial;
  private readonly poleMat: THREE.MeshStandardMaterial;
  private readonly lampMat: THREE.MeshBasicMaterial;

  constructor(private readonly headless = false) {
    this.roadMat = new THREE.MeshStandardMaterial({
      map: headless ? null : this.createRoadTexture(),
      color: headless ? 0x14161f : 0xffffff,
      roughness: 0.52,
      metalness: 0.2,
    });
    const towerTex = headless ? null : this.createTowerTexture();
    this.towerMat = new THREE.MeshStandardMaterial({
      map: towerTex,
      emissiveMap: towerTex,
      emissive: new THREE.Color(0xffe0b2),
      emissiveIntensity: 0.55,
      color: headless ? 0x262c3d : 0xffffff,
      roughness: 0.62,
      metalness: 0.28,
    });
    this.concreteMat = new THREE.MeshStandardMaterial({
      color: 0x525768,
      roughness: 0.85,
      metalness: 0.12,
    });
    this.neonMat = new THREE.MeshBasicMaterial({ color: 0xff2a4b });
    this.poleMat = new THREE.MeshStandardMaterial({ color: 0x222530, metalness: 0.6, roughness: 0.4 });
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xffdca8 });

    this.root.add(this.looseRubbleGroup);
    this.ensureChunksAround(0, 0);
  }

  public setWetRoad(wet: boolean): void {
    this.roadMat.roughness = wet ? 0.22 : 0.52;
    this.roadMat.metalness = wet ? 0.42 : 0.2;
  }

  private spawnLooseRubbleChunks(origin: THREE.Vector3, radius: number): void {
    const count = 5;
    for (let i = 0; i < count; i++) {
      if (this.looseRubble.length >= 32) {
        const oldest = this.looseRubble.shift();
        if (oldest) this.looseRubbleGroup.remove(oldest.mesh);
      }
      const mesh = new THREE.Mesh(this.looseRubbleGeo, this.looseRubbleMat);
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const r = Math.max(0.8, radius * 0.7) + Math.random() * 1.4;
      mesh.position.set(origin.x + Math.cos(a) * r, 0.42, origin.z + Math.sin(a) * r);
      mesh.rotation.set(Math.random() * 2, Math.random() * 2, Math.random() * 2);
      mesh.castShadow = true;
      this.looseRubbleGroup.add(mesh);
      this.looseRubble.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a) * 2.5, 2.2, Math.sin(a) * 2.5),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4),
        armed: false,
        life: 35,
      });
    }
  }

  /** Gojo Lapse Blue pulls loose concrete chunks into a swirling debris storm. */
  public applyRubblePull(center: THREE.Vector3, radius: number, strength: number, dt: number): void {
    for (const r of this.looseRubble) {
      const toCenter = center.clone().sub(r.mesh.position);
      const dist = toCenter.length();
      if (dist > radius || dist < 0.2) continue;
      toCenter.divideScalar(dist);
      // Swirling tangential + inward suction
      r.vel.x += (toCenter.x * strength - toCenter.z * strength * 0.55) * dt;
      r.vel.z += (toCenter.z * strength + toCenter.x * strength * 0.55) * dt;
      r.vel.y = Math.min(8, r.vel.y + 12 * dt);
      r.armed = true;
    }
  }

  /** Red / Fire Arrow / Max Elephant / Hollow Purple blasts loose rubble outward into enemies! */
  public applyRubbleBlast(center: THREE.Vector3, radius: number, force: number): number {
    let launched = 0;
    for (const r of this.looseRubble) {
      const away = r.mesh.position.clone().sub(center);
      const dist = away.length();
      if (dist > radius) continue;
      if (dist < 0.05) away.set(1, 0.3, 0);
      else away.normalize();
      const scale = 1 - Math.min(0.5, (dist / radius) * 0.5);
      r.vel.set(away.x * force * scale, 4.5 + Math.random() * 4.5, away.z * force * scale);
      r.rotVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      r.armed = true;
      launched++;
    }
    return launched;
  }

  public updateLooseRubble(
    dt: number,
    targets: CombatTarget[],
    onHitEnemy: (target: CombatTarget, hitPos: THREE.Vector3, dir: THREE.Vector3) => void,
  ): void {
    for (let i = this.looseRubble.length - 1; i >= 0; i--) {
      const r = this.looseRubble[i];
      r.life -= dt;
      r.vel.y -= 20 * dt;
      r.mesh.position.addScaledVector(r.vel, dt);
      r.mesh.rotation.x += r.rotVel.x * dt;
      r.mesh.rotation.y += r.rotVel.y * dt;
      r.mesh.rotation.z += r.rotVel.z * dt;

      if (r.mesh.position.y < 0.36) {
        r.mesh.position.y = 0.36;
        r.vel.y = Math.abs(r.vel.y) * 0.25;
        r.vel.x *= 0.78;
        r.vel.z *= 0.78;
        r.rotVel.multiplyScalar(0.75);
        if (Math.hypot(r.vel.x, r.vel.z) < 4) r.armed = false;
      }

      const speed = r.vel.length();
      if (r.armed && speed > 7.5) {
        for (const t of targets) {
          if (!t.isAlive || t.isPillar) continue;
          const dx = t.position.x - r.mesh.position.x;
          const dz = t.position.z - r.mesh.position.z;
          const hitR = t.radius + 0.85;
          if (dx * dx + dz * dz <= hitR * hitR && r.mesh.position.y <= t.height + 0.8) {
            const dir = r.vel.clone().setY(0).normalize();
            onHitEnemy(t, r.mesh.position.clone(), dir);
            r.armed = false;
            r.vel.multiplyScalar(-0.3);
            break;
          }
        }
      }

      if (r.life <= 0) {
        this.looseRubbleGroup.remove(r.mesh);
        this.looseRubble.splice(i, 1);
      }
    }
  }

  /** Smoothly adjusts tower window glow, streetlamps, and neon brightness for Day–Night solar cycle (nightFactor: 0 = noon, 1 = midnight). */
  public setDaylightFactor(nightFactor: number): void {
    const nf = Math.max(0, Math.min(1, nightFactor));
    this.towerMat.emissiveIntensity = 0.06 + nf * 0.78;
    const lampR = 0.55 + nf * 0.45;
    const lampG = 0.5 + nf * 0.36;
    const lampB = 0.45 + nf * 0.21;
    this.lampMat.color.setRGB(lampR, lampG, lampB);
    this.neonMat.color.setRGB(0.65 + nf * 0.35, 0.14 + nf * 0.04, 0.24 + nf * 0.06);
  }

  private createRoadTexture(): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#12141c';
      ctx.fillRect(0, 0, 512, 512);
      // Sidewalk borders around block edges
      ctx.fillStyle = '#1e212c';
      ctx.fillRect(0, 0, 512, 54);
      ctx.fillRect(0, 458, 512, 54);
      ctx.fillRect(0, 0, 54, 512);
      ctx.fillRect(458, 0, 54, 512);
      // Subtle road lane dashes
      ctx.fillStyle = 'rgba(235, 228, 212, 0.2)';
      for (let i = 70; i < 442; i += 44) {
        ctx.fillRect(253, i, 6, 22);
        ctx.fillRect(i, 253, 22, 6);
      }
      // Wet asphalt grain
      for (let i = 0; i < 4000; i++) {
        const v = 14 + Math.floor(Math.random() * 24);
        ctx.fillStyle = `rgb(${v},${v + 1},${v + 6})`;
        ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createTowerTexture(): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#151824';
      ctx.fillRect(0, 0, 128, 256);
      for (let y = 12; y < 244; y += 16) {
        for (let x = 10; x < 118; x += 14) {
          const r = Math.random();
          if (r > 0.55) {
            ctx.fillStyle =
              r > 0.9
                ? 'rgba(255, 42, 75, 0.58)'
                : r > 0.78
                  ? 'rgba(110, 200, 255, 0.36)'
                  : 'rgba(245, 218, 168, 0.32)';
            ctx.fillRect(x, y, 8, 9);
          }
        }
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public getLoadedChunkCount(): number {
    return this.chunks.size;
  }

  public getDestroyedCount(): number {
    return this.destroyedPropIds.size;
  }

  public getActiveProps(): CombatTarget[] {
    const out: CombatTarget[] = [];
    for (const c of this.chunks.values()) {
      for (const p of c.props) out.push(p);
    }
    return out;
  }

  public resetDestroyed(): void {
    this.destroyedPropIds.clear();
    const cx = this.currentSectorX;
    const cz = this.currentSectorZ;
    for (const c of this.chunks.values()) this.disposeChunk(c);
    this.chunks.clear();
    this.ensureChunksAround(cx, cz);
  }

  public update(dt: number, playerPos: THREE.Vector3): void {
    const cx = Math.round(playerPos.x / CITY_CHUNK_SIZE);
    const cz = Math.round(playerPos.z / CITY_CHUNK_SIZE);
    if (cx !== this.currentSectorX || cz !== this.currentSectorZ) {
      this.currentSectorX = cx;
      this.currentSectorZ = cz;
      this.ensureChunksAround(cx, cz);
    }
    for (const c of this.chunks.values()) {
      for (const p of c.props) p.update(dt);
    }
  }

  private ensureChunksAround(centerX: number, centerZ: number): void {
    const needed = new Set<string>();
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const cx = centerX + dx;
        const cz = centerZ + dz;
        const key = `${cx},${cz}`;
        needed.add(key);
        if (!this.chunks.has(key)) {
          const chunk = this.buildChunk(cx, cz, key);
          this.chunks.set(key, chunk);
          this.root.add(chunk.group);
        }
      }
    }

    for (const [key, chunk] of this.chunks.entries()) {
      if (!needed.has(key)) {
        this.root.remove(chunk.group);
        this.disposeChunk(chunk);
        this.chunks.delete(key);
      }
    }
  }

  private buildChunk(cx: number, cz: number, key: string): CityChunk {
    const district = getDistrictForChunk(cx, cz);
    const group = new THREE.Group();
    const ox = cx * CITY_CHUNK_SIZE;
    const oz = cz * CITY_CHUNK_SIZE;
    const props: CityBuildingProp[] = [];

    // Ground slab for this city block
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(CITY_CHUNK_SIZE, CITY_CHUNK_SIZE), this.roadMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(ox, 0, oz);
    floor.receiveShadow = true;
    group.add(floor);

    const addProp = (
      localIdx: number,
      name: string,
      lx: number,
      lz: number,
      w: number,
      h: number,
      d: number,
      hp: number,
      armor: number,
      useTowerMat: boolean,
    ) => {
      const id = `city_${cx}_${cz}_${localIdx}`;
      const prop = new CityBuildingProp(
        id,
        name,
        ox + lx,
        oz + lz,
        w,
        h,
        d,
        hp,
        armor,
        this.destroyedPropIds.has(id),
        useTowerMat ? this.towerMat : this.concreteMat,
        (destroyedId, pos, radius) => {
          this.destroyedPropIds.add(destroyedId);
          this.spawnLooseRubbleChunks(pos, radius);
        },
        (crashPos, radius) => this.onBuildingCrash?.(crashPos, radius),
      );
      props.push(prop);
      group.add(prop.group);
    };

    if (district === 'plaza') {
      // Grand spacious combat plaza with wide sightlines & 4 perimeter monoliths
      const offsets = [
        [-17.5, -17.5],
        [17.5, -17.5],
        [-17.5, 17.5],
        [17.5, 17.5],
      ];
      offsets.forEach(([lx, lz], i) => {
        addProp(i, 'Concrete Pillar', lx, lz, 2.4, 8.0, 2.4, 120, 0.15, false);
      });
    } else if (district === 'downtown') {
      // 4 sliceable skyscrapers framing a wide 24m grand boulevard intersection
      const corners = [
        [-17.8, -17.8],
        [17.8, -17.8],
        [-17.8, 17.8],
        [17.8, 17.8],
      ];
      corners.forEach(([lx, lz], i) => {
        const h = 14 + Math.floor(chunkHash(cx, cz, 20 + i) * 20);
        const w = 6.8 + chunkHash(cx, cz, 30 + i) * 2.4;
        addProp(i, 'City Tower', lx, lz, w, h, w, 190, 0.2, true);
      });
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.6, 1.6), this.neonMat);
      sign.position.set(ox - 13.4, 6.2, oz - 17.8);
      group.add(sign);
    } else if (district === 'overpass') {
      // Spacious elevated highway viaduct + destructible piers
      const deck = new THREE.Mesh(new THREE.BoxGeometry(CITY_CHUNK_SIZE, 1.3, 8.2), this.concreteMat);
      deck.position.set(ox, 10.2, oz);
      group.add(deck);
      addProp(0, 'Overpass Pier', -15, -3.0, 2.5, 9.6, 2.5, 155, 0.2, false);
      addProp(1, 'Overpass Pier', 15, -3.0, 2.5, 9.6, 2.5, 155, 0.2, false);
      addProp(2, 'Overpass Pier', -16, 17.5, 6.0, 14, 6.0, 185, 0.2, true);
      addProp(3, 'Overpass Pier', 16, -17.5, 6.0, 16, 6.0, 185, 0.2, true);
    } else {
      // Wide Shibuya Grand Avenue: flanking mid-rise office blocks + open center
      addProp(0, 'Office Block', -18.5, 0, 7.2, 16, 16, 190, 0.2, true);
      addProp(1, 'Office Block', 18.5, 0, 7.2, 18, 16, 190, 0.2, true);
      addProp(2, 'Street Kiosk', 0, -18, 3.4, 4.4, 3.4, 110, 0.1, false);
    }

    // Two streetlamps per chunk along the wide sidewalk
    if (!this.headless) {
      for (const sx of [-10.5, 10.5]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 7.2, 6), this.poleMat);
        pole.position.set(ox + sx, 3.6, oz + sx);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.32), this.lampMat);
        lamp.position.set(ox + sx, 7.2, oz + sx);
        group.add(pole, lamp);
      }
    }

    return { key, cx, cz, district, group, props };
  }

  private disposeChunk(chunk: CityChunk): void {
    for (const p of chunk.props) p.dispose();
  }

  public dispose(): void {
    for (const c of this.chunks.values()) this.disposeChunk(c);
    this.chunks.clear();
    for (const r of this.looseRubble) this.looseRubbleGroup.remove(r.mesh);
    this.looseRubble.length = 0;
    this.looseRubbleGeo.dispose();
    this.looseRubbleMat.dispose();
    this.roadMat.dispose();
    this.towerMat.dispose();
    this.concreteMat.dispose();
    this.neonMat.dispose();
    this.poleMat.dispose();
    this.lampMat.dispose();
  }
}
