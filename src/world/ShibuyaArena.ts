import * as THREE from 'three';
import type { CombatTarget, DamageResult, DamageSource } from '../techniques/CursedTechnique';

class DestructiblePillar implements CombatTarget {
  public readonly id: string;
  public readonly name = 'Concrete Pillar';
  public readonly position: THREE.Vector3;
  public readonly radius = 0.92;
  public readonly height = 6.2;
  public readonly maxHp = 260;
  public hp = 260;
  public readonly armor = 0.35;
  public isAlive = true;
  public readonly isPillar = true;

  public readonly group = new THREE.Group();
  private readonly intactMesh: THREE.Mesh;
  private readonly stumpMesh: THREE.Mesh;
  private readonly capMesh: THREE.Mesh;
  private flashTimer = 0;
  private shakeTimer = 0;
  private readonly baseMat: THREE.MeshStandardMaterial;

  constructor(index: number, x: number, z: number, matTemplate: THREE.MeshStandardMaterial) {
    this.id = `pillar_${index}`;
    this.position = new THREE.Vector3(x, 0, z);
    this.group.position.set(x, 0, z);

    this.baseMat = matTemplate.clone();
    this.intactMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.84, 0.92, 6.2, 10),
      this.baseMat,
    );
    this.intactMesh.position.y = 3.1;
    this.intactMesh.castShadow = true;
    this.intactMesh.receiveShadow = true;

    this.capMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.48, 2.1),
      new THREE.MeshStandardMaterial({ color: 0x383c48, roughness: 0.78 }),
    );
    this.capMesh.position.y = 6.2;

    this.stumpMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.98, 0.72, 9),
      new THREE.MeshStandardMaterial({ color: 0x2c2f38, roughness: 0.9 }),
    );
    this.stumpMesh.position.y = 0.36;
    this.stumpMesh.visible = false;

    // Subtle crimson base collar so players notice destructible pillars immediately
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.94, 0.04, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0x8f152a, transparent: true, opacity: 0.55 }),
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.08;

    this.group.add(this.intactMesh, this.capMesh, this.stumpMesh, collar);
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
      this.intactMesh.visible = false;
      this.capMesh.visible = false;
      this.stumpMesh.visible = true;
      return { dealt: mitigated, killed: true, resisted };
    }
    return { dealt: mitigated, killed: false, resisted };
  }

  public setPinned(pinned: boolean): void {
    this.baseMat.emissive.setHex(pinned ? 0x550814 : 0x000000);
  }

  public update(dt: number): void {
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.baseMat.emissive.setHex(this.flashTimer > 0 ? 0x771422 : 0x000000);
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
    this.intactMesh.visible = true;
    this.capMesh.visible = true;
    this.stumpMesh.visible = false;
    this.flashTimer = 0;
    this.shakeTimer = 0;
    this.baseMat.emissive.setHex(0x000000);
  }
}

/**
 * Nocturnal Shibuya scramble plaza with wet procedural asphalt textures,
 * streetlights, distant tower silhouettes, perimeter veil, and 8 destructible concrete pillars.
 */
export class ShibuyaArena {
  public readonly halfSize = 34;
  public readonly pillars: DestructiblePillar[] = [];

  constructor(private readonly scene: THREE.Scene) {
    this.buildLighting();
    this.buildFloor();
    this.buildSkylineAndVeil();
    this.buildStreetlights();
    this.buildPillars();
  }

  private buildLighting(): void {
    this.scene.background = new THREE.Color(0x08070d);
    this.scene.fog = new THREE.FogExp2(0x0b0a12, 0.0145);

    const hemi = new THREE.HemisphereLight(0x3a4259, 0x160b0f, 0.72);
    this.scene.add(hemi);

    const moon = new THREE.DirectionalLight(0xcdd8f5, 0.95);
    moon.position.set(22, 38, 18);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1024, 1024);
    moon.shadow.camera.near = 5;
    moon.shadow.camera.far = 95;
    const d = 32;
    moon.shadow.camera.left = -d;
    moon.shadow.camera.right = d;
    moon.shadow.camera.top = d;
    moon.shadow.camera.bottom = -d;
    moon.shadow.bias = -0.0005;
    this.scene.add(moon);

