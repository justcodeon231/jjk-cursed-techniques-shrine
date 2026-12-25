import * as THREE from 'three';
import type {
  CombatTarget,
  CursedTechnique,
  SorcererAbilityMeta,
  TechniqueContext,
  TechniqueHudState,
} from './CursedTechnique';
import {
  DOMAIN_BURNOUT_DURATION,
  DOMAIN_RADIUS,
  distToTargetSurface,
  segmentHitsCylinder,
} from './ShrineTechnique';

interface AlliedMahoraga {
  pos: THREE.Vector3;
  facingYaw: number;
  life: number;
  attackTimer: number;
  rig?: { update(pos: THREE.Vector3, facingYaw: number, dt: number, swinging: boolean): void; remove(): void };
  visual?: { id: number; update(pos: THREE.Vector3, scale?: number): void; remove(): void };
}

export const MEGUMI_META: SorcererAbilityMeta = {
  sorcererId: 'megumi',
  sorcererName: 'Megumi Fushiguro',
  techniqueName: 'Ten Shadows',
  kanji: '十種影',
  primary: { kanji: '犬', label: 'TOT. DOG', accentHex: '#6366f1' },
  secondary: { kanji: '影', label: 'ELEPHANT', accentHex: '#38bdf8' },
  special1: { kanji: '鵺', label: 'NUE BOLT', accentHex: '#facc15' },
  special2: { kanji: '魔', label: 'MAHORAGA', accentHex: '#dfb15b' },
  domain: { kanji: '領域', label: 'SHADOWS', accentHex: '#6366f1' },
};

/**
 * Megumi Fushiguro — Ten Shadows Technique (十種影法術):
 * - Divine Dog: Totality (犬): Fast high-piercing shadow-wolf lunges
 * - Max Elephant (影): Hold-to-Overcharge shadow-water torrent crushing & knocking back enemies
 * - Nue Lightning (鵺): Hold-to-Overcharge AoE lightning bolt stunning nearby enemies
 * - Summon Mahoraga (魔): Autonomous allied Mahoraga shikigami hunting & smashing curses for 14s
 * - Chimera Shadow Garden (領域): Liquid shadow domain slowing & slashing all enemies in 26m
 */
export class MegumiTechnique implements CursedTechnique {
  public readonly id = 'megumi' as const;
  public readonly name = 'Ten Shadows';
  public readonly kanji = '十種影';
  public readonly accentColor = 0x6366f1;
  public readonly meta = MEGUMI_META;

  private dogCooldown = 0;
  private primaryHeld = false;

  private elephantCharging = false;
  private elephantOvercharge = 0;

  public nueMeter = 60;
  private nueCharging = false;
  private nueOvercharge = 0;

