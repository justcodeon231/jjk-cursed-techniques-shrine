import * as THREE from 'three';
import type { CombatTarget } from '../techniques/CursedTechnique';

export interface AimData {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  point: THREE.Vector3;
}

/**
 * Over-the-shoulder third-person spring camera with:
 * - Dynamic FOV boost during Cursed Step dash
 * - Tension zoom-in during Cleave touch-and-hold
 * - Trauma-based screen shake
 * - Gentle soft target aim-assist on touch devices
 */
export class CameraController {
  public yaw = 0; // 0 looks along -Z
  public pitch = 0.14;

  private readonly currentPos = new THREE.Vector3(0, 3.2, 6.2);
  private readonly currentLook = new THREE.Vector3(0, 1.5, -2);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly aimDir = new THREE.Vector3();
  private readonly aimPoint = new THREE.Vector3();
  private readonly tempVec = new THREE.Vector3();

  private trauma = 0;
  private fov = 58;
  private readonly baseFov = 58;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  public reset(initialYaw = 0, playerPos?: THREE.Vector3): void {
    this.yaw = initialYaw;
    this.pitch = 0.14;
    this.trauma = 0;
    this.fov = this.baseFov;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    if (playerPos) {
      this.currentPos.set(playerPos.x + 0.65, playerPos.y + 3.2, playerPos.z + 6.0);
      this.currentLook.set(playerPos.x, playerPos.y + 1.55, playerPos.z - 4.0);
    }
  }

  public addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  public applyLookDelta(dx: number, dy: number, sensitivity = 0.0038): void {
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-0.36, Math.min(0.68, this.pitch + dy * sensitivity));
  }

  public getHorizontalForward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
  }

  public getHorizontalRight(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();
  }

  public getCameraForward(out = new THREE.Vector3()): THREE.Vector3 {
    this.camera.getWorldDirection(out);
    return out.normalize();
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    isDashing: boolean,
    cleaveProgress: number,
    isCleaveHolding: boolean,
  ): void {
    const cosP = Math.cos(this.pitch);
    this.forwardVec.set(-Math.sin(this.yaw) * cosP, -Math.sin(this.pitch), -Math.cos(this.yaw) * cosP);
    this.getHorizontalRight(this.rightVec);

    const holdZoom = isCleaveHolding ? 1.45 * (0.4 + 0.6 * cleaveProgress) : 0;
    const distance = 5.65 - holdZoom;
    const shoulder = isCleaveHolding ? 0.85 : 0.72;
    const pivotHeight = 1.62;

    this.desiredPos
      .copy(playerPos)
      .addScaledVector(this.rightVec, shoulder)
      .add(this.tempVec.set(0, pivotHeight, 0))
      .addScaledVector(this.forwardVec, -distance);

    if (this.desiredPos.y < 0.65) {
      this.desiredPos.y = 0.65;
    }

    this.desiredLook
      .copy(playerPos)
      .addScaledVector(this.rightVec, shoulder * 0.45)
      .add(this.tempVec.set(0, 1.5, 0))
      .addScaledVector(this.forwardVec, 12);

    const posLerp = 1 - Math.exp(-12 * dt);
    const lookLerp = 1 - Math.exp(-18 * dt);
    this.currentPos.lerp(this.desiredPos, posLerp);
    this.currentLook.lerp(this.desiredLook, lookLerp);

    // Trauma decay & screen shake
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const shake = this.trauma * this.trauma;
    const sx = (Math.random() * 2 - 1) * 0.38 * shake;
    const sy = (Math.random() * 2 - 1) * 0.34 * shake;

    this.camera.position.set(this.currentPos.x + sx, this.currentPos.y + sy, this.currentPos.z);
    this.camera.lookAt(this.currentLook);

    const targetFov = isDashing ? 66 : isCleaveHolding ? 53 - cleaveProgress * 4 : this.baseFov;
    const nextFov = THREE.MathUtils.lerp(this.fov, targetFov, 1 - Math.exp(-10 * dt));
    if (Math.abs(nextFov - this.fov) > 0.02) {
      this.fov = nextFov;
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Computes camera aim ray & convergence point. When softAssist is true (mobile Touch UI),
   * nudges the ray up to ~7 degrees toward the closest living enemy near center screen.
   */
  public getAimData(targets: CombatTarget[], softAssist: boolean): AimData {
    const origin = this.camera.position.clone();
    this.camera.getWorldDirection(this.aimDir).normalize();

    let bestDist = 44;
    let bestTargetPoint: THREE.Vector3 | null = null;
    let bestScore = softAssist ? Math.cos((9 * Math.PI) / 180) : Math.cos((2.6 * Math.PI) / 180);

    for (const t of targets) {
      if (!t.isAlive) continue;
      this.tempVec.set(t.position.x, t.position.y + t.height * 0.54, t.position.z);
      const toTarget = this.tempVec.sub(origin);
      const dist = toTarget.length();
      if (dist < 1.2 || dist > 48) continue;
      toTarget.divideScalar(dist);
      const dot = toTarget.dot(this.aimDir);
      // Slight priority for non-pillar enemies
      const adjustedDot = t.isPillar ? dot - 0.015 : dot;
      if (adjustedDot > bestScore) {
        bestScore = adjustedDot;
        bestDist = dist;
        bestTargetPoint = new THREE.Vector3(t.position.x, t.position.y + t.height * 0.54, t.position.z);
      }
    }

    if (bestTargetPoint && softAssist) {
      this.aimDir.copy(bestTargetPoint).sub(origin).normalize();
      this.aimPoint.copy(bestTargetPoint);
    } else if (bestTargetPoint) {
      this.aimPoint.copy(bestTargetPoint);
    } else {
      this.aimPoint.copy(origin).addScaledVector(this.aimDir, bestDist);
      if (this.aimPoint.y < 0.4) this.aimPoint.y = 0.4;
    }

    return {
      origin,
      direction: this.aimDir.clone(),
      point: this.aimPoint.clone(),
    };
  }
}
