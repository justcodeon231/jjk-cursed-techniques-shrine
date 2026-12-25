import * as THREE from 'three';
import type {
  CombatTarget,
  CursedTechnique,
  SorcererAbilityMeta,
  TechniqueContext,
  TechniqueHudState,
} from './CursedTechnique';
import {
  CLEAVE_CONE_COS,
  CLEAVE_RANGE,
  DOMAIN_BURNOUT_DURATION,
  DOMAIN_RADIUS,
  computeAdaptiveCleaveDamage,
  distToTargetSurface,
  segmentHitsCylinder,
} from './ShrineTechnique';

interface DelayedImpact {
  target: CombatTarget;
  timer: number;
  damage: number;
  dir: THREE.Vector3;
}

export const YUJI_META: SorcererAbilityMeta = {
  sorcererId: 'yuji',
  sorcererName: 'Modulo Yuji',
  techniqueName: 'Soul & Blood',
  kanji: '≡ 虎杖',
  primary: { kanji: '拳', label: 'FIST', accentHex: '#ff2647' },
  secondary: { kanji: '剪', label: 'SOUL CUT', accentHex: '#f2ede4' },
  special1: { kanji: '血', label: 'BLOOD', accentHex: '#b91c1c' },
  special2: { kanji: '黒', label: 'B.FLASH', accentHex: '#ff1e42' },
  domain: { kanji: '領域', label: 'HOMETOWN', accentHex: '#dfb15b' },
};

/**
 * Prime / Adult Yuji Itadori from Jujutsu Kaisen Modulo (white parka):
 * - Divergent Fist (拳): Fast shockwave punches with delayed second cursed impact + knockback
 * - Soul Cleave (剪): Touch & hold dotted scissor-seam cut + wider Black Flash sweet spot (80–99%)
 * - Piercing Blood (血): Hold-to-Overcharge supersonic crimson beam draining CE for wider/stronger output
 * - Black Flash At Will (黒): Hold-to-Overcharge lunge delivering guaranteed 2.5x Black Flash + RCT heal
 * - Hometown Domain (領域): Golden sanctuary raining sure-hit soul dismantles + continuous RCT healing
 */
export class ModuloYujiTechnique implements CursedTechnique {
  public readonly id = 'yuji' as const;
  public readonly name = 'Soul & Blood';
  public readonly kanji = '≡ 虎杖';
  public readonly accentColor = 0xff2647;
  public readonly meta = YUJI_META;

  private readonly delayedImpacts: DelayedImpact[] = [];
  private punchCooldown = 0;
  private punchIndex = 0;
  private primaryHeld = false;
  private secondaryHeld = false;

  private candidateTarget: CombatTarget | null = null;
  private activeCleaveTarget: CombatTarget | null = null;
  private cleaveProgress = 0;
  private cleaveInSweetSpot = false;

  public bloodMeter = 0;
  private bloodCharging = false;
  private bloodOvercharge = 0;

  public blackFlashMeter = 0;
  private bfCharging = false;
  private bfOvercharge = 0;

  public zoneTimer = 0;
  public domainMeter = 0;
  private domainActive = false;
  private domainRemaining = 0;
  public domainBurnoutRemaining = 0;
  private domainTickTimer = 0;
  private readonly domainCenter = new THREE.Vector3();

  public setMaxPower(): void {
    this.domainBurnoutRemaining = 0;
    this.domainMeter = 100;
    this.bloodMeter = 100;
    this.blackFlashMeter = 100;
  }

  public addBonusHeat(amount: number): void {
    this.bloodMeter = Math.min(100, this.bloodMeter + amount);
  }

  public triggerPerfectDodgeZone(ctx: TechniqueContext): void {
    this.zoneTimer = Math.max(this.zoneTimer, 12 + ctx.vows.zoneDurationBonus);
    this.blackFlashMeter = Math.min(100, this.blackFlashMeter + 35);
    ctx.refundCe(35);
    ctx.healPlayer(12);
    ctx.vfx.spawnBlackFlash(ctx.playerPos.clone().add(new THREE.Vector3(0, 1.2, 0)));
    ctx.audio.playBlackFlash();
  }

