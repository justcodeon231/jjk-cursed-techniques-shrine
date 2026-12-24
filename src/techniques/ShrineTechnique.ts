import * as THREE from 'three';
import type {
  CombatTarget,
  CursedTechnique,
  TechniqueContext,
  TechniqueHudState,
} from './CursedTechnique';

interface ActiveSlash {
  id: number;
  position: THREE.Vector3;
  prevPosition: THREE.Vector3;
  direction: THREE.Vector3;
  speed: number;
  distanceTraveled: number;
  maxRange: number;
  radius: number;
  rollAngle: number;
  damage: number;
  hitIds: Set<string>;
  visual: { id: number; update(pos: THREE.Vector3, dir: THREE.Vector3): void; remove(): void };
}

export const DISMANTLE_COST = 6;
export const DISMANTLE_COOLDOWN = 0.155;
export const DISMANTLE_BASE_DAMAGE = 34;
export const DISMANTLE_SPEED = 44;
export const DISMANTLE_MAX_RANGE = 52;

export const CLEAVE_RANGE = 4.6;
export const CLEAVE_BREAK_RANGE = 6.6;
export const CLEAVE_CONE_COS = Math.cos((75 * Math.PI) / 180);
export const CLEAVE_CE_PER_SEC = 16;

export const DOMAIN_RADIUS = 26;
export const DOMAIN_DURATION = 10.0;
export const DOMAIN_TICK_INTERVAL = 0.12;
export const DOMAIN_TICK_DAMAGE = 46;

const SLASH_ANGLES = [-0.52, 0.52, 0.0, 1.15, -1.15];

/**
 * Lore-accurate adaptive Cleave damage calculation.
 * Bypasses armor mitigation completely and scales with target toughness & max HP.
 */
export function computeAdaptiveCleaveDamage(
  targetMaxHp: number,
  targetArmor: number,
  progress: number,
): number {
  const clamped = Math.max(0, Math.min(1, progress));
  const chargeFactor = 0.25 + 0.75 * Math.pow(clamped, 1.1);
  const adaptivePower = 60 + targetMaxHp * 0.8 + targetArmor * 190;
  return Math.round(adaptivePower * chargeFactor);
}

/**
 * Distance from a point to a vertical target cylinder segment (minimum X/Z surface distance).
 */
function distToTargetSurface(origin: THREE.Vector3, target: CombatTarget): number {
  const dx = target.position.x - origin.x;
  const dz = target.position.z - origin.z;
  return Math.max(0, Math.hypot(dx, dz) - target.radius);
}

/**
 * Closest point on segment AB to point P in 3D, checking intersection with a target cylinder.
 */
function segmentHitsCylinder(
  a: THREE.Vector3,
  b: THREE.Vector3,
  target: CombatTarget,
  slashRadius: number,
): THREE.Vector3 | null {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const lenSq = abx * abx + abz * abz;
  let t = 0;
  if (lenSq > 0.00001) {
    t = ((target.position.x - a.x) * abx + (target.position.z - a.z) * abz) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }
  const px = a.x + abx * t;
  const py = a.y + (b.y - a.y) * t;
  const pz = a.z + abz * t;

  const minY = target.position.y - 0.3;
  const maxY = target.position.y + target.height + 0.45;
  if (py < minY || py > maxY) return null;

  const dx = px - target.position.x;
  const dz = pz - target.position.z;
  const hitR = target.radius + slashRadius;
  if (dx * dx + dz * dz <= hitR * hitR) {
    return new THREE.Vector3(px, py, pz);
  }
  return null;
}

/**
 * Ryomen Sukuna's Cursed Technique — Shrine (御廚子)
 * - Dismantle (解): Fast flying crescent slashes from range (tap or hold barrage)
 * - Cleave (捌): Close-range touch-and-hold adaptive slash that wraps target in a crimson grid
 * - Malevolent Shrine (伏魔御廚子): Open-barrier 26m Domain Expansion slash storm
 */
export class ShrineTechnique implements CursedTechnique {
  public readonly id = 'shrine';
  public readonly name = 'Shrine';
  public readonly kanji = '御廚子';
  public readonly accentColor = 0xdc143c;

  private readonly slashes: ActiveSlash[] = [];
  private dismantleCooldown = 0;
  private slashIndex = 0;
  private primaryHeld = false;
  private secondaryHeld = false;

