import * as THREE from 'three';

interface Civilian {
  id: number;
  group: THREE.Group;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  position: THREE.Vector3;
  wanderDir: THREE.Vector3;
  wanderTimer: number;
  walkPhase: number;
  panicking: boolean;
  panicTimer: number;
  alive: boolean;
  respawnTimer: number;
}

const JACKET_COLORS = [0x3b4d6b, 0x7c3f4c, 0x3f5e4d, 0x6b5b47, 0x4b4866, 0x8a7d6d, 0xc9c6be];

/**
 * Populates the Endless City with stylized pedestrians who stroll along the wide
 * 52m avenues and visibly panic & sprint away from curses, collapsing towers, and Domains.
 */
export class CivilianManager {
  public readonly root = new THREE.Group();
  public readonly civilians: Civilian[] = [];
  public collateralCount = 0;
  public rescueCount = 0;

  private nextId = 1;
  private enabled = false;

  constructor(private readonly scene: THREE.Scene, private readonly headless = false) {
    this.scene.add(this.root);
  }

  public setEnabled(enabled: boolean, playerPos: THREE.Vector3): void {
    this.enabled = enabled;
    this.root.visible = enabled;
    if (enabled && this.civilians.length === 0) {
      this.spawnInitial(playerPos, 10);
    }
  }

  public reset(playerPos: THREE.Vector3, enabled: boolean): void {
    this.collateralCount = 0;
    this.rescueCount = 0;
    for (const c of this.civilians) this.root.remove(c.group);
    this.civilians.length = 0;
    this.enabled = enabled;
    this.root.visible = enabled;
    if (enabled) {
      this.spawnInitial(playerPos, 10);
    }
  }

