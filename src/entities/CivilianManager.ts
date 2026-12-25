import * as THREE from 'three';
import { buildAnatomicalHumanoid, type ArticulatedHumanoid } from '../rendering/HumanoidRigBuilder';

interface Civilian {
  id: number;
  group: THREE.Group;
  rig: ArticulatedHumanoid;
  position: THREE.Vector3;
  wanderDir: THREE.Vector3;
  wanderTimer: number;
  walkPhase: number;
  panicking: boolean;
  panicTimer: number;
  alive: boolean;
  respawnTimer: number;
}

const JACKET_COLORS = [0x2a3548, 0x5c2c38, 0x2d4438, 0x4f4438, 0x353249, 0x61594e, 0xa8a49c];

/**
 * Populates the Endless City with sculpted anatomical Tokyo pedestrians who stroll along
 * the wide 52m avenues and visibly panic & sprint away from curses, collapses, and Domains.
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
    const jacketColor = JACKET_COLORS[this.nextId % JACKET_COLORS.length];
    const rig = buildAnatomicalHumanoid({
      skinColor: 0xe2c1ab,
      coatColor: jacketColor,
      pantsColor: 0x1b1d26,
      bootColor: 0x121318,
      sashColor: jacketColor,
      hairColor: 0x17151a,
      scale: 0.94,
      headless: this.headless,
    });
    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.145, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6),
      rig.materials.hair,
    );
    hairCap.position.set(0, 0.21, 0.005);
    rig.headGroup.add(hairCap);

    const group = rig.root;
    group.position.copy(pos);
    this.root.add(group);

    const angle = Math.random() * Math.PI * 2;
    return {
      id: this.nextId++,
      group,
      rig,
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
      c.rig.leftHip.rotation.x = legSwing;
      c.rig.rightHip.rotation.x = -legSwing;
      c.rig.leftKnee.rotation.x = Math.max(0, -legSwing) * 0.75;
      c.rig.rightKnee.rotation.x = Math.max(0, legSwing) * 0.75;

      if (c.panicking) {
        // Raised arms in panic while sprinting!
        c.rig.leftShoulder.rotation.x = -2.4 + Math.sin(c.walkPhase * 1.3) * 0.28;
        c.rig.rightShoulder.rotation.x = -2.4 - Math.sin(c.walkPhase * 1.3) * 0.28;
        c.rig.leftElbow.rotation.x = -0.65;
        c.rig.rightElbow.rotation.x = -0.65;
      } else {
        c.rig.leftShoulder.rotation.x = -legSwing * 0.55;
        c.rig.rightShoulder.rotation.x = legSwing * 0.55;
        c.rig.leftElbow.rotation.x = -0.25;
        c.rig.rightElbow.rotation.x = -0.25;
      }
    }
  }
}