  // Cleave Touch & Hold state
  private candidateTarget: CombatTarget | null = null;
  private activeCleaveTarget: CombatTarget | null = null;
  private cleaveProgress = 0;
  private cleavePeakTimer = 0;

  // Domain Expansion state
  public domainMeter = 0;
  private domainActive = false;
  private domainRemaining = 0;
  private domainTickTimer = 0;
  private domainVisualTimer = 0;
  private readonly domainCenter = new THREE.Vector3();

  public setDomainMeter(value: number): void {
    this.domainMeter = Math.max(0, Math.min(100, value));
  }

  public addDomainMeter(amount: number): void {
    if (this.domainActive) return;
    this.domainMeter = Math.min(100, this.domainMeter + amount);
  }

  public getActiveSlashCount(): number {
    return this.slashes.length;
  }

  public getActiveCleaveTarget(): CombatTarget | null {
    return this.activeCleaveTarget;
  }

  public getCleaveProgress(): number {
    return this.cleaveProgress;
  }

  public isDomainActive(): boolean {
    return this.domainActive;
  }

  public onPrimaryStart(ctx: TechniqueContext): void {
    this.primaryHeld = true;
    if (!this.activeCleaveTarget && this.dismantleCooldown <= 0) {
      this.fireDismantle(ctx);
    }
  }

  public onPrimaryEnd(_ctx: TechniqueContext): void {
    this.primaryHeld = false;
  }

  public onSecondaryStart(ctx: TechniqueContext): void {
    this.secondaryHeld = true;
    this.refreshCandidate(ctx);
    if (!this.activeCleaveTarget && this.candidateTarget) {
      this.latchCleave(this.candidateTarget, ctx);
    }
  }

  public onSecondaryEnd(ctx: TechniqueContext): void {
    this.secondaryHeld = false;
    if (this.activeCleaveTarget) {
      if (this.cleaveProgress >= 0.16) {
        this.detonateCleave(ctx);
      } else {
        this.cancelCleave(ctx);
      }
    }
  }

  public onDomainActivate(ctx: TechniqueContext): boolean {
    if (this.domainActive || this.domainMeter < 100) return false;

    this.domainMeter = 0;
    this.domainActive = true;
    this.domainRemaining = DOMAIN_DURATION;
    this.domainTickTimer = 0.08;
    this.domainVisualTimer = 0;
    this.domainCenter.copy(ctx.playerPos);

    if (this.activeCleaveTarget) {
      this.cancelCleave(ctx);
    }

    ctx.setPlayerPose('domain');
    ctx.triggerHitStop(0.09);
    ctx.addTrauma(0.7);
    ctx.vfx.triggerImpactFlash(0.22);
    ctx.vfx.triggerDomainBanner(true);
    ctx.vfx.spawnDomainMonument(this.domainCenter, DOMAIN_RADIUS);
    ctx.audio.playDomainExpansion();
    return true;
  }

  public update(dt: number, ctx: TechniqueContext): void {
    this.dismantleCooldown = Math.max(0, this.dismantleCooldown - dt);
    this.refreshCandidate(ctx);

    // Late-latch Cleave if player holds Cleave button/key while stepping into range
    if (this.secondaryHeld && !this.activeCleaveTarget && this.candidateTarget) {
      this.latchCleave(this.candidateTarget, ctx);
    }

    // Active Cleave Touch & Hold update
    if (this.activeCleaveTarget) {
      const target = this.activeCleaveTarget;
      const surfaceDist = distToTargetSurface(ctx.playerPos, target);
      if (!target.isAlive || surfaceDist > CLEAVE_BREAK_RANGE) {
        this.cancelCleave(ctx);
      } else {
        ctx.setPlayerPose('cleave_hold');
        ctx.snapPlayerToward(target.position, target.radius + 1.45, dt);

        // Drain CE softly while tightening the Cleave grid
        if (!ctx.infiniteCe && ctx.cursedEnergy > 0) {
          ctx.consumeCe(CLEAVE_CE_PER_SEC * dt);
        }

        const chargeDuration = 0.78 + target.armor * 0.32;
        this.cleaveProgress = Math.min(1, this.cleaveProgress + dt / chargeDuration);

        ctx.audio.updateCleaveHold(this.cleaveProgress, dt);
        ctx.vfx.updateCleaveGrid(true, target, this.cleaveProgress, ctx.castOrigin);
        ctx.addTrauma(0.06 * dt + this.cleaveProgress * 0.08 * dt);

        if (this.cleaveProgress >= 1) {
          this.cleavePeakTimer += dt;
          if (this.cleavePeakTimer >= 0.06) {
            this.detonateCleave(ctx);
          }
        }
      }
    } else {
      ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin);
    }

