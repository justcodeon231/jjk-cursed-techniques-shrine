import * as THREE from 'three';
import type {
  CombatTarget,
  CursedTechnique,
  SorcererAbilityMeta,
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

interface ActiveFireArrow {
  id: number;
  position: THREE.Vector3;
  prevPosition: THREE.Vector3;
  direction: THREE.Vector3;
  speed: number;
  distanceTraveled: number;
  maxRange: number;
  damage: number;
  blastRadius: number;
  supercharged: boolean;
  thermobaric: boolean;
  visual: { id: number; update(pos: THREE.Vector3, dir: THREE.Vector3): void; remove(): void };
}

export const DISMANTLE_COST = 6;
export const DISMANTLE_COOLDOWN = 0.155;
export const DISMANTLE_BASE_DAMAGE = 34;
export const DISMANTLE_SPEED = 44;
export const DISMANTLE_MAX_RANGE = 52;

export const CLEAVE_RANGE = 4.6;
export const CLEAVE_BREAK_RANGE = 6.8;
export const CLEAVE_CONE_COS = Math.cos((75 * Math.PI) / 180);
export const CLEAVE_CE_PER_SEC = 16;

export const FIRE_ARROW_MIN_HEAT = 50;
export const FIRE_ARROW_BASE_DAMAGE = 165;
export const FIRE_ARROW_BASE_RADIUS = 8.5;
export const FIRE_ARROW_SPEED = 54;
export const FIRE_OVERCHARGE_CE_PER_SEC = 28;

export const WORLD_SLASH_DAMAGE = 440;
export const WORLD_SLASH_WIDTH = 7.0;
export const WORLD_SLASH_LENGTH = 55;
export const WORLD_SLASH_CHANT_DURATION = 0.78;
export const WORLD_OVERCHARGE_CE_PER_SEC = 32;

export const DOMAIN_RADIUS = 26;
export const DOMAIN_DURATION = 10.0;
export const DOMAIN_BURNOUT_DURATION = 18.0;
export const DOMAIN_TICK_INTERVAL = 0.12;
export const DOMAIN_TICK_DAMAGE = 46;

const SLASH_ANGLES = [-0.52, 0.52, 0.0, 1.15, -1.15];

export const SUKUNA_META: SorcererAbilityMeta = {
  sorcererId: 'sukuna',
  sorcererName: 'Ryomen Sukuna',
  techniqueName: 'Shrine',
  kanji: '御廚子',
  primary: { kanji: '解', label: 'SLASH', accentHex: '#dc143c' },
  secondary: { kanji: '捌', label: 'CLEAVE', accentHex: '#ff2647' },
  special1: { kanji: '竈', label: 'FIRE', accentHex: '#ff7b24' },
  special2: { kanji: '断', label: 'WORLD', accentHex: '#ffffff' },
  domain: { kanji: '領域', label: 'SHRINE', accentHex: '#dfb15b' },
};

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

export function distToTargetSurface(origin: THREE.Vector3, target: CombatTarget): number {
  const dx = target.position.x - origin.x;
  const dz = target.position.z - origin.z;
  return Math.max(0, Math.hypot(dx, dz) - target.radius);
}

export function segmentHitsCylinder(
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

export class ShrineTechnique implements CursedTechnique {
  public readonly id = 'sukuna' as const;
  public readonly name = 'Shrine';
  public readonly kanji = '御廚子';
  public readonly accentColor = 0xdc143c;
  public readonly meta = SUKUNA_META;

  private readonly slashes: ActiveSlash[] = [];
  private readonly fireArrows: ActiveFireArrow[] = [];
  private dismantleCooldown = 0;
  private slashIndex = 0;
  private primaryHeld = false;
  private secondaryHeld = false;

  // Cleave Touch & Hold
  private candidateTarget: CombatTarget | null = null;
  private activeCleaveTarget: CombatTarget | null = null;
  private cleaveProgress = 0;
  private cleavePeakTimer = 0;
  private cleaveInSweetSpot = false;

  // Hold-to-Overcharge Fire Arrow
  public furnaceMeter = 0;
  private fireCharging = false;
  private fireOvercharge = 0; // 0..1

  // Hold-to-Overcharge World Cutting Slash
  public worldSlashMeter = 0;
  private worldHeld = false;
  private worldChanting = false;
  private worldChantTimer = 0;
  private worldChantDuration = WORLD_SLASH_CHANT_DURATION;
  private worldOvercharge = 0; // 0..1
  private lastChantStage = 0;
  private readonly worldOrigin = new THREE.Vector3();
  private readonly worldDir = new THREE.Vector3(0, 0, -1);

  public zoneTimer = 0;
  private nextStrikeBlackFlash = false;

  // Non-spammable Domain Expansion + 18s CT Burnout
  public domainMeter = 0;
  private domainActive = false;
  private domainRemaining = 0;
  private domainTotalDuration = DOMAIN_DURATION;
  public domainBurnoutRemaining = 0;
  public domainDustLevel = 0; // 0..100 pulverized explosive dust inside Malevolent Shrine
  private domainTickTimer = 0;
  private domainVisualTimer = 0;
  private readonly domainCenter = new THREE.Vector3();

  public setDomainMeter(value: number): void {
    this.domainMeter = Math.max(0, Math.min(100, value));
  }

  public setFurnaceMeter(value: number): void {
    this.furnaceMeter = Math.max(0, Math.min(100, value));
  }

  public setWorldSlashMeter(value: number): void {
    this.worldSlashMeter = Math.max(0, Math.min(100, value));
  }

  public setMaxPower(): void {
    this.domainBurnoutRemaining = 0;
    this.domainMeter = 100;
    this.furnaceMeter = 100;
    this.worldSlashMeter = 100;
  }

  public addBonusHeat(amount: number): void {
    this.addFurnaceHeat(amount, 1);
  }

  public addDomainMeter(amount: number, mult = 1): void {
    if (this.domainActive || this.domainBurnoutRemaining > 0) return;
    this.domainMeter = Math.min(100, this.domainMeter + amount * 0.65 * mult);
  }

  public addFurnaceHeat(amount: number, mult = 1): void {
    this.furnaceMeter = Math.min(100, this.furnaceMeter + amount * mult);
  }

  public addWorldSlashCharge(amount: number, mult = 1): void {
    if (this.worldChanting) return;
    this.worldSlashMeter = Math.min(100, this.worldSlashMeter + amount * mult);
  }

  public triggerPerfectDodgeZone(ctx: TechniqueContext): void {
    this.zoneTimer = Math.max(this.zoneTimer, 10 + ctx.vows.zoneDurationBonus);
    this.nextStrikeBlackFlash = true;
    ctx.refundCe(30);
    this.addWorldSlashCharge(20, ctx.vows.worldChargeGainMult);
    ctx.vfx.spawnBlackFlash(ctx.playerPos.clone().add(new THREE.Vector3(0, 1.2, 0)));
    ctx.vfx.spawnDamagePopup(
      ctx.playerPos.clone().add(new THREE.Vector3(0, 2.0, 0)),
      '黒閃 ZONE 120%!',
      'black_flash',
    );
    ctx.vfx.triggerImpactFlash(0.14, 'black_flash');
    ctx.audio.playBlackFlash();
    ctx.triggerHitStop(0.055);
  }

  public getActiveSlashCount(): number {
    return this.slashes.length;
  }

  public getActiveFireArrowCount(): number {
    return this.fireArrows.length;
  }

  public getActiveCleaveTarget(): CombatTarget | null {
    return this.activeCleaveTarget;
  }

  public getCleaveProgress(): number {
    return this.cleaveProgress;
  }

  public isChargingSpecial(): boolean {
    return this.fireCharging || this.worldChanting;
  }

  public isDomainActive(): boolean {
    return this.domainActive;
  }

  private damageMultiplier(ctx: TechniqueContext): number {
    const zoneMult = this.zoneTimer > 0 ? 1.2 : 1.0;
    return ctx.vows.allDamageMult * zoneMult;
  }

  public onPrimaryStart(ctx: TechniqueContext): void {
    this.primaryHeld = true;
    if (!this.activeCleaveTarget && !this.fireCharging && !this.worldChanting && this.dismantleCooldown <= 0) {
      this.fireDismantle(ctx);
    }
  }

  public onPrimaryEnd(_ctx: TechniqueContext): void {
    this.primaryHeld = false;
  }

  public onSecondaryStart(ctx: TechniqueContext): void {
    this.secondaryHeld = true;
    if (this.fireCharging || this.worldChanting) return;
    this.refreshCandidate(ctx);
    if (!this.activeCleaveTarget && this.candidateTarget) {
      this.latchCleave(this.candidateTarget, ctx);
    }
  }

  public onSecondaryEnd(ctx: TechniqueContext): void {
    this.secondaryHeld = false;
    if (this.activeCleaveTarget) {
      if (this.cleaveProgress >= 0.16) {
        const sweetSpot =
          this.cleaveProgress >= ctx.vows.blackFlashMinProgress && this.cleaveProgress < 1.0;
        this.detonateCleave(ctx, sweetSpot || this.nextStrikeBlackFlash);
      } else {
        this.cancelCleave(ctx);
      }
    }
  }

  public onFireArrowStart(ctx: TechniqueContext): void {
    if (this.furnaceMeter < FIRE_ARROW_MIN_HEAT || this.fireCharging || this.worldChanting) return;
    if (this.activeCleaveTarget) this.cancelCleave(ctx);
    this.fireCharging = true;
    this.fireOvercharge = 0;
    ctx.setPlayerPose('fire_charge');
    ctx.audio.playFireCharge();
  }

  public onFireArrowEnd(ctx: TechniqueContext): void {
    if (!this.fireCharging) return;
    this.launchFireArrow(ctx);
  }

  public onWorldSlashStart(ctx: TechniqueContext): void {
    this.worldHeld = true;
    if (this.worldSlashMeter < 100 || this.worldChanting) return;
    if (this.activeCleaveTarget) this.cancelCleave(ctx);
    if (this.fireCharging) this.fireCharging = false;

    this.worldSlashMeter = 0;
    this.worldChanting = true;
    this.worldChantDuration = WORLD_SLASH_CHANT_DURATION / Math.max(0.5, ctx.vows.worldChantSpeedMult);
    this.worldChantTimer = 0;
    this.worldOvercharge = 0;
    this.lastChantStage = 1;
    this.worldOrigin.copy(ctx.castOrigin);
    this.worldDir.copy(ctx.aimDirection).normalize();

    ctx.setPlayerPose('world_chant');
    ctx.vfx.triggerChantBanner(1);
    ctx.audio.playChantBeat(1);
    ctx.addTrauma(0.22);
  }

  public onWorldSlashEnd(ctx: TechniqueContext): void {
    this.worldHeld = false;
    if (this.worldChanting && this.worldChantTimer >= this.worldChantDuration) {
      this.executeWorldSlash(ctx);
    }
  }

  public onDomainActivate(ctx: TechniqueContext): boolean {
    if (this.domainActive || this.domainBurnoutRemaining > 0 || this.domainMeter < 100) return false;

    this.domainMeter = 0;
    this.domainActive = true;
    this.domainTotalDuration = Math.max(4.5, DOMAIN_DURATION + ctx.vows.domainDurationDelta);
    this.domainRemaining = this.domainTotalDuration;
    this.domainTickTimer = 0.08;
    this.domainVisualTimer = 0;
    this.domainCenter.copy(ctx.playerPos);

    if (this.activeCleaveTarget) this.cancelCleave(ctx);

    ctx.setPlayerPose('domain');
    ctx.triggerHitStop(0.09);
    ctx.addTrauma(0.7);
    ctx.vfx.triggerImpactFlash(0.22, 'crimson');
    ctx.vfx.triggerDomainBanner(true, '領域展開 ・ 伏魔御廚子', 'DOMAIN EXPANSION: MALEVOLENT SHRINE');
    ctx.vfx.spawnDomainMonument(this.domainCenter, DOMAIN_RADIUS, 0xff2647);
    ctx.audio.playDomainExpansion();
    return true;
  }

  public update(dt: number, ctx: TechniqueContext): void {
    this.dismantleCooldown = Math.max(0, this.dismantleCooldown - dt);
    this.zoneTimer = Math.max(0, this.zoneTimer - dt);
    this.domainBurnoutRemaining = Math.max(0, this.domainBurnoutRemaining - dt);
    this.refreshCandidate(ctx);

    if (
      this.secondaryHeld &&
      !this.activeCleaveTarget &&
      !this.fireCharging &&
      !this.worldChanting &&
      this.candidateTarget
    ) {
      this.latchCleave(this.candidateTarget, ctx);
    }

    // Active Cleave Touch & Hold
    if (this.activeCleaveTarget) {
      const target = this.activeCleaveTarget;
      const surfaceDist = distToTargetSurface(ctx.playerPos, target);
      if (!target.isAlive || surfaceDist > CLEAVE_BREAK_RANGE + ctx.vows.cleaveRangeBonus) {
        this.cancelCleave(ctx);
      } else {
        ctx.setPlayerPose('cleave_hold');
        ctx.snapPlayerToward(target.position, target.radius + 1.45, dt);
        if (!ctx.infiniteCe && ctx.cursedEnergy > 0) {
          ctx.consumeCe(CLEAVE_CE_PER_SEC * ctx.vows.cleaveCeDrainMult * dt);
        }
        const baseDuration = 0.78 + target.armor * 0.32;
        const chargeDuration = baseDuration / Math.max(0.5, ctx.vows.cleaveChargeSpeedMult);
        this.cleaveProgress = Math.min(1, this.cleaveProgress + dt / chargeDuration);
        this.cleaveInSweetSpot =
          this.cleaveProgress >= ctx.vows.blackFlashMinProgress && this.cleaveProgress < 1.0;

        ctx.audio.updateCleaveHold(this.cleaveProgress, dt);
        ctx.vfx.updateCleaveGrid(true, target, this.cleaveProgress, ctx.castOrigin, this.cleaveInSweetSpot);
        ctx.addTrauma(0.06 * dt + this.cleaveProgress * 0.08 * dt);

        if (this.cleaveProgress >= 1) {
          this.cleavePeakTimer += dt;
          if (this.cleavePeakTimer >= 0.08) this.detonateCleave(ctx, this.nextStrikeBlackFlash);
        }
      }
    } else {
      this.cleaveInSweetSpot = false;
      ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin, false);
    }

    // Hold-to-Overcharge Fire Arrow (manual release only — never auto-fires!)
    if (this.fireCharging) {
      ctx.setPlayerPose('fire_charge');
      const ceCost = FIRE_OVERCHARGE_CE_PER_SEC * dt;
      if (this.fireOvercharge < 1 && (ctx.infiniteCe || ctx.consumeCe(ceCost))) {
        this.fireOvercharge = Math.min(1, this.fireOvercharge + dt / 1.55);
      }
      ctx.addTrauma(0.05 * dt + this.fireOvercharge * 0.08 * dt);
    }

    // Hold-to-Overcharge World Cutting Slash (manual release after 3-beat chant — never auto-fires while held!)
    if (this.worldChanting) {
      this.worldChantTimer += dt;
      this.worldOrigin.copy(ctx.castOrigin);
      this.worldDir.copy(ctx.aimDirection).normalize();
      const frac = Math.min(1, this.worldChantTimer / this.worldChantDuration);
      const stage = frac < 0.34 ? 1 : frac < 0.68 ? 2 : 3;
      if (stage > this.lastChantStage) {
        this.lastChantStage = stage;
        ctx.vfx.triggerChantBanner(stage);
        ctx.audio.playChantBeat(stage);
        ctx.addTrauma(0.18);
      }

      if (this.worldChantTimer >= this.worldChantDuration) {
        if (this.worldHeld) {
          const ceCost = WORLD_OVERCHARGE_CE_PER_SEC * dt;
          if (this.worldOvercharge < 1 && (ctx.infiniteCe || ctx.consumeCe(ceCost))) {
            this.worldOvercharge = Math.min(1, this.worldOvercharge + dt / 1.35);
          }
          ctx.addTrauma(0.12 * dt);
        } else {
          // Player already released during the 3-beat chant -> fire now that chant is complete
          this.executeWorldSlash(ctx);
        }
      }
      if (this.worldChanting) {
        ctx.vfx.updateWorldSlashTelegraph(
          true,
          this.worldOrigin,
          this.worldDir,
          Math.min(1, frac * 0.65 + this.worldOvercharge * 0.35),
        );
      }
    } else {
      ctx.vfx.updateWorldSlashTelegraph(false, this.worldOrigin, this.worldDir, 0);
    }

    if (
      this.primaryHeld &&
      !this.activeCleaveTarget &&
      !this.fireCharging &&
      !this.worldChanting &&
      this.dismantleCooldown <= 0
    ) {
      this.fireDismantle(ctx);
    }

    this.updateSlashes(dt, ctx);
    this.updateFireArrows(dt, ctx);
    this.updateDomain(dt, ctx);
  }

  private fireDismantle(ctx: TechniqueContext): void {
    const cost = DISMANTLE_COST + ctx.vows.dismantleExtraCeCost;
    if (!ctx.consumeCe(cost)) return;

    this.dismantleCooldown = DISMANTLE_COOLDOWN;
    const baseAngle = SLASH_ANGLES[this.slashIndex % SLASH_ANGLES.length];
    const isTwinCross = ctx.vows.dismantleDouble || this.slashIndex % 4 === 3;
    this.slashIndex++;

    const dir = ctx.aimPoint.clone().sub(ctx.castOrigin);
    if (dir.lengthSq() < 0.01) dir.copy(ctx.aimDirection);
    else dir.normalize();

    const mult = this.damageMultiplier(ctx) * ctx.vows.dismantleDamageMult;
    const blackFlashBoost = this.nextStrikeBlackFlash ? 2.2 : 1.0;
    if (this.nextStrikeBlackFlash) this.nextStrikeBlackFlash = false;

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
        damage: Math.round(DISMANTLE_BASE_DAMAGE * damageScale * mult * blackFlashBoost),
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

  private launchFireArrow(ctx: TechniqueContext): void {
    const heatUsed = this.furnaceMeter;
    const overcharge = this.fireOvercharge;
    const powerScale = (0.7 + 0.3 * (heatUsed / 100)) * (1.0 + overcharge * 1.35);
    const thermobaric = this.domainActive && this.domainDustLevel >= 25;
    const supercharged = thermobaric || this.domainActive || overcharge >= 0.75;

    this.furnaceMeter = 0;
    this.fireCharging = false;
    this.fireOvercharge = 0;

    const dir = ctx.aimPoint.clone().sub(ctx.castOrigin);
    if (dir.lengthSq() < 0.01) dir.copy(ctx.aimDirection);
    else dir.normalize();

    const origin = ctx.castOrigin.clone().addScaledVector(dir, 0.9);
    const visual = ctx.vfx.spawnFireArrowMesh(origin, dir, (1 + overcharge * 0.9) * (thermobaric ? 1.35 : 1));
    const damage = Math.round(
      FIRE_ARROW_BASE_DAMAGE *
        powerScale *
        (thermobaric ? 1.85 + (this.domainDustLevel / 100) * 0.6 : this.domainActive ? 1.55 : 1.0) *
        this.damageMultiplier(ctx),
    );
    const blastRadius = thermobaric
      ? DOMAIN_RADIUS + 4
      : FIRE_ARROW_BASE_RADIUS *
        (1 + overcharge * 0.75) *
        (this.domainActive ? 1.45 : 1.0) *
        ctx.vows.fireRadiusMult;

    this.fireArrows.push({
      id: visual.id,
      position: origin.clone(),
      prevPosition: origin.clone(),
      direction: dir.clone(),
      speed: FIRE_ARROW_SPEED,
      distanceTraveled: 0,
      maxRange: 58,
      damage,
      blastRadius,
      supercharged,
      thermobaric,
      visual,
    });

    ctx.setPlayerPose('fire_release');
    ctx.triggerPlayerRecoil(0.32 + overcharge * 0.3);
    ctx.addTrauma(0.28 + overcharge * 0.25);
    ctx.audio.playDismantle(0.62);
  }

  private detonateFireArrow(arrow: ActiveFireArrow, hitPos: THREE.Vector3, ctx: TechniqueContext): void {
    const isThermobaric = arrow.thermobaric || (this.domainActive && this.domainDustLevel >= 25);
    const blastCenter = isThermobaric ? this.domainCenter.clone() : hitPos;

    if (isThermobaric) {
      this.domainDustLevel = 0;
      ctx.vfx.updateDomainDustCloud?.(false, this.domainCenter, DOMAIN_RADIUS, 0);
      ctx.vfx.spawnThermobaricDetonation?.(blastCenter, DOMAIN_RADIUS);
      ctx.vfx.triggerChantBanner(1, '竈・開 — THERMOBARIC FURNACE DETONATION!');
      globalThis.setTimeout(() => ctx.vfx.triggerChantBanner(0), 2100);
      if (ctx.audio.playThermobaricDetonation) {
        ctx.audio.playThermobaricDetonation();
      } else {
        ctx.audio.playFireExplosion(true);
      }
      ctx.triggerHitStop(0.11);
      ctx.addTrauma(1.0);
      ctx.vfx.triggerImpactFlash(0.28, 'crimson');
    } else {
      ctx.vfx.spawnFireExplosion(hitPos, arrow.blastRadius, arrow.supercharged);
      ctx.audio.playFireExplosion(arrow.supercharged);
      ctx.triggerHitStop(arrow.supercharged ? 0.08 : 0.05);
      ctx.addTrauma(arrow.supercharged ? 0.72 : 0.48);
      ctx.vfx.triggerImpactFlash(arrow.supercharged ? 0.18 : 0.11, 'crimson');
    }

    const effectiveRadius = isThermobaric ? DOMAIN_RADIUS + 4 : arrow.blastRadius;
    for (const target of ctx.targets) {
      if (!target.isAlive) continue;
      const dist = distToTargetSurface(blastCenter, target);
      if (dist > effectiveRadius) continue;

      const falloff = isThermobaric ? 1 : 1 - Math.min(0.45, (dist / effectiveRadius) * 0.45);
      // Thermobaric Furnace obliterates every intact building inside Malevolent Shrine into floor rubble!
      const dmg = isThermobaric && target.isPillar
        ? Math.max(arrow.damage, target.maxHp * 2)
        : Math.round(arrow.damage * falloff);
      const outDir = target.position.clone().sub(blastCenter).normalize();
      target.applyKnockback?.(outDir, isThermobaric ? 28 : arrow.supercharged ? 20 : 13);
      const res = target.takeDamage(dmg, 'fire_arrow', blastCenter, 0);
      const popPos = new THREE.Vector3(
        target.position.x,
        target.position.y + target.height * 0.65,
        target.position.z,
      );
      ctx.vfx.spawnDamagePopup(
        popPos,
        res.adapted
          ? `${res.dealt} ADAPT ${res.adaptationPct}%`
          : isThermobaric
            ? `${res.dealt} 竈・開 THERMOBARIC!`
            : arrow.supercharged
              ? `${res.dealt} MAX FURNACE!`
              : `${res.dealt} 🔥`,
        res.adapted ? 'resist' : 'fire',
      );
      if (!target.isPillar) {
        this.addDomainMeter(res.killed ? 14 : 6, ctx.vows.domainGainMult);
        this.addWorldSlashCharge(res.killed ? 15 : 7, ctx.vows.worldChargeGainMult);
        ctx.registerComboHit(res.killed);
      }
      if (res.killed) {
        ctx.vfx.spawnDicedShatter(target, Boolean(target.isPillar), isThermobaric ? 1.4 : 1.1);
        if (ctx.vows.healOnKill > 0 && !target.isPillar) ctx.healPlayer(ctx.vows.healOnKill);
      }
    }
  }

  private executeWorldSlash(ctx: TechniqueContext): void {
    const overcharge = this.worldOvercharge;
    this.worldChanting = false;
    this.worldChantTimer = 0;
    this.worldOvercharge = 0;
    this.lastChantStage = 0;
    ctx.vfx.triggerChantBanner(0);
    ctx.vfx.updateWorldSlashTelegraph(false, this.worldOrigin, this.worldDir, 0);

    const origin = this.worldOrigin.clone();
    const dir = this.worldDir.clone().normalize();
    const width = WORLD_SLASH_WIDTH * (1 + overcharge * 0.75);
    const length = WORLD_SLASH_LENGTH * (1 + overcharge * 0.35);
    const end = origin.clone().addScaledVector(dir, length);
    const dmg = Math.round(WORLD_SLASH_DAMAGE * (1 + overcharge * 1.1) * this.damageMultiplier(ctx));

    ctx.setPlayerPose('world_release');
    ctx.triggerPlayerRecoil(0.45 + overcharge * 0.25);
    ctx.vfx.spawnWorldSlashWave(origin, dir, width, length);
    ctx.vfx.triggerImpactFlash(0.24, 'world');
    ctx.audio.playWorldSlash();
    ctx.triggerHitStop(0.085);
    ctx.addTrauma(0.85);

    const halfWidth = width * 0.5;
    for (const target of ctx.targets) {
      if (!target.isAlive) continue;
      const hitPoint = segmentHitsCylinder(origin, end, target, halfWidth);
      if (!hitPoint) continue;

      target.applyKnockback?.(dir, 18 + overcharge * 10);
      const res = target.takeDamage(dmg, 'world_slash', hitPoint, 0);
      ctx.vfx.spawnHitSparks(hitPoint, 0xffffff, 18);
      ctx.vfx.spawnDamagePopup(
        hitPoint,
        overcharge >= 0.6 ? `${res.dealt} MAX WORLD CUT!` : `${res.dealt} WORLD CUT!`,
        'world',
      );
      if (!target.isPillar) {
        this.addDomainMeter(res.killed ? 16 : 9, ctx.vows.domainGainMult);
        ctx.registerComboHit(res.killed);
      }
      if (res.killed) {
        ctx.vfx.spawnDicedShatter(target, Boolean(target.isPillar), 1.35);
        ctx.refundCe(15);
        if (ctx.vows.healOnKill > 0 && !target.isPillar) ctx.healPlayer(ctx.vows.healOnKill);
      }
    }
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
        (!ctx.isInfiniteArena &&
          (Math.abs(s.position.x) > boundary || Math.abs(s.position.z) > boundary));

      if (!expired) {
        for (const target of ctx.targets) {
          if (!target.isAlive || s.hitIds.has(target.id)) continue;
          const hitPoint = segmentHitsCylinder(s.prevPosition, s.position, target, s.radius);
          if (!hitPoint) continue;

          s.hitIds.add(target.id);
          const result = target.takeDamage(s.damage, 'dismantle', hitPoint, s.rollAngle);
          const normal = s.direction.clone().negate();

          if (result.adapted) {
            ctx.audio.playArmorResist();
            ctx.vfx.spawnHitSparks(hitPoint, 0xdfb15b, 7);
            ctx.vfx.spawnDamagePopup(hitPoint, `${result.dealt} ADAPT ${result.adaptationPct}%`, 'resist');
          } else if (result.resisted) {
            ctx.audio.playArmorResist();
            ctx.vfx.spawnHitSparks(hitPoint, 0xdfb15b, 7);
            ctx.vfx.spawnDamagePopup(hitPoint, `${result.dealt} ARMOR`, 'resist');
          } else {
            ctx.vfx.spawnHitSparks(hitPoint, 0xff2647, 10);
            ctx.vfx.spawnDamagePopup(hitPoint, `${result.dealt}`, 'dismantle');
          }

          ctx.vfx.spawnSlashScar(hitPoint, normal, s.rollAngle, 1.55);

          if (!target.isPillar) {
            this.addDomainMeter(result.killed ? 11 : 3.5, ctx.vows.domainGainMult);
            this.addFurnaceHeat(result.killed ? 14 : 7.5, ctx.vows.furnaceGainMult);
            this.addWorldSlashCharge(result.killed ? 10 : 4, ctx.vows.worldChargeGainMult);
            ctx.registerComboHit(result.killed);
          }

          if (result.killed) {
            ctx.vfx.spawnDicedShatter(target, Boolean(target.isPillar), 0.75);
            ctx.addTrauma(0.24);
            ctx.refundCe(10);
            if (ctx.vows.healOnKill > 0 && !target.isPillar) ctx.healPlayer(ctx.vows.healOnKill);
          }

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

  private updateFireArrows(dt: number, ctx: TechniqueContext): void {
    const boundary = ctx.arenaHalfSize + 1.5;
    for (let i = this.fireArrows.length - 1; i >= 0; i--) {
      const a = this.fireArrows[i];
      a.prevPosition.copy(a.position);
      const step = a.speed * dt;
      a.position.addScaledVector(a.direction, step);
      a.distanceTraveled += step;
      a.visual.update(a.position, a.direction);

      let hitPos: THREE.Vector3 | null = null;
      for (const target of ctx.targets) {
        if (!target.isAlive) continue;
        const hit = segmentHitsCylinder(a.prevPosition, a.position, target, 0.85);
        if (hit) {
          hitPos = hit;
          break;
        }
      }

      if (
        !hitPos &&
        (a.position.y <= 0.25 ||
          a.distanceTraveled >= a.maxRange ||
          (a.thermobaric && a.distanceTraveled >= 10) ||
          (!ctx.isInfiniteArena &&
            (Math.abs(a.position.x) > boundary || Math.abs(a.position.z) > boundary)))
      ) {
        hitPos = a.position.clone();
        hitPos.y = Math.max(0.2, hitPos.y);
      }

      if (hitPos) {
        this.detonateFireArrow(a, hitPos, ctx);
        a.visual.remove();
        this.fireArrows.splice(i, 1);
      }
    }
  }

  private refreshCandidate(ctx: TechniqueContext): void {
    let best: CombatTarget | null = null;
    let bestScore = -Infinity;
    const reach = CLEAVE_RANGE + ctx.vows.cleaveRangeBonus;

    const fwd = new THREE.Vector3(ctx.cameraForward.x, 0, ctx.cameraForward.z);
    if (fwd.lengthSq() < 0.0001) fwd.set(ctx.playerForward.x, 0, ctx.playerForward.z);
    fwd.normalize();

    for (const target of ctx.targets) {
      if (!target.isAlive) continue;
      const surfaceDist = distToTargetSurface(ctx.playerPos, target);
      if (surfaceDist > reach) continue;

      const toTarget = new THREE.Vector3(
        target.position.x - ctx.playerPos.x,
        0,
        target.position.z - ctx.playerPos.z,
      );
      const len = toTarget.length();
      const dot = len > 0.001 ? toTarget.divideScalar(len).dot(fwd) : 1;
      if (dot < CLEAVE_CONE_COS && surfaceDist > 1.8) continue;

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
    this.cleaveInSweetSpot = false;
    target.setPinned?.(true);
    ctx.setPlayerPose('cleave_hold');
    ctx.audio.startCleaveHold();
    ctx.addTrauma(0.14);
    ctx.vfx.updateCleaveGrid(true, target, this.cleaveProgress, ctx.castOrigin, false);
  }

  private detonateCleave(ctx: TechniqueContext, isBlackFlash: boolean): void {
    const target = this.activeCleaveTarget;
    if (!target) return;

    this.nextStrikeBlackFlash = false;
    const progress = this.cleaveProgress;
    const baseDmg = computeAdaptiveCleaveDamage(target.maxHp, target.armor, progress);
    const rawDamage = Math.round(baseDmg * this.damageMultiplier(ctx) * (isBlackFlash ? 2.5 : 1.0));
    const hitPoint = new THREE.Vector3(
      target.position.x,
      target.position.y + target.height * 0.56,
      target.position.z,
    );

    const result = target.takeDamage(rawDamage, 'cleave', hitPoint, 0);
    target.setPinned?.(false);

    ctx.audio.stopCleaveHold();
    ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin, false);

    if (isBlackFlash) {
      this.zoneTimer = Math.max(this.zoneTimer, 10 + ctx.vows.zoneDurationBonus);
      ctx.refundCe(ctx.maxCursedEnergy);
      this.addDomainMeter(32, ctx.vows.domainGainMult);
      this.addWorldSlashCharge(32, ctx.vows.worldChargeGainMult);
      this.addFurnaceHeat(40, ctx.vows.furnaceGainMult);
      ctx.audio.playBlackFlash();
      ctx.vfx.spawnBlackFlash(hitPoint);
      ctx.vfx.spawnDamagePopup(hitPoint, `黒閃 ${result.dealt}!`, 'black_flash');
      ctx.triggerHitStop(0.1);
      ctx.vfx.triggerImpactFlash(0.22, 'black_flash');
      ctx.addTrauma(0.75);
    } else {
      ctx.audio.playCleaveDetonate(progress);
      ctx.vfx.spawnHitSparks(hitPoint, 0xff2647, 18 + Math.round(progress * 14));
      ctx.vfx.spawnDamagePopup(
        hitPoint,
        result.adapted
          ? `${result.dealt} ADAPT ${result.adaptationPct}%`
          : progress >= 0.85
            ? `${result.dealt} CLEAVE!`
            : `${result.dealt}`,
        result.adapted ? 'resist' : 'cleave',
      );
      ctx.triggerHitStop(progress >= 0.55 ? 0.065 : 0.035);
      if (progress >= 0.55) ctx.vfx.triggerImpactFlash(0.14, 'crimson');
      ctx.addTrauma(0.32 + progress * 0.34);
    }

    ctx.vfx.spawnDicedShatter(target, Boolean(target.isPillar), 0.75 + progress * 0.75);

    if (!target.isPillar) {
      if (!isBlackFlash) {
        this.addDomainMeter(12 + progress * 14, ctx.vows.domainGainMult);
        this.addFurnaceHeat(22 + progress * 14, ctx.vows.furnaceGainMult);
        this.addWorldSlashCharge(14 + progress * 12, ctx.vows.worldChargeGainMult);
      }
      ctx.registerComboHit(result.killed);
    }

    if (result.killed) {
      ctx.refundCe(15);
      if (ctx.vows.healOnKill > 0 && !target.isPillar) ctx.healPlayer(ctx.vows.healOnKill);
    }

    this.activeCleaveTarget = null;
    this.cleaveProgress = 0;
    this.cleavePeakTimer = 0;
    this.cleaveInSweetSpot = false;
    ctx.setPlayerPose('idle');
  }

  private cancelCleave(ctx: TechniqueContext): void {
    if (this.activeCleaveTarget) this.activeCleaveTarget.setPinned?.(false);
    this.activeCleaveTarget = null;
    this.cleaveProgress = 0;
    this.cleavePeakTimer = 0;
    this.cleaveInSweetSpot = false;
    ctx.audio.stopCleaveHold();
    ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin, false);
    ctx.setPlayerPose('idle');
  }

  private updateDomain(dt: number, ctx: TechniqueContext): void {
    if (!this.domainActive) {
      ctx.vfx.updateDomainVisuals(false, 0, this.domainTotalDuration);
      ctx.vfx.updateDomainDustCloud?.(false, this.domainCenter, DOMAIN_RADIUS, 0);
      return;
    }

    this.domainRemaining -= dt;
    this.domainTickTimer -= dt;
    this.domainVisualTimer -= dt;

    // Malevolent Shrine continuously pulverizes surroundings into explosive cursed dust
    this.domainDustLevel = Math.min(100, this.domainDustLevel + 18 * dt);
    // Rapidly prime Furnace (開) inside the Domain so the player can trigger the thermobaric bomb!
    this.addFurnaceHeat(26 * dt, ctx.vows.furnaceGainMult);

    ctx.vfx.updateDomainVisuals(true, Math.max(0, this.domainRemaining), this.domainTotalDuration);
    ctx.vfx.updateDomainDustCloud?.(true, this.domainCenter, DOMAIN_RADIUS, this.domainDustLevel / 100);

    if (this.domainVisualTimer <= 0) {
      this.domainVisualTimer = 0.065;
      ctx.vfx.spawnDomainRandomSlash(this.domainCenter, DOMAIN_RADIUS);
    }

    if (this.domainTickTimer <= 0) {
      this.domainTickTimer = DOMAIN_TICK_INTERVAL;
      let slashed = 0;
      const tickDmg = Math.round(DOMAIN_TICK_DAMAGE * this.damageMultiplier(ctx));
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
        const res = target.takeDamage(tickDmg, 'domain', hitPos, Math.random() * Math.PI);
        ctx.vfx.spawnDomainRandomSlash(this.domainCenter, DOMAIN_RADIUS, hitPos);
        ctx.vfx.spawnDamagePopup(hitPos, `${res.dealt}`, 'domain');
        this.domainDustLevel = Math.min(100, this.domainDustLevel + (target.isPillar ? 9 : 6));
        if (!target.isPillar) {
          this.addFurnaceHeat(4.5, ctx.vows.furnaceGainMult);
          ctx.registerComboHit(res.killed);
        }
        if (res.killed) {
          if (target.isPillar) this.domainDustLevel = Math.min(100, this.domainDustLevel + 16);
          ctx.vfx.spawnDicedShatter(target, Boolean(target.isPillar), 0.9);
          ctx.addTrauma(0.18);
          if (ctx.vows.healOnKill > 0 && !target.isPillar) ctx.healPlayer(ctx.vows.healOnKill);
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
      this.domainDustLevel = 0;
      // Non-spammable Domain Expansion: enter 18s CT Burnout before Domain can charge again
      this.domainBurnoutRemaining = DOMAIN_BURNOUT_DURATION;
      ctx.vfx.triggerDomainBanner(false);
      ctx.vfx.updateDomainVisuals(false, 0, this.domainTotalDuration);
      ctx.vfx.updateDomainDustCloud?.(false, this.domainCenter, DOMAIN_RADIUS, 0);
      ctx.audio.stopDomainAmbience();
    }
  }

  public getHudState(): TechniqueHudState {
    const t = this.activeCleaveTarget ?? this.candidateTarget;
    return {
      techniqueId: this.id,
      techniqueName: this.name,
      kanji: this.kanji,
      meta: this.meta,
      cleaveInRange: Boolean(t && t.isAlive),
      cleaveTargetName: t?.name ?? '',
      cleaveTargetArmor: t?.armor ?? 0,
      cleaveTargetIsPillar: Boolean(t?.isPillar),
      cleaveHolding: Boolean(this.activeCleaveTarget),
      cleaveProgress: this.cleaveProgress,
      cleaveInSweetSpot: this.cleaveInSweetSpot,
      furnaceMeter: this.furnaceMeter,
      fireArrowReady: this.furnaceMeter >= FIRE_ARROW_MIN_HEAT,
      fireArrowCharging: this.fireCharging,
      fireArrowCharge: this.fireOvercharge,
      worldSlashMeter: this.worldSlashMeter,
      worldSlashReady: this.worldSlashMeter >= 100 && !this.worldChanting,
      worldSlashChanting: this.worldChanting,
      special2Charge: this.worldOvercharge,
      chantStage: this.lastChantStage,
      stockpileCount: 0,
      zoneTimer: this.zoneTimer,
      domainMeter: this.domainMeter,
      domainReady: this.domainMeter >= 100 && this.domainBurnoutRemaining <= 0,
      domainActive: this.domainActive,
      domainTimeRemaining: this.domainRemaining,
      domainBurnoutRemaining: this.domainBurnoutRemaining,
      domainDustLevel: this.domainDustLevel,
      thermobaricReady: this.domainActive && this.domainDustLevel >= 25 && this.furnaceMeter >= FIRE_ARROW_MIN_HEAT,
      dismantleCooldownRatio: Math.max(0, this.dismantleCooldown / DISMANTLE_COOLDOWN),
    };
  }

  public reset(): void {
    for (const s of this.slashes) s.visual.remove();
    this.slashes.length = 0;
    for (const a of this.fireArrows) a.visual.remove();
    this.fireArrows.length = 0;
    this.dismantleCooldown = 0;
    this.slashIndex = 0;
    this.primaryHeld = false;
    this.secondaryHeld = false;
    if (this.activeCleaveTarget) this.activeCleaveTarget.setPinned?.(false);
    this.candidateTarget = null;
    this.activeCleaveTarget = null;
    this.cleaveProgress = 0;
    this.cleavePeakTimer = 0;
    this.cleaveInSweetSpot = false;
    this.furnaceMeter = 0;
    this.fireCharging = false;
    this.fireOvercharge = 0;
    this.worldSlashMeter = 0;
    this.worldHeld = false;
    this.worldChanting = false;
    this.worldChantTimer = 0;
    this.worldOvercharge = 0;
    this.lastChantStage = 0;
    this.zoneTimer = 0;
    this.nextStrikeBlackFlash = false;
    this.domainMeter = 0;
    this.domainActive = false;
    this.domainRemaining = 0;
    this.domainBurnoutRemaining = 0;
    this.domainDustLevel = 0;
    this.domainTickTimer = 0;
    this.domainVisualTimer = 0;
  }
}