  private dmgMult(ctx: TechniqueContext): number {
    return ctx.vows.allDamageMult * (this.zoneTimer > 0 ? 1.2 : 1.0);
  }

  public onPrimaryStart(ctx: TechniqueContext): void {
    this.primaryHeld = true;
    if (!this.activeCleaveTarget && !this.bloodCharging && !this.bfCharging && this.punchCooldown <= 0) {
      this.fireDivergentFist(ctx);
    }
  }

  public onPrimaryEnd(): void {
    this.primaryHeld = false;
  }

  public onSecondaryStart(ctx: TechniqueContext): void {
    this.secondaryHeld = true;
    this.refreshCandidate(ctx);
    if (!this.activeCleaveTarget && this.candidateTarget) {
      this.activeCleaveTarget = this.candidateTarget;
      this.cleaveProgress = 0.08;
      this.candidateTarget.setPinned?.(true);
      ctx.audio.startCleaveHold();
      ctx.setPlayerPose('cleave_hold');
    }
  }

  public onSecondaryEnd(ctx: TechniqueContext): void {
    this.secondaryHeld = false;
    if (this.activeCleaveTarget) {
      if (this.cleaveProgress >= 0.16) {
        this.detonateSoulCleave(ctx, this.cleaveInSweetSpot);
      } else {
        this.cancelCleave(ctx);
      }
    }
  }

  public onFireArrowStart(ctx: TechniqueContext): void {
    if (this.bloodMeter < 50 || this.bloodCharging || this.bfCharging) return;
    if (this.activeCleaveTarget) this.cancelCleave(ctx);
    this.bloodCharging = true;
    this.bloodOvercharge = 0;
    ctx.setPlayerPose('fire_charge');
    ctx.audio.playFireCharge();
  }

  public onFireArrowEnd(ctx: TechniqueContext): void {
    if (!this.bloodCharging) return;
    this.firePiercingBlood(ctx);
  }

  public onWorldSlashStart(ctx: TechniqueContext): void {
    if (this.blackFlashMeter < 100 || this.bfCharging) return;
    if (this.activeCleaveTarget) this.cancelCleave(ctx);
    this.bfCharging = true;
    this.bfOvercharge = 0;
    ctx.setPlayerPose('world_chant');
    ctx.audio.playChantBeat(2);
  }

  public onWorldSlashEnd(ctx: TechniqueContext): void {
    if (!this.bfCharging) return;
    this.executeBlackFlashAtWill(ctx);
  }

  public onDomainActivate(ctx: TechniqueContext): boolean {
    if (this.domainActive || this.domainBurnoutRemaining > 0 || this.domainMeter < 100) return false;
    this.domainMeter = 0;
    this.domainActive = true;
    this.domainRemaining = Math.max(5, 9.5 + ctx.vows.domainDurationDelta);
    this.domainTickTimer = 0.15;
    this.domainCenter.copy(ctx.playerPos);
    ctx.setPlayerPose('domain');
    ctx.triggerHitStop(0.085);
    ctx.addTrauma(0.6);
    ctx.vfx.triggerImpactFlash(0.2, 'crimson');
    ctx.vfx.triggerDomainBanner(true, '領域展開 ・ 故郷', 'DOMAIN EXPANSION: HOMETOWN SANCTUARY');
    ctx.vfx.spawnDomainMonument(this.domainCenter, DOMAIN_RADIUS, 0xdfb15b);
    ctx.audio.playDomainExpansion();
    return true;
  }