    // Dismantle rapid barrage while primary held (when not holding Cleave)
    if (this.primaryHeld && !this.activeCleaveTarget && this.dismantleCooldown <= 0) {
      this.fireDismantle(ctx);
    }

    // Update flying Dismantle projectiles
    this.updateSlashes(dt, ctx);

    // Update Malevolent Shrine Domain Expansion
    this.updateDomain(dt, ctx);
  }

  private fireDismantle(ctx: TechniqueContext): void {
    if (!ctx.consumeCe(DISMANTLE_COST)) return;

    this.dismantleCooldown = DISMANTLE_COOLDOWN;
    const baseAngle = SLASH_ANGLES[this.slashIndex % SLASH_ANGLES.length];
    const isTwinCross = this.slashIndex % 4 === 3;
    this.slashIndex++;

    const dir = ctx.aimPoint.clone().sub(ctx.castOrigin);
    if (dir.lengthSq() < 0.01) {
      dir.copy(ctx.aimDirection);
    } else {
      dir.normalize();
    }

    const spawnOne = (roll: number, damageScale: number, scale: number) => {
      const origin = ctx.castOrigin.clone().addScaledVector(dir, 0.75);
      const visual = ctx.vfx.spawnDismantleMesh(origin, dir, roll, scale);
      this.slashes.push({
        id: visual.id,
        position: origin.clone(),
        prevPosition: origin.clone(),
        direction: dir.clone(),
        speed: DISMANTLE_SPEED,
        distanceTraveled: 0,
        maxRange: DISMANTLE_MAX_RANGE,
        radius: 0.72 * scale,
        rollAngle: roll,
        damage: Math.round(DISMANTLE_BASE_DAMAGE * damageScale),
        hitIds: new Set<string>(),
        visual,
      });
    };

    if (isTwinCross) {
      spawnOne(0.62, 0.85, 1.15);
      spawnOne(-0.62, 0.85, 1.15);
      ctx.addTrauma(0.16);
      ctx.audio.playDismantle(1.12);
    } else {
      spawnOne(baseAngle, 1.0, 1.0);
      ctx.addTrauma(0.1);
      ctx.audio.playDismantle(0.95 + Math.random() * 0.14);
    }

    ctx.setPlayerPose(this.slashIndex % 2 === 0 ? 'slash_left' : 'slash_right');
  }

  private updateSlashes(dt: number, ctx: TechniqueContext): void {
    const boundary = ctx.arenaHalfSize + 1.5;
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.prevPosition.copy(s.position);
      const step = s.speed * dt;
      s.position.addScaledVector(s.direction, step);
      s.distanceTraveled += step;
      s.visual.update(s.position, s.direction);

      let expired =
        s.distanceTraveled >= s.maxRange ||
        s.position.y < 0.05 ||
        Math.abs(s.position.x) > boundary ||
        Math.abs(s.position.z) > boundary;

      if (!expired) {
        for (const target of ctx.targets) {
          if (!target.isAlive || s.hitIds.has(target.id)) continue;
          const hitPoint = segmentHitsCylinder(s.prevPosition, s.position, target, s.radius);
          if (!hitPoint) continue;

          s.hitIds.add(target.id);
          const result = target.takeDamage(s.damage, 'dismantle', hitPoint, s.rollAngle);
          const normal = s.direction.clone().negate();

          if (result.resisted) {
            ctx.audio.playArmorResist();
            ctx.vfx.spawnHitSparks(hitPoint, 0xdfb15b, 7);
            ctx.vfx.spawnDamagePopup(hitPoint, `${result.dealt} ARMOR`, 'resist');
          } else {
            ctx.vfx.spawnHitSparks(hitPoint, 0xff2647, 10);
            ctx.vfx.spawnDamagePopup(hitPoint, `${result.dealt}`, 'dismantle');
          }

          ctx.vfx.spawnSlashScar(hitPoint, normal, s.rollAngle, 1.55);

          if (!target.isPillar) {
            this.addDomainMeter(result.killed ? 11 : 3.5);
            ctx.registerComboHit(result.killed);
          }

          if (result.killed) {
            ctx.vfx.spawnDicedShatter(target, Boolean(target.isPillar), 0.75);
            ctx.addTrauma(0.24);
            ctx.refundCe(10);
          }

          // Dismantle slashes stop on destructible pillars, pierce slightly through weak targets
          if (target.isPillar || target.armor >= 0.45) {
            expired = true;
            break;
          }
        }
      }

      if (expired) {
        if (s.position.y <= 0.15) {
          ctx.vfx.spawnSlashScar(
            new THREE.Vector3(s.position.x, 0.04, s.position.z),
            new THREE.Vector3(0, 1, 0),
            s.rollAngle,
            2.1,
          );
          ctx.vfx.spawnHitSparks(s.position, 0xff2647, 5);
        }
        s.visual.remove();
        this.slashes.splice(i, 1);
      }
    }
  }

  private refreshCandidate(ctx: TechniqueContext): void {
    let best: CombatTarget | null = null;
    let bestScore = -Infinity;

    const fwd = new THREE.Vector3(ctx.cameraForward.x, 0, ctx.cameraForward.z);
    if (fwd.lengthSq() < 0.0001) {
      fwd.set(ctx.playerForward.x, 0, ctx.playerForward.z);
    }
    fwd.normalize();

    for (const target of ctx.targets) {
      if (!target.isAlive) continue;
      const surfaceDist = distToTargetSurface(ctx.playerPos, target);
      if (surfaceDist > CLEAVE_RANGE) continue;

      const toTarget = new THREE.Vector3(
        target.position.x - ctx.playerPos.x,
        0,
        target.position.z - ctx.playerPos.z,
      );
      const len = toTarget.length();
      const dot = len > 0.001 ? toTarget.divideScalar(len).dot(fwd) : 1;
      if (dot < CLEAVE_CONE_COS && surfaceDist > 1.8) continue;

      // Favor enemies slightly over pillars, closer distance, centered in cone
      const score = (target.isPillar ? -1.4 : 0.8) + dot * 2.2 - surfaceDist * 0.45;
      if (score > bestScore) {
        bestScore = score;
        best = target;
      }
    }

    this.candidateTarget = best;
  }

  private latchCleave(target: CombatTarget, ctx: TechniqueContext): void {
    this.activeCleaveTarget = target;
    this.cleaveProgress = 0.06;
    this.cleavePeakTimer = 0;
    target.setPinned?.(true);
    ctx.setPlayerPose('cleave_hold');
    ctx.audio.startCleaveHold();
    ctx.addTrauma(0.14);
    ctx.vfx.updateCleaveGrid(true, target, this.cleaveProgress, ctx.castOrigin);
  }

  private detonateCleave(ctx: TechniqueContext): void {
    const target = this.activeCleaveTarget;
    if (!target) return;

    const progress = this.cleaveProgress;
    const rawDamage = computeAdaptiveCleaveDamage(target.maxHp, target.armor, progress);
    const hitPoint = new THREE.Vector3(
      target.position.x,
      target.position.y + target.height * 0.56,
      target.position.z,
    );

    const result = target.takeDamage(rawDamage, 'cleave', hitPoint, 0);
    target.setPinned?.(false);

    ctx.audio.stopCleaveHold();
    ctx.audio.playCleaveDetonate(progress);
    ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin);
    ctx.vfx.spawnHitSparks(hitPoint, 0xff2647, 18 + Math.round(progress * 14));
    ctx.vfx.spawnDamagePopup(
      hitPoint,
      progress >= 0.85 ? `${result.dealt} CLEAVE!` : `${result.dealt}`,
      'cleave',
    );
    ctx.vfx.spawnDicedShatter(target, Boolean(target.isPillar), 0.75 + progress * 0.75);

    if (progress >= 0.55) {
      ctx.triggerHitStop(0.065);
      ctx.vfx.triggerImpactFlash(0.14);
    } else {
      ctx.triggerHitStop(0.035);
    }

    ctx.addTrauma(0.32 + progress * 0.34);

    if (!target.isPillar) {
      this.addDomainMeter(12 + progress * 14);
      ctx.registerComboHit(result.killed);
    }

    if (result.killed) {
      ctx.refundCe(15);
    }

    this.activeCleaveTarget = null;
    this.cleaveProgress = 0;
    this.cleavePeakTimer = 0;
    ctx.setPlayerPose('idle');
  }

  private cancelCleave(ctx: TechniqueContext): void {
    if (this.activeCleaveTarget) {
      this.activeCleaveTarget.setPinned?.(false);
    }
    this.activeCleaveTarget = null;
    this.cleaveProgress = 0;
    this.cleavePeakTimer = 0;
    ctx.audio.stopCleaveHold();
    ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin);
    ctx.setPlayerPose('idle');
  }

  private updateDomain(dt: number, ctx: TechniqueContext): void {
    if (!this.domainActive) {
      ctx.vfx.updateDomainVisuals(false, 0, DOMAIN_DURATION);
      return;
    }

    this.domainRemaining -= dt;
    this.domainTickTimer -= dt;
    this.domainVisualTimer -= dt;

    ctx.vfx.updateDomainVisuals(true, Math.max(0, this.domainRemaining), DOMAIN_DURATION);

    if (this.domainVisualTimer <= 0) {
      this.domainVisualTimer = 0.065;
      ctx.vfx.spawnDomainRandomSlash(this.domainCenter, DOMAIN_RADIUS);
    }

    if (this.domainTickTimer <= 0) {
      this.domainTickTimer = DOMAIN_TICK_INTERVAL;
      let slashed = 0;
      for (const target of ctx.targets) {
        if (!target.isAlive || slashed >= 5) continue;
        const dist = distToTargetSurface(this.domainCenter, target);
        if (dist > DOMAIN_RADIUS) continue;

        slashed++;
        const hitPos = new THREE.Vector3(
          target.position.x + (Math.random() - 0.5) * 0.6,
          target.position.y + target.height * (0.35 + Math.random() * 0.4),
          target.position.z + (Math.random() - 0.5) * 0.6,
        );
        const res = target.takeDamage(DOMAIN_TICK_DAMAGE, 'domain', hitPos, Math.random() * Math.PI);
        ctx.vfx.spawnDomainRandomSlash(this.domainCenter, DOMAIN_RADIUS, hitPos);
        ctx.vfx.spawnDamagePopup(hitPos, `${res.dealt}`, 'domain');
        if (!target.isPillar) {
          ctx.registerComboHit(res.killed);
        }
        if (res.killed) {
          ctx.vfx.spawnDicedShatter(target, Boolean(target.isPillar), 0.9);
          ctx.addTrauma(0.18);
        }
      }
      if (slashed > 0) {
        ctx.audio.playDomainSlash();
        ctx.addTrauma(0.08);
      }
    }

    if (this.domainRemaining <= 0) {
      this.domainActive = false;
      this.domainRemaining = 0;
      ctx.vfx.triggerDomainBanner(false);
      ctx.vfx.updateDomainVisuals(false, 0, DOMAIN_DURATION);
      ctx.audio.stopDomainAmbience();
    }
  }

  public getHudState(): TechniqueHudState {
    const t = this.activeCleaveTarget ?? this.candidateTarget;
    return {
      techniqueId: this.id,
      techniqueName: this.name,
      kanji: this.kanji,
      cleaveInRange: Boolean(t && t.isAlive),
      cleaveTargetName: t?.name ?? '',
      cleaveTargetArmor: t?.armor ?? 0,
      cleaveTargetIsPillar: Boolean(t?.isPillar),
      cleaveHolding: Boolean(this.activeCleaveTarget),
      cleaveProgress: this.cleaveProgress,
      domainMeter: this.domainMeter,
      domainReady: this.domainMeter >= 100,
      domainActive: this.domainActive,
      domainTimeRemaining: this.domainRemaining,
      dismantleCooldownRatio: Math.max(0, this.dismantleCooldown / DISMANTLE_COOLDOWN),
    };
  }

  public reset(): void {
    for (const s of this.slashes) {
      s.visual.remove();
    }
    this.slashes.length = 0;
    this.dismantleCooldown = 0;
    this.slashIndex = 0;
    this.primaryHeld = false;
    this.secondaryHeld = false;
    if (this.activeCleaveTarget) {
      this.activeCleaveTarget.setPinned?.(false);
    }
    this.candidateTarget = null;
    this.activeCleaveTarget = null;
    this.cleaveProgress = 0;
    this.cleavePeakTimer = 0;
    this.domainMeter = 0;
    this.domainActive = false;
    this.domainRemaining = 0;
    this.domainTickTimer = 0;
    this.domainVisualTimer = 0;
  }
}
