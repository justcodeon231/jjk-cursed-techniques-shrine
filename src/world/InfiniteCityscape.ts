import * as THREE from 'three';
import type { CombatTarget, DamageResult, DamageSource } from '../techniques/CursedTechnique';

export const CITY_CHUNK_SIZE = 36;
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

  public readonly group = new THREE.Group();
  private readonly intactMesh: THREE.Mesh;
  private readonly rubbleMesh: THREE.Mesh;
  private readonly mat: THREE.MeshStandardMaterial;
  private flashTimer = 0;
  private shakeTimer = 0;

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
    private readonly onDestroyed: (id: string) => void,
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

    this.rubbleMesh = new THREE.Mesh(
      new THREE.BoxGeometry(width * 1.04, 0.85, depth * 1.04),
      new THREE.MeshStandardMaterial({ color: 0x262832, roughness: 0.94 }),
    );
    this.rubbleMesh.position.y = 0.42;
    this.rubbleMesh.visible = destroyedAlready;

    this.group.add(this.intactMesh, this.rubbleMesh);
  }

  public takeDamage(rawAmount: number, source: DamageSource): DamageResult {
    if (!this.isAlive) return { dealt: 0, killed: false, resisted: false };
    const mitigated =
      source === 'dismantle' ? Math.max(1, Math.round(rawAmount * (1 - this.armor))) : rawAmount;
    const resisted = source === 'dismantle' && this.armor >= 0.35;

    this.hp = Math.max(0, this.hp - mitigated);
    this.flashTimer = 0.14;
    this.shakeTimer = 0.16;

    if (this.hp <= 0) {
      this.isAlive = false;
      this.intactMesh.visible = false;
      this.rubbleMesh.visible = true;
      this.onDestroyed(this.id);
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
      this.mat.emissive.setHex(this.flashTimer > 0 ? 0x771422 : 0x000000);
    }
    if (this.shakeTimer > 0) {
      this.shakeTimer -= dt;
      this.group.position.x = this.position.x + (Math.random() - 0.5) * 0.14;
      this.group.position.z = this.position.z + (Math.random() - 0.5) * 0.14;
    } else {
      this.group.position.x = this.position.x;
      this.group.position.z = this.position.z;
    }
  }

  public dispose(): void {
    this.intactMesh.geometry.dispose();
    this.rubbleMesh.geometry.dispose();
    this.mat.dispose();
    (this.rubbleMesh.material as THREE.Material).dispose();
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
    this.towerMat = new THREE.MeshStandardMaterial({
      map: headless ? null : this.createTowerTexture(),
      color: headless ? 0x1c202c : 0xffffff,
      roughness: 0.62,
      metalness: 0.3,
    });
    this.concreteMat = new THREE.MeshStandardMaterial({
      color: 0x454957,
      roughness: 0.85,
      metalness: 0.12,
    });
    this.neonMat = new THREE.MeshBasicMaterial({ color: 0xff2a4b });
    this.poleMat = new THREE.MeshStandardMaterial({ color: 0x222530, metalness: 0.6, roughness: 0.4 });
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xffdca8 });

    this.ensureChunksAround(0, 0);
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
        (destroyedId) => this.destroyedPropIds.add(destroyedId),
      );
      props.push(prop);
      group.add(prop.group);
    };

    if (district === 'plaza') {
      // Open combat square with 4 corner concrete monoliths & neon sign
      const offsets = [
        [-12, -12],
        [12, -12],
        [-12, 12],
        [12, 12],
      ];
      offsets.forEach(([lx, lz], i) => {
        addProp(i, 'Concrete Pillar', lx, lz, 2.2, 7.5, 2.2, 260, 0.35, false);
      });
    } else if (district === 'downtown') {
      // 4 sliceable urban towers around a central avenue crossroad
      const corners = [
        [-11.5, -11.5],
        [11.5, -11.5],
        [-11.5, 11.5],
        [11.5, 11.5],
      ];
      corners.forEach(([lx, lz], i) => {
        const h = 11 + Math.floor(chunkHash(cx, cz, 20 + i) * 18);
        const w = 6.2 + chunkHash(cx, cz, 30 + i) * 2.2;
        addProp(i, 'City Tower', lx, lz, w, h, w, 340, 0.4, true);
      });
      // Crimson neon billboard strip on first tower corner
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.25, 3.2, 1.4), this.neonMat);
      sign.position.set(ox - 7.8, 5.2, oz - 11.5);
      group.add(sign);
    } else if (district === 'overpass') {
      // Elevated highway viaduct running through the block + destructible piers
      const deck = new THREE.Mesh(new THREE.BoxGeometry(CITY_CHUNK_SIZE, 1.2, 7.5), this.concreteMat);
      deck.position.set(ox, 8.8, oz);
      group.add(deck);
      addProp(0, 'Overpass Pier', -10, -2.5, 2.4, 8.2, 2.4, 290, 0.4, false);
      addProp(1, 'Overpass Pier', 10, -2.5, 2.4, 8.2, 2.4, 290, 0.4, false);
      addProp(2, 'Overpass Pier', -10, 12, 5.5, 12, 5.5, 320, 0.35, true);
      addProp(3, 'Overpass Pier', 10, -12, 5.5, 14, 5.5, 320, 0.35, true);
    } else {
      // Shibuya Avenue: mid-rise buildings + streetlights
      addProp(0, 'Office Block', -12.5, 0, 6.4, 14, 14, 340, 0.4, true);
      addProp(1, 'Office Block', 12.5, 0, 6.4, 16, 14, 340, 0.4, true);
      addProp(2, 'Street Kiosk', 0, -12, 3.2, 4.2, 3.2, 180, 0.2, false);
    }

    // Two streetlamps per chunk (no point lights per chunk to keep 60fps on mobile!)
    if (!this.headless) {
      for (const sx of [-6.5, 6.5]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 6.5, 6), this.poleMat);
        pole.position.set(ox + sx, 3.25, oz + sx);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 0.3), this.lampMat);
        lamp.position.set(ox + sx, 6.5, oz + sx);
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
    this.roadMat.dispose();
    this.towerMat.dispose();
    this.concreteMat.dispose();
    this.neonMat.dispose();
    this.poleMat.dispose();
    this.lampMat.dispose();
  }
}