  public update(dt: number, ctx: TechniqueContext): void {
    this.punchCooldown = Math.max(0, this.punchCooldown - dt);
    this.zoneTimer = Math.max(0, this.zoneTimer - dt);
    this.domainBurnoutRemaining = Math.max(0, this.domainBurnoutRemaining - dt);
    this.refreshCandidate(ctx);

    // Delayed Divergent Fist second cursed impact
    for (let i = this.delayedImpacts.length - 1; i >= 0; i--) {
      const imp = this.delayedImpacts[i];
      imp.timer -= dt;
      if (imp.timer <= 0) {
        if (imp.target.isAlive) {
          const hitPos = imp.target.position.clone().add(new THREE.Vector3(0, imp.target.height * 0.55, 0));
          imp.target.applyKnockback?.(imp.dir, 14);
          const res = imp.target.takeDamage(imp.damage, 'cleave', hitPos);
          ctx.vfx.spawnHitSparks(hitPos, 0x38bdf8, 12);
          ctx.vfx.spawnDamagePopup(hitPos, `${res.dealt} 逕庭拳!`, 'cleave');
          if (res.killed) {
            ctx.vfx.spawnDicedShatter(imp.target, Boolean(imp.target.isPillar), 0.9);
            ctx.registerComboHit(true);
            if (ctx.vows.healOnKill > 0 && !imp.target.isPillar) ctx.healPlayer(ctx.vows.healOnKill);
          }
        }
        this.delayedImpacts.splice(i, 1);
      }
    }

    if (this.secondaryHeld && !this.activeCleaveTarget && this.candidateTarget) {
      this.activeCleaveTarget = this.candidateTarget;
      this.cleaveProgress = 0.08;
      this.candidateTarget.setPinned?.(true);
      ctx.audio.startCleaveHold();
    }

    if (this.activeCleaveTarget) {
      const t = this.activeCleaveTarget;
      if (!t.isAlive || distToTargetSurface(ctx.playerPos, t) > CLEAVE_RANGE + 2.2) {
        this.cancelCleave(ctx);
      } else {
        ctx.setPlayerPose('cleave_hold');
        ctx.snapPlayerToward(t.position, t.radius + 1.4, dt);
        if (!ctx.infiniteCe) ctx.consumeCe(14 * dt);
        this.cleaveProgress = Math.min(1, this.cleaveProgress + dt / 0.72);
        this.cleaveInSweetSpot = this.cleaveProgress >= 0.8 && this.cleaveProgress < 1.0;
        ctx.audio.updateCleaveHold(this.cleaveProgress, dt);
        ctx.vfx.updateCleaveGrid(true, t, this.cleaveProgress, ctx.castOrigin, this.cleaveInSweetSpot, 0xf2ede4);
        if (this.cleaveProgress >= 1) this.detonateSoulCleave(ctx, false);
      }
    } else {
      this.cleaveInSweetSpot = false;
      ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin, false);
    }

    // Hold-to-Overcharge Piercing Blood (manual release only — never auto-fires!)
    if (this.bloodCharging) {
      ctx.setPlayerPose('fire_charge');
      if (this.bloodOvercharge < 1 && (ctx.infiniteCe || ctx.consumeCe(26 * dt))) {
        this.bloodOvercharge = Math.min(1, this.bloodOvercharge + dt / 1.4);
      }
      ctx.addTrauma(0.05 * dt + this.bloodOvercharge * 0.06 * dt);
    }

    // Hold-to-Overcharge Black Flash At Will (manual release only — never auto-fires!)
    if (this.bfCharging) {
      ctx.setPlayerPose('world_chant');
      if (this.bfOvercharge < 1 && (ctx.infiniteCe || ctx.consumeCe(28 * dt))) {
        this.bfOvercharge = Math.min(1, this.bfOvercharge + dt / 1.2);
      }
      ctx.addTrauma(0.06 * dt + this.bfOvercharge * 0.08 * dt);
    }

    if (this.primaryHeld && !this.activeCleaveTarget && !this.bloodCharging && !this.bfCharging && this.punchCooldown <= 0) {
      this.fireDivergentFist(ctx);
    }