  private spawnInitial(center: THREE.Vector3, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 12 + Math.random() * 24;
      const pos = new THREE.Vector3(center.x + Math.cos(a) * dist, 0, center.z + Math.sin(a) * dist);
      this.civilians.push(this.createCivilian(pos));
    }
  }

  private createCivilian(pos: THREE.Vector3): Civilian {
    const group = new THREE.Group();
    const jacketColor = JACKET_COLORS[this.nextId % JACKET_COLORS.length];
    const jacketMat = new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.78 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e202b, roughness: 0.85 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xe2c1ab, roughness: 0.7 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x1a181c, roughness: 0.8 });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), jacketMat);
    torso.position.y = 1.02;
    torso.castShadow = !this.headless;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), skinMat);
    head.position.y = 1.48;
    const hair = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.3), hairMat);
    hair.position.y = 1.63;

    const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.46, 0.13), jacketMat);
    leftArm.position.set(-0.29, 0.98, 0);
    const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.46, 0.13), jacketMat);
    rightArm.position.set(0.29, 0.98, 0);

    const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.62, 0.16), pantsMat);
    leftLeg.position.set(-0.11, 0.36, 0);
    const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.62, 0.16), pantsMat);
    rightLeg.position.set(0.11, 0.36, 0);

    group.add(torso, head, hair, leftArm, rightArm, leftLeg, rightLeg);
    group.position.copy(pos);
    this.root.add(group);

    const angle = Math.random() * Math.PI * 2;
    return {
      id: this.nextId++,
      group,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      position: pos.clone(),
      wanderDir: new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)),
      wanderTimer: 2 + Math.random() * 4,
      walkPhase: Math.random() * Math.PI * 2,
      panicking: false,
      panicTimer: 0,
      alive: true,
      respawnTimer: 0,
    };
  }

  /** Trigger panic near a combat event (Domain Expansion, building crash, explosion). */
  public triggerPanicNear(origin: THREE.Vector3, radius: number): void {
    if (!this.enabled) return;
    for (const c of this.civilians) {
      if (!c.alive) continue;
      if (c.position.distanceTo(origin) <= radius) {
        c.panicking = true;
        c.panicTimer = Math.max(c.panicTimer, 4.5);
        const away = c.position.clone().sub(origin).setY(0);
        if (away.lengthSq() > 0.01) c.wanderDir.copy(away.normalize());
      }
    }
  }

  /** Returns number of civilians caught in a massive blast radius (playful Shibuya collateral). */
  public checkBlastCasualties(center: THREE.Vector3, radius: number): number {
    if (!this.enabled) return 0;
    let caught = 0;
    for (const c of this.civilians) {
      if (!c.alive) continue;
      if (c.position.distanceTo(center) <= radius) {
        c.alive = false;
        c.group.visible = false;
        c.respawnTimer = 8.0;
        caught++;
        this.collateralCount++;
      }
    }
    return caught;
  }

  /** Returns true if a panicking civilian was within 10m of a freshly exorcised curse! */
  public checkHeroicRescue(exorcisedPos: THREE.Vector3): boolean {
    if (!this.enabled) return false;
    for (const c of this.civilians) {
      if (!c.alive || !c.panicking) continue;
      if (c.position.distanceTo(exorcisedPos) <= 10.5) {
        this.rescueCount++;
        c.panicTimer = 1.0;
        return true;
      }
    }
    return false;
  }

  public update(dt: number, playerPos: THREE.Vector3, threatPositions: THREE.Vector3[]): void {
    if (!this.enabled) return;

    for (const c of this.civilians) {
      if (!c.alive) {
        c.respawnTimer -= dt;
        if (c.respawnTimer <= 0) {
          const a = Math.random() * Math.PI * 2;
          c.position.set(playerPos.x + Math.cos(a) * 28, 0, playerPos.z + Math.sin(a) * 28);
          c.alive = true;
          c.panicking = false;
          c.panicTimer = 0;
          c.group.visible = true;
        }
        continue;
      }

      // Recycle civilians who fall >52m behind the roaming player
      const distPlayer = c.position.distanceTo(playerPos);
      if (distPlayer > 52) {
        const a = Math.random() * Math.PI * 2;
        c.position.set(playerPos.x + Math.cos(a) * 32, 0, playerPos.z + Math.sin(a) * 32);
      }

      // Check nearby curses -> panic & sprint away
      let nearestThreat: THREE.Vector3 | null = null;
      let nearestDist = 11.5;
      for (const tp of threatPositions) {
        const d = c.position.distanceTo(tp);
        if (d < nearestDist) {
          nearestDist = d;
          nearestThreat = tp;
        }
      }

      if (nearestThreat) {
        c.panicking = true;
        c.panicTimer = 3.2;
        const away = c.position.clone().sub(nearestThreat).setY(0);
        if (away.lengthSq() > 0.01) c.wanderDir.copy(away.normalize());
      } else if (c.panicTimer > 0) {
        c.panicTimer -= dt;
        if (c.panicTimer <= 0) c.panicking = false;
      } else {
        c.wanderTimer -= dt;
        if (c.wanderTimer <= 0) {
          c.wanderTimer = 3 + Math.random() * 4;
          const a = Math.random() * Math.PI * 2;
          c.wanderDir.set(Math.cos(a), 0, Math.sin(a));
        }
      }

      const speed = c.panicking ? 5.6 : 1.7;
      c.position.addScaledVector(c.wanderDir, speed * dt);
      c.walkPhase += dt * (c.panicking ? 15 : 6);

      c.group.position.set(c.position.x, Math.abs(Math.sin(c.walkPhase)) * (c.panicking ? 0.1 : 0.04), c.position.z);
      c.group.rotation.y = Math.atan2(c.wanderDir.x, c.wanderDir.z);

      const legSwing = Math.sin(c.walkPhase) * (c.panicking ? 0.72 : 0.35);
      c.leftLeg.rotation.x = legSwing;
      c.rightLeg.rotation.x = -legSwing;

      if (c.panicking) {
        // Raised arms in panic while sprinting!
        c.leftArm.rotation.x = -2.4 + Math.sin(c.walkPhase * 1.3) * 0.28;
        c.rightArm.rotation.x = -2.4 - Math.sin(c.walkPhase * 1.3) * 0.28;
      } else {
        c.leftArm.rotation.x = -legSwing * 0.6;
        c.rightArm.rotation.x = legSwing * 0.6;
      }
    }
  }
}