  public mahoragaMeter = 0;
  private allyMahoraga: AlliedMahoraga | null = null;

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
    this.nueMeter = 100;
    this.mahoragaMeter = 100;
  }

  public addBonusHeat(amount: number): void {
    this.nueMeter = Math.min(100, this.nueMeter + amount);
  }

  private dmgMult(ctx: TechniqueContext): number {
    return ctx.vows.allDamageMult * (this.zoneTimer > 0 ? 1.2 : 1.0);
  }

  public onPrimaryStart(ctx: TechniqueContext): void {
    this.primaryHeld = true;
    if (!this.elephantCharging && !this.nueCharging && this.dogCooldown <= 0) {
      this.fireDivineDog(ctx);
    }
  }

  public onPrimaryEnd(): void {
    this.primaryHeld = false;
  }

  public onSecondaryStart(ctx: TechniqueContext): void {
    if (this.elephantCharging || this.nueCharging) return;
    this.elephantCharging = true;
    this.elephantOvercharge = 0;
    ctx.setPlayerPose('cleave_hold');
    ctx.audio.startCleaveHold();
  }

  public onSecondaryEnd(ctx: TechniqueContext): void {
    if (!this.elephantCharging) return;
    this.fireMaxElephant(ctx);
  }

  public onFireArrowStart(ctx: TechniqueContext): void {
    if (this.nueMeter < 50 || this.nueCharging) return;
    this.nueCharging = true;
    this.nueOvercharge = 0;
    ctx.setPlayerPose('fire_charge');
    ctx.audio.playFireCharge();
  }

  public onFireArrowEnd(ctx: TechniqueContext): void {
    if (!this.nueCharging) return;
    this.fireNueLightning(ctx);
  }

  public onWorldSlashStart(ctx: TechniqueContext): void {
    if (this.mahoragaMeter < 100) return;
    this.summonMahoraga(ctx);
  }

  public onWorldSlashEnd(): void {
    /* instant summon */
  }

  public onDomainActivate(ctx: TechniqueContext): boolean {
    if (this.domainActive || this.domainBurnoutRemaining > 0 || this.domainMeter < 100) return false;
    this.domainMeter = 0;
    this.domainActive = true;
    this.domainRemaining = Math.max(5.5, 10.0 + ctx.vows.domainDurationDelta);
    this.domainTickTimer = 0.2;
    this.domainCenter.copy(ctx.playerPos);
    ctx.setPlayerPose('domain');
    ctx.triggerHitStop(0.085);
    ctx.addTrauma(0.65);
    ctx.vfx.triggerImpactFlash(0.2, 'black_flash');
    ctx.vfx.triggerDomainBanner(true, '領域展開 ・ 嵌合暗翳庭', 'DOMAIN EXPANSION: CHIMERA SHADOW GARDEN');
    ctx.vfx.spawnDomainMonument(this.domainCenter, DOMAIN_RADIUS, 0x6366f1);
    ctx.audio.playDomainExpansion();
    return true;
  }

  public update(dt: number, ctx: TechniqueContext): void {
    this.dogCooldown = Math.max(0, this.dogCooldown - dt);
    this.zoneTimer = Math.max(0, this.zoneTimer - dt);
    this.domainBurnoutRemaining = Math.max(0, this.domainBurnoutRemaining - dt);

    // Hold-to-Overcharge Max Elephant (manual release only — never auto-fires!)
    if (this.elephantCharging) {
      ctx.setPlayerPose('cleave_hold');
      if (this.elephantOvercharge < 1 && (ctx.infiniteCe || ctx.consumeCe(24 * dt))) {
        this.elephantOvercharge = Math.min(1, this.elephantOvercharge + dt / 1.4);
      }
      ctx.audio.updateCleaveHold(this.elephantOvercharge, dt);
      ctx.addTrauma(0.05 * dt + this.elephantOvercharge * 0.06 * dt);
    }

    // Hold-to-Overcharge Nue Lightning (manual release only — never auto-fires!)
    if (this.nueCharging) {
      ctx.setPlayerPose('fire_charge');
      if (this.nueOvercharge < 1 && (ctx.infiniteCe || ctx.consumeCe(22 * dt))) {
        this.nueOvercharge = Math.min(1, this.nueOvercharge + dt / 1.3);
      }
      ctx.addTrauma(0.05 * dt + this.nueOvercharge * 0.06 * dt);
    }

    if (this.primaryHeld && !this.elephantCharging && !this.nueCharging && this.dogCooldown <= 0) {
      this.fireDivineDog(ctx);
    }

    // Autonomous Allied Mahoraga Shikigami AI with 3D Dharma Wheel & Sword of Extermination!
    if (this.allyMahoraga) {
      const m = this.allyMahoraga;
      m.life -= dt;
      m.attackTimer -= dt;

      let nearest: CombatTarget | null = null;
      let bestDist = Infinity;
      for (const t of ctx.targets) {
        if (!t.isAlive || t.isPillar) continue;
        const d = m.pos.distanceTo(t.position);
        if (d < bestDist) {
          bestDist = d;
          nearest = t;
        }
      }

      let swung = false;
      if (nearest) {
        const toTarget = nearest.position.clone().sub(m.pos).setY(0);
        const dist = toTarget.length();
        if (dist > 0.05) {
          m.facingYaw = Math.atan2(toTarget.x, toTarget.z);
        }
        if (dist > 2.6) {
          toTarget.divideScalar(dist);
          m.pos.addScaledVector(toTarget, 11.5 * dt);
        } else if (m.attackTimer <= 0) {
          m.attackTimer = 0.65;
          swung = true;
          const hitPos = nearest.position.clone().add(new THREE.Vector3(0, nearest.height * 0.55, 0));
          nearest.applyKnockback?.(toTarget.normalize(), 16);
          const res = nearest.takeDamage(Math.round(130 * this.dmgMult(ctx)), 'world_slash', hitPos);
          ctx.vfx.spawnHitSparks(hitPos, 0xdfb15b, 14);
          ctx.vfx.spawnDamagePopup(hitPos, `${res.dealt} 魔虚羅!`, 'world');
          ctx.audio.playCleaveDetonate(0.6);
          ctx.registerComboHit(res.killed);
          if (res.killed) ctx.vfx.spawnDicedShatter(nearest, false, 1.1);
        }
      }
      if (m.rig) {
        m.rig.update(m.pos, m.facingYaw, dt, swung);
      } else {
        m.visual?.update(m.pos.clone().add(new THREE.Vector3(0, 1.8, 0)), 1.35);
      }

      if (m.life <= 0) {
        m.rig?.remove();
        m.visual?.remove();
        this.allyMahoraga = null;
      }
    }

    if (this.domainActive) {
      this.domainRemaining -= dt;
      this.domainTickTimer -= dt;
      ctx.vfx.updateDomainVisuals(true, Math.max(0, this.domainRemaining), 10.0, 0x0b0e24);
      if (this.domainTickTimer <= 0) {
        this.domainTickTimer = 0.24;
        for (const t of ctx.targets) {
          if (!t.isAlive || distToTargetSurface(this.domainCenter, t) > DOMAIN_RADIUS) continue;
          const pos = t.position.clone().add(new THREE.Vector3(0, t.height * 0.5, 0));
          const res = t.takeDamage(Math.round(52 * this.dmgMult(ctx)), 'domain', pos);
          ctx.vfx.spawnDomainRandomSlash(this.domainCenter, DOMAIN_RADIUS, pos, 0x6366f1);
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

  private fireDivineDog(ctx: TechniqueContext): void {
    if (!ctx.consumeCe(6)) return;
    this.dogCooldown = 0.24;
    const dir = ctx.aimDirection.clone().normalize();
    const end = ctx.castOrigin.clone().addScaledVector(dir, 18);
    ctx.vfx.spawnDivineDogLunge?.(ctx.castOrigin, dir, 15);
    ctx.vfx.spawnEnergyBeam(ctx.castOrigin, dir, 15, 0.35, 0x1e1b4b, 0x818cf8, 0.14);
    ctx.audio.playDismantle(1.1);
    ctx.setPlayerPose('slash_right');

    for (const t of ctx.targets) {
      if (!t.isAlive) continue;
      const hit = segmentHitsCylinder(ctx.castOrigin, end, t, 1.0);
      if (!hit) continue;
      const res = t.takeDamage(Math.round(48 * this.dmgMult(ctx)), 'cleave', hit); // Totality shreds armor!
      ctx.vfx.spawnHitSparks(hit, 0x818cf8, 10);
      ctx.vfx.spawnDamagePopup(hit, `${res.dealt} 犬`, 'dismantle');
      if (!t.isPillar) {
        this.nueMeter = Math.min(100, this.nueMeter + 12 * ctx.vows.furnaceGainMult);
        this.mahoragaMeter = Math.min(100, this.mahoragaMeter + 9 * ctx.vows.worldChargeGainMult);
        if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
          this.domainMeter = Math.min(100, this.domainMeter + 4.5 * ctx.vows.domainGainMult);
        }
        ctx.registerComboHit(res.killed);
      }
      if (res.killed) ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 0.85);
      break;
    }
  }

  private fireMaxElephant(ctx: TechniqueContext): void {
    const oc = this.elephantOvercharge;
    this.elephantCharging = false;
    this.elephantOvercharge = 0;
    ctx.audio.stopCleaveHold();

    const dir = ctx.aimDirection.clone().normalize();
    const impact = ctx.playerPos.clone().addScaledVector(dir, 7.5);
    const radius = 6.5 + oc * 5.0;
    const dmg = Math.round(125 * (1 + oc * 1.3) * this.dmgMult(ctx));

    ctx.setPlayerPose('fire_release');
    ctx.triggerPlayerRecoil(0.32 + oc * 0.25);
    ctx.vfx.spawnMaxElephantManifest?.(ctx.playerPos, dir, 1 + oc * 0.45);
    ctx.vfx.spawnEnergyBeam(ctx.castOrigin, dir, 14 + oc * 6, 0.9 + oc * 0.6, 0x0284c7, 0xbae6fd, 0.36);
    ctx.vfx.spawnShockwaveRing(impact, radius, 0x38bdf8);
    ctx.audio.playFireExplosion(oc >= 0.65);
    ctx.addTrauma(0.45 + oc * 0.3);

    for (const t of ctx.targets) {
      if (!t.isAlive || distToTargetSurface(impact, t) > radius) continue;
      const hitPos = t.position.clone().add(new THREE.Vector3(0, t.height * 0.5, 0));
      t.applyKnockback?.(dir, 18 + oc * 12);
      const res = t.takeDamage(dmg, 'cleave', hitPos);
      ctx.vfx.spawnDamagePopup(hitPos, `${res.dealt} 満象!`, 'cleave');
      if (!t.isPillar) {
        this.mahoragaMeter = Math.min(100, this.mahoragaMeter + 18);
        if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
          this.domainMeter = Math.min(100, this.domainMeter + 9);
        }
        ctx.registerComboHit(res.killed);
      }
      if (res.killed) ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 1.0);
    }
  }

  private fireNueLightning(ctx: TechniqueContext): void {
    const oc = this.nueOvercharge;
    this.nueMeter = 0;
    this.nueCharging = false;
    this.nueOvercharge = 0;

    const dir = ctx.aimDirection.clone().normalize();
    const strikePos = ctx.playerPos.clone().addScaledVector(dir, 10);
    const radius = 8.0 + oc * 5.0;
    const dmg = Math.round(130 * (1 + oc * 1.2) * this.dmgMult(ctx));

    ctx.vfx.spawnNueSwoop?.(strikePos, 1 + oc * 0.4);
    ctx.vfx.spawnEnergyBeam(
      strikePos.clone().add(new THREE.Vector3(0, 18, 0)),
      new THREE.Vector3(0, -1, 0),
      18,
      0.7 + oc * 0.8,
      0xfacc15,
      0xffffff,
      0.28,
    );
    ctx.vfx.spawnShockwaveRing(strikePos, radius, 0xfacc15);
    ctx.audio.playBlackFlash();
    ctx.addTrauma(0.42);

    for (const t of ctx.targets) {
      if (!t.isAlive || distToTargetSurface(strikePos, t) > radius) continue;
      const hitPos = t.position.clone().add(new THREE.Vector3(0, t.height * 0.5, 0));
      t.applyStun?.(2.2 + oc * 1.6);
      const res = t.takeDamage(dmg, 'fire_arrow', hitPos);
      ctx.vfx.spawnDamagePopup(hitPos, `${res.dealt} 鵺 STUN!`, 'fire');
      if (!t.isPillar) {
        this.mahoragaMeter = Math.min(100, this.mahoragaMeter + 16);
        ctx.registerComboHit(res.killed);
      }
      if (res.killed) ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 1.0);
    }
  }

  private summonMahoraga(ctx: TechniqueContext): void {
    this.mahoragaMeter = 0;
    if (this.allyMahoraga) {
      this.allyMahoraga.rig?.remove();
      this.allyMahoraga.visual?.remove();
      this.allyMahoraga = null;
    }
    const spawnPos = ctx.playerPos.clone().addScaledVector(ctx.playerForward, 4);
    spawnPos.y = 0;
    const rig = ctx.vfx.spawnMahoragaRig?.(spawnPos);
    const visual = rig
      ? undefined
      : ctx.vfx.spawnEnergyOrbMesh(spawnPos.clone().add(new THREE.Vector3(0, 1.8, 0)), 0xdfb15b, 0xf2ede4, 1.25);
    this.allyMahoraga = { pos: spawnPos, facingYaw: 0, life: 14.0, attackTimer: 0.2, rig, visual };
    ctx.vfx.triggerChantBanner(1, '布瑠部由良由良 — WITH THIS TREASURE I SUMMON MAHORAGA');
    globalThis.setTimeout(() => ctx.vfx.triggerChantBanner(0), 1800);
    ctx.vfx.spawnShockwaveRing(spawnPos, 10, 0xdfb15b);
    ctx.audio.playDomainExpansion();
    ctx.addTrauma(0.55);
  }

  public getHudState(): TechniqueHudState {
    return {
      techniqueId: this.id,
      techniqueName: this.name,
      kanji: this.kanji,
      meta: this.meta,
      cleaveInRange: true,
      cleaveTargetName: 'MAX ELEPHANT',
      cleaveTargetArmor: 0,
      cleaveTargetIsPillar: false,
      cleaveHolding: this.elephantCharging,
      cleaveProgress: this.elephantOvercharge,
      cleaveInSweetSpot: this.elephantOvercharge >= 0.8,
      furnaceMeter: this.nueMeter,
      fireArrowReady: this.nueMeter >= 50,
      fireArrowCharging: this.nueCharging,
      fireArrowCharge: this.nueOvercharge,
      worldSlashMeter: this.mahoragaMeter,
      worldSlashReady: this.mahoragaMeter >= 100,
      worldSlashChanting: Boolean(this.allyMahoraga),
      special2Charge: this.allyMahoraga ? this.allyMahoraga.life / 14 : 0,
      chantStage: 0,
      stockpileCount: 0,
      zoneTimer: this.zoneTimer,
      domainMeter: this.domainMeter,
      domainReady: this.domainMeter >= 100 && this.domainBurnoutRemaining <= 0,
      domainActive: this.domainActive,
      domainTimeRemaining: this.domainRemaining,
      domainBurnoutRemaining: this.domainBurnoutRemaining,
      dismantleCooldownRatio: Math.max(0, this.dogCooldown / 0.24),
    };
  }

  public reset(): void {
    this.allyMahoraga?.rig?.remove();
    this.allyMahoraga?.visual?.remove();
    this.allyMahoraga = null;
    this.dogCooldown = 0;
    this.primaryHeld = false;
    this.elephantCharging = false;
    this.elephantOvercharge = 0;
    this.nueMeter = 60;
    this.nueCharging = false;
    this.nueOvercharge = 0;
    this.mahoragaMeter = 0;
    this.domainMeter = 0;
    this.domainActive = false;
    this.domainRemaining = 0;
    this.domainBurnoutRemaining = 0;
  }
}