    if (this.domainActive) {
      this.domainRemaining -= dt;
      this.domainTickTimer -= dt;
      ctx.healPlayer(8 * dt); // RCT healing inside Hometown Domain
      ctx.vfx.updateDomainVisuals(true, Math.max(0, this.domainRemaining), 9.5, 0x2b1d0c);
      if (this.domainTickTimer <= 0) {
        this.domainTickTimer = 0.22;
        for (const t of ctx.targets) {
          if (!t.isAlive || distToTargetSurface(this.domainCenter, t) > DOMAIN_RADIUS) continue;
          const pos = t.position.clone().add(new THREE.Vector3(0, t.height * 0.5, 0));
          const res = t.takeDamage(Math.round(58 * this.dmgMult(ctx)), 'domain', pos);
          ctx.vfx.spawnDomainRandomSlash(this.domainCenter, DOMAIN_RADIUS, pos, 0xdfb15b);
          ctx.vfx.spawnDamagePopup(pos, `${res.dealt}`, 'domain');
          if (!t.isPillar) ctx.registerComboHit(res.killed);
          if (res.killed) ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 0.9);
        }
      }
      if (this.domainRemaining <= 0) {
        this.domainActive = false;
        this.domainBurnoutRemaining = DOMAIN_BURNOUT_DURATION;
        ctx.vfx.triggerDomainBanner(false);
        ctx.audio.stopDomainAmbience();
      }
    }
  }

  private fireDivergentFist(ctx: TechniqueContext): void {
    if (!ctx.consumeCe(4)) return;
    this.punchCooldown = 0.22;
    this.punchIndex++;
    const dir = ctx.aimDirection.clone().normalize();
    const reachEnd = ctx.castOrigin.clone().addScaledVector(dir, 9.5);
    ctx.vfx.spawnEnergyBeam(ctx.castOrigin, dir, 7.5, 0.55, 0x38bdf8, 0xff2647, 0.14);
    ctx.audio.playDismantle(0.85 + Math.random() * 0.15);
    ctx.setPlayerPose(this.punchIndex % 2 === 0 ? 'slash_left' : 'slash_right');

    for (const t of ctx.targets) {
      if (!t.isAlive) continue;
      const hit = segmentHitsCylinder(ctx.castOrigin, reachEnd, t, 1.15);
      if (!hit) continue;
      const dmg = Math.round(32 * this.dmgMult(ctx));
      const res = t.takeDamage(dmg, 'dismantle', hit);
      ctx.vfx.spawnHitSparks(hit, 0xff2647, 8);
      ctx.vfx.spawnDamagePopup(hit, `${res.dealt}`, 'dismantle');
      if (!t.isPillar) {
        this.bloodMeter = Math.min(100, this.bloodMeter + 10 * ctx.vows.furnaceGainMult);
        this.blackFlashMeter = Math.min(100, this.blackFlashMeter + 9 * ctx.vows.worldChargeGainMult);
        if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
          this.domainMeter = Math.min(100, this.domainMeter + 4 * ctx.vows.domainGainMult);
        }
        ctx.registerComboHit(res.killed);
      }
      // Schedule delayed Divergent Fist second impact!
      if (t.isAlive) {
        this.delayedImpacts.push({ target: t, timer: 0.22, damage: Math.round(24 * this.dmgMult(ctx)), dir });
      }
      break;
    }
  }

  private firePiercingBlood(ctx: TechniqueContext): void {
    const oc = this.bloodOvercharge;
    this.bloodMeter = 0;
    this.bloodCharging = false;
    this.bloodOvercharge = 0;

    const dir = ctx.aimDirection.clone().normalize();
    const length = 42 + oc * 18;
    const width = 0.65 + oc * 0.85;
    const dmg = Math.round(145 * (1 + oc * 1.25) * this.dmgMult(ctx));

    ctx.setPlayerPose('fire_release');
    ctx.triggerPlayerRecoil(0.28 + oc * 0.28);
    ctx.vfx.spawnEnergyBeam(ctx.castOrigin, dir, length, width, 0xdc143c, 0xffffff, 0.32);
    ctx.audio.playWorldSlash();
    ctx.addTrauma(0.35 + oc * 0.3);

    const end = ctx.castOrigin.clone().addScaledVector(dir, length);
    for (const t of ctx.targets) {
      if (!t.isAlive) continue;
      const hit = segmentHitsCylinder(ctx.castOrigin, end, t, width * 0.85);
      if (!hit) continue;
      t.applyKnockback?.(dir, 14 + oc * 8);
      const res = t.takeDamage(dmg, 'fire_arrow', hit);
      ctx.vfx.spawnDamagePopup(hit, oc >= 0.6 ? `${res.dealt} MAX 穿血!` : `${res.dealt} 穿血`, 'fire');
      if (!t.isPillar) {
        this.blackFlashMeter = Math.min(100, this.blackFlashMeter + 16);
        if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
          this.domainMeter = Math.min(100, this.domainMeter + 8);
        }
        ctx.registerComboHit(res.killed);
      }
      if (res.killed) ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 1.0);
    }
  }

  private executeBlackFlashAtWill(ctx: TechniqueContext): void {
    const oc = this.bfOvercharge;
    this.blackFlashMeter = 0;
    this.bfCharging = false;
    this.bfOvercharge = 0;

    const dir = ctx.aimDirection.clone().normalize();
    const dmg = Math.round(360 * (1 + oc * 1.15) * this.dmgMult(ctx));
    this.zoneTimer = Math.max(this.zoneTimer, 12 + ctx.vows.zoneDurationBonus);
    ctx.healPlayer(25 + Math.round(oc * 15)); // RCT self-heal!
    ctx.refundCe(40);
    ctx.setPlayerPose('world_release');
    ctx.triggerPlayerRecoil(0.4);
    ctx.triggerHitStop(0.1);
    ctx.vfx.triggerImpactFlash(0.24, 'black_flash');
    ctx.audio.playBlackFlash();
    ctx.addTrauma(0.8);

    const center = ctx.playerPos.clone().addScaledVector(dir, 4.5);
    ctx.vfx.spawnBlackFlash(center.clone().add(new THREE.Vector3(0, 1.2, 0)));
    ctx.vfx.spawnShockwaveRing(center, 7.5 + oc * 4.5, 0xff1e42);

    const blastR = 7.5 + oc * 4.5;
    for (const t of ctx.targets) {
      if (!t.isAlive || distToTargetSurface(center, t) > blastR) continue;
      const hitPos = t.position.clone().add(new THREE.Vector3(0, t.height * 0.55, 0));
      t.applyKnockback?.(dir, 22 + oc * 10);
      const res = t.takeDamage(dmg, 'world_slash', hitPos); // Bypasses armor & adaptation!
      ctx.vfx.spawnDamagePopup(hitPos, `黒閃 ${res.dealt}!`, 'black_flash');
      if (!t.isPillar) {
        if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
          this.domainMeter = Math.min(100, this.domainMeter + 18);
        }
        ctx.registerComboHit(res.killed);
      }
      if (res.killed) ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 1.3);
    }
  }

  private detonateSoulCleave(ctx: TechniqueContext, isBlackFlash: boolean): void {
    const t = this.activeCleaveTarget;
    if (!t) return;
    const dmg = Math.round(
      computeAdaptiveCleaveDamage(t.maxHp, t.armor, this.cleaveProgress) *
        this.dmgMult(ctx) *
        (isBlackFlash ? 2.5 : 1),
    );
    const hitPos = t.position.clone().add(new THREE.Vector3(0, t.height * 0.55, 0));
    const res = t.takeDamage(dmg, 'cleave', hitPos);
    t.setPinned?.(false);
    ctx.audio.stopCleaveHold();
    ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin, false);
    if (isBlackFlash) {
      this.zoneTimer = Math.max(this.zoneTimer, 12);
      ctx.healPlayer(18);
      ctx.audio.playBlackFlash();
      ctx.vfx.spawnBlackFlash(hitPos);
      ctx.vfx.spawnDamagePopup(hitPos, `黒閃 ${res.dealt}!`, 'black_flash');
      ctx.triggerHitStop(0.095);
      ctx.vfx.triggerImpactFlash(0.2, 'black_flash');
    } else {
      ctx.audio.playCleaveDetonate(this.cleaveProgress);
      ctx.vfx.spawnDamagePopup(hitPos, `${res.dealt} SOUL CUT`, 'cleave');
      ctx.triggerHitStop(0.055);
    }
    ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 1.0);
    if (!t.isPillar) {
      this.bloodMeter = Math.min(100, this.bloodMeter + 26);
      this.blackFlashMeter = Math.min(100, this.blackFlashMeter + 24);
      if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
        this.domainMeter = Math.min(100, this.domainMeter + 12);
      }
      ctx.registerComboHit(res.killed);
    }
    this.activeCleaveTarget = null;
    this.cleaveProgress = 0;
    this.cleaveInSweetSpot = false;
    ctx.setPlayerPose('idle');
  }

  private cancelCleave(ctx: TechniqueContext): void {
    this.activeCleaveTarget?.setPinned?.(false);
    this.activeCleaveTarget = null;
    this.cleaveProgress = 0;
    this.cleaveInSweetSpot = false;
    ctx.audio.stopCleaveHold();
    ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin, false);
    ctx.setPlayerPose('idle');
  }

  private refreshCandidate(ctx: TechniqueContext): void {
    let best: CombatTarget | null = null;
    let bestDist = CLEAVE_RANGE + ctx.vows.cleaveRangeBonus;
    const fwd = new THREE.Vector3(ctx.cameraForward.x, 0, ctx.cameraForward.z).normalize();
    for (const t of ctx.targets) {
      if (!t.isAlive) continue;
      const d = distToTargetSurface(ctx.playerPos, t);
      if (d > bestDist) continue;
      const toT = new THREE.Vector3(t.position.x - ctx.playerPos.x, 0, t.position.z - ctx.playerPos.z).normalize();
      if (toT.dot(fwd) < CLEAVE_CONE_COS && d > 1.8) continue;
      bestDist = d;
      best = t;
    }
    this.candidateTarget = best;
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
      furnaceMeter: this.bloodMeter,
      fireArrowReady: this.bloodMeter >= 50,
      fireArrowCharging: this.bloodCharging,
      fireArrowCharge: this.bloodOvercharge,
      worldSlashMeter: this.blackFlashMeter,
      worldSlashReady: this.blackFlashMeter >= 100 && !this.bfCharging,
      worldSlashChanting: this.bfCharging,
      special2Charge: this.bfOvercharge,
      chantStage: 0,
      stockpileCount: 0,
      zoneTimer: this.zoneTimer,
      domainMeter: this.domainMeter,
      domainReady: this.domainMeter >= 100 && this.domainBurnoutRemaining <= 0,
      domainActive: this.domainActive,
      domainTimeRemaining: this.domainRemaining,
      domainBurnoutRemaining: this.domainBurnoutRemaining,
      dismantleCooldownRatio: Math.max(0, this.punchCooldown / 0.22),
    };
  }

  public reset(): void {
    this.delayedImpacts.length = 0;
    this.punchCooldown = 0;
    this.primaryHeld = false;
    this.secondaryHeld = false;
    this.activeCleaveTarget?.setPinned?.(false);
    this.activeCleaveTarget = null;
    this.candidateTarget = null;
    this.cleaveProgress = 0;
    this.bloodMeter = 0;
    this.bloodCharging = false;
    this.bloodOvercharge = 0;
    this.blackFlashMeter = 0;
    this.bfCharging = false;
    this.bfOvercharge = 0;
    this.zoneTimer = 0;
    this.domainMeter = 0;
    this.domainActive = false;
    this.domainRemaining = 0;
    this.domainBurnoutRemaining = 0;
  }
}
