import * as THREE from 'three';
import type { CombatTarget } from '../techniques/CursedTechnique';

export type CameraMode = 'third_person' | 'first_person';

export interface AimData {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  point: THREE.Vector3;
}

/**
 * Dual-mode camera controller supporting instant switching between:
 * - Third-Person over-the-shoulder spring orbital camera
 * - First-Person eye-level camera with subtle walk bob & FOV kicks
 */
export class CameraController {
  public yaw = 0; // 0 looks along -Z
  public pitch = 0.12;
  public mode: CameraMode = 'third_person';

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
  private bobPhase = 0;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  public setMode(mode: CameraMode, playerPos?: THREE.Vector3): void {
    this.mode = mode;
    if (mode === 'first_person') {
      this.pitch = Math.max(-0.65, Math.min(0.65, this.pitch));
      if (playerPos) {
        this.currentPos.set(playerPos.x, playerPos.y + 1.66, playerPos.z);
      }
    } else {
      this.pitch = Math.max(-0.36, Math.min(0.68, this.pitch));
    }
  }

  public toggleMode(playerPos?: THREE.Vector3): CameraMode {
    const next: CameraMode = this.mode === 'third_person' ? 'first_person' : 'third_person';
    this.setMode(next, playerPos);
    return next;
  }

  public reset(initialYaw = 0, playerPos?: THREE.Vector3): void {
    this.yaw = initialYaw;
    this.pitch = this.mode === 'first_person' ? 0.02 : 0.14;
    this.trauma = 0;
    this.fov = this.mode === 'first_person' ? 72 : 58;
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    if (playerPos) {
      if (this.mode === 'first_person') {
        this.currentPos.set(playerPos.x, playerPos.y + 1.66, playerPos.z);
      } else {
        this.currentPos.set(playerPos.x + 0.65, playerPos.y + 3.2, playerPos.z + 6.0);
      }
      this.currentLook.set(playerPos.x, playerPos.y + 1.55, playerPos.z - 4.0);
    }
  }

  public addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  public applyLookDelta(dx: number, dy: number, sensitivity = 0.0038): void {
    this.yaw -= dx * sensitivity;
    const minP = this.mode === 'first_person' ? -0.78 : -0.36;
    const maxP = this.mode === 'first_person' ? 0.78 : 0.68;
    this.pitch = Math.max(minP, Math.min(maxP, this.pitch + dy * sensitivity));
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
    isMoving = false,
    isChargingSpecial = false,
  ): void {
    const cosP = Math.cos(this.pitch);
    this.forwardVec.set(-Math.sin(this.yaw) * cosP, -Math.sin(this.pitch), -Math.cos(this.yaw) * cosP);
    this.getHorizontalRight(this.rightVec);

    // Trauma decay & screen shake
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const shake = this.trauma * this.trauma;
    const sx = (Math.random() * 2 - 1) * 0.36 * shake;
    const sy = (Math.random() * 2 - 1) * 0.32 * shake;

    if (this.mode === 'first_person') {
      this.bobPhase += dt * (isMoving ? 10.5 : 0);
      const bobY = isMoving ? Math.sin(this.bobPhase) * 0.045 : 0;
      this.currentPos.set(playerPos.x, playerPos.y + 1.66 + bobY, playerPos.z);
      this.currentLook.copy(this.currentPos).addScaledVector(this.forwardVec, 16);

      this.camera.position.set(this.currentPos.x + sx * 0.45, this.currentPos.y + sy * 0.45, this.currentPos.z);
      this.camera.lookAt(this.currentLook);

      const targetFov = isDashing
        ? 82
        : isCleaveHolding
          ? 65 - cleaveProgress * 5
          : isChargingSpecial
            ? 66
            : 72;
      const nextFov = THREE.MathUtils.lerp(this.fov, targetFov, 1 - Math.exp(-11 * dt));
      if (Math.abs(nextFov - this.fov) > 0.02) {
        this.fov = nextFov;
        this.camera.fov = this.fov;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    // Third-person over-the-shoulder spring orbital camera
    const holdZoom = isCleaveHolding ? 1.45 * (0.4 + 0.6 * cleaveProgress) : isChargingSpecial ? 0.7 : 0;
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

    this.camera.position.set(this.currentPos.x + sx, this.currentPos.y + sy, this.currentPos.z);
    this.camera.lookAt(this.currentLook);

    const targetFov = isDashing ? 66 : isCleaveHolding ? 53 - cleaveProgress * 4 : 58;
    const nextFov = THREE.MathUtils.lerp(this.fov, targetFov, 1 - Math.exp(-10 * dt));
    if (Math.abs(nextFov - this.fov) > 0.02) {
      this.fov = nextFov;
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  public aimAssistMode: 'off' | 'subtle' | 'assist' = 'subtle';

  /**
   * Configurable soft aim-assist (NOT full aimbot):
   * - 'off': pure manual aim
   * - 'subtle': narrow 4.5° cone (2° desktop) blending 35% (18% desktop)
   * - 'assist': slightly wider 6.5° cone blending 48% for comfortable mobile play
   */
  public getAimData(targets: CombatTarget[], isTouch: boolean): AimData {
    const origin = this.camera.position.clone();
    this.camera.getWorldDirection(this.aimDir).normalize();

    let bestDist = 44;
    let bestTargetPoint: THREE.Vector3 | null = null;

    if (this.aimAssistMode !== 'off') {
      const coneDeg =
        this.aimAssistMode === 'assist' ? (isTouch ? 6.5 : 3.5) : isTouch ? 4.5 : 2.0;
      let bestScore = Math.cos((coneDeg * Math.PI) / 180);

      for (const t of targets) {
        if (!t.isAlive) continue;
        this.tempVec.set(t.position.x, t.position.y + t.height * 0.54, t.position.z);
        const toTarget = this.tempVec.sub(origin);
        const dist = toTarget.length();
        if (dist < 1.2 || dist > 48) continue;
        toTarget.divideScalar(dist);
        const dot = toTarget.dot(this.aimDir);
        const adjustedDot = t.isPillar ? dot - 0.015 : dot;
        if (adjustedDot > bestScore) {
          bestScore = adjustedDot;
          bestDist = dist;
          bestTargetPoint = new THREE.Vector3(t.position.x, t.position.y + t.height * 0.54, t.position.z);
        }
      }

      if (bestTargetPoint) {
        const toTargetDir = bestTargetPoint.clone().sub(origin).normalize();
        const blend =
          this.aimAssistMode === 'assist' ? (isTouch ? 0.48 : 0.28) : isTouch ? 0.35 : 0.18;
        this.aimDir.lerp(toTargetDir, blend).normalize();
        this.aimPoint.copy(origin).addScaledVector(this.aimDir, bestDist);
      }
    }

    if (!bestTargetPoint) {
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