    // Warm crimson Shibuya back-rim light
    const rim = new THREE.DirectionalLight(0xdc143c, 0.52);
    rim.position.set(-20, 12, -26);
    this.scene.add(rim);
  }

  private createAsphaltTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#12131a';
      ctx.fillRect(0, 0, 512, 512);

      // Grainy wet pavement speckles
      for (let i = 0; i < 6500; i++) {
        const x = Math.random() * 512;
        const y = Math.random() * 512;
        const v = 14 + Math.floor(Math.random() * 24);
        ctx.fillStyle = `rgb(${v}, ${v + 1}, ${v + 6})`;
        ctx.fillRect(x, y, 2, 2);
      }

      // Faint Shibuya crossing stripes
      ctx.fillStyle = 'rgba(218, 214, 206, 0.14)';
      for (let x = 28; x < 484; x += 64) {
        ctx.fillRect(x, 224, 34, 64);
      }
      for (let y = 28; y < 484; y += 64) {
        ctx.fillRect(224, y, 64, 34);
      }

      // Subtle pavement cracks
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 16; i++) {
        ctx.beginPath();
        let cx = Math.random() * 512;
        let cy = Math.random() * 512;
        ctx.moveTo(cx, cy);
        for (let s = 0; s < 5; s++) {
          cx += (Math.random() - 0.5) * 44;
          cy += (Math.random() - 0.5) * 44;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildFloor(): void {
    const tex = this.createAsphaltTexture();
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(this.halfSize * 2.2, this.halfSize * 2.2),
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.48,
        metalness: 0.22,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Subtle central arena boundary ring & cursed seal markings
    const centerRing = new THREE.Mesh(
      new THREE.RingGeometry(4.55, 4.7, 64),
      new THREE.MeshBasicMaterial({
        color: 0xdc143c,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
      }),
    );
    centerRing.rotation.x = -Math.PI / 2;
    centerRing.position.y = 0.02;
    this.scene.add(centerRing);
  }

  private createBuildingTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#090a10';
      ctx.fillRect(0, 0, 128, 256);
      for (let y = 14; y < 248; y += 16) {
        for (let x = 10; x < 118; x += 14) {
          if (Math.random() > 0.62) {
            ctx.fillStyle =
              Math.random() > 0.85 ? 'rgba(220, 42, 68, 0.42)' : 'rgba(225, 198, 148, 0.25)';
            ctx.fillRect(x, y, 7, 9);
          }
        }
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildSkylineAndVeil(): void {
    const bTex = this.createBuildingTexture();
    const bMat = new THREE.MeshStandardMaterial({
      map: bTex,
      roughness: 0.8,
      metalness: 0.15,
    });

    // Distant dark Shibuya skyline silhouette ring
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      const dist = 46 + (i % 3) * 8;
      const w = 10 + (i % 4) * 3.5;
      const h = 22 + ((i * 7) % 34);
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 10), bMat);
      b.position.set(Math.cos(angle) * dist, h / 2 - 0.5, Math.sin(angle) * dist);
      b.lookAt(0, h / 2 - 0.5, 0);
      this.scene.add(b);
    }

    // Perimeter dark concrete barriers + crimson veil curtain
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x161822, roughness: 0.85 });
    const veilMat = new THREE.MeshBasicMaterial({
      color: 0xb8102d,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const s = this.halfSize;
    const sides = [
      { x: 0, z: -s, ry: 0 },
      { x: 0, z: s, ry: Math.PI },
      { x: -s, z: 0, ry: Math.PI / 2 },
      { x: s, z: 0, ry: -Math.PI / 2 },
    ];
    for (const side of sides) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(s * 2, 1.0, 0.8), wallMat);
      curb.position.set(side.x, 0.5, side.z);
      curb.rotation.y = side.ry;
      this.scene.add(curb);

      const veil = new THREE.Mesh(new THREE.PlaneGeometry(s * 2, 9), veilMat);
      veil.position.set(side.x, 4.8, side.z);
      veil.rotation.y = side.ry;
      this.scene.add(veil);
    }
  }

  private buildStreetlights(): void {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x20232d, metalness: 0.6, roughness: 0.4 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd7a3 });
    const spots = [
      [-18, -18],
      [18, -18],
      [-18, 18],
      [18, 18],
    ];
    for (const [x, z] of spots) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 7.6, 8), poleMat);
      pole.position.set(x, 3.8, z);
      this.scene.add(pole);

      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.18, 0.35), bulbMat);
      lamp.position.set(x, 7.55, z);
      this.scene.add(lamp);

      const light = new THREE.PointLight(0xffb878, 16, 22, 1.8);
      light.position.set(x, 7.2, z);
      this.scene.add(light);
    }
  }

  private buildPillars(): void {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#474b57';
      ctx.fillRect(0, 0, 128, 256);
      for (let i = 0; i < 1200; i++) {
        const v = 55 + Math.floor(Math.random() * 32);
        ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 7})`;
        ctx.fillRect(Math.random() * 128, Math.random() * 256, 2, 2);
      }
      ctx.fillStyle = 'rgba(20, 22, 28, 0.45)';
      ctx.fillRect(0, 120, 128, 4);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const template = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.85,
      metalness: 0.1,
    });

    const ringDist = 13.5;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const p = new DestructiblePillar(i, Math.cos(a) * ringDist, Math.sin(a) * ringDist, template);
      this.pillars.push(p);
      this.scene.add(p.group);
    }
  }

  public resetPillars(): void {
    for (const p of this.pillars) {
      p.reset();
    }
  }

  public update(dt: number): void {
    for (const p of this.pillars) {
      p.update(dt);
    }
  }
}
