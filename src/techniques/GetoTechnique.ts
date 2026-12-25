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

interface SwarmOrb {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  damage: number;
  visual: { id: number; update(pos: THREE.Vector3): void; remove(): void };
}

export const GETO_META: SorcererAbilityMeta = {
  sorcererId: 'geto',
  sorcererName: 'Suguru Geto',
  techniqueName: 'Curse Manip.',
  kanji: '呪霊操',
  primary: { kanji: '群', label: 'SWARM', accentHex: '#eab308' },
  secondary: { kanji: '吸', label: 'ABSORB', accentHex: '#f59e0b' },
  special1: { kanji: '龍', label: 'DRAGON', accentHex: '#38bdf8' },
  special2: { kanji: '渦', label: 'UZUMAKI', accentHex: '#ffffff' },
  domain: { kanji: '領域', label: 'WOMB', accentHex: '#eab308' },
};

/**
 * Suguru Geto — Cursed Spirit Manipulation (呪霊操術):
 * - Cursed Swarm (群): Homing volleys of dark cursed spirit orbs
 * - Cursed Absorption (吸): Close-range touch & hold compressing target into a curse orb (+Stockpiled Curses!)
 * - Rainbow Dragon (龍): Hold-to-Overcharge sweeping serpentine dragon tearing through crowds & buildings
 * - Maximum: Uzumaki (渦): Hold-to-Overcharge vortex beam scaling with Stockpiled Curses & CE drain
 * - Womb Profusion (領域): Crushing gravity pillar domain pulsing across 26m
 */
export class GetoTechnique implements CursedTechnique {
  public readonly id = 'geto' as const;
  public readonly name = 'Curse Manip.';
  public readonly kanji = '呪霊操';
  public readonly accentColor = 0xeab308;
  public readonly meta = GETO_META;

  private readonly swarm: SwarmOrb[] = [];
  private swarmCooldown = 0;
  private primaryHeld = false;
  private secondaryHeld = false;

  private candidateTarget: CombatTarget | null = null;
  private activeAbsorbTarget: CombatTarget | null = null;
  private absorbProgress = 0;
  public stockpiledCurses = 2;

  public dragonMeter = 60;
  private dragonCharging = false;
  private dragonOvercharge = 0;

  public uzumakiMeter = 0;
  private uzumakiCharging = false;
  private uzumakiOvercharge = 0;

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
    this.dragonMeter = 100;
    this.uzumakiMeter = 100;
    this.stockpiledCurses = Math.max(this.stockpiledCurses, 6);
  }

  public addBonusHeat(amount: number): void {
    this.dragonMeter = Math.min(100, this.dragonMeter + amount);
  }

  private dmgMult(ctx: TechniqueContext): number {
    return ctx.vows.allDamageMult * (this.zoneTimer > 0 ? 1.2 : 1.0);
  }

  public onPrimaryStart(ctx: TechniqueContext): void {
    this.primaryHeld = true;
    if (!this.activeAbsorbTarget && !this.dragonCharging && !this.uzumakiCharging && this.swarmCooldown <= 0) {
      this.fireSwarm(ctx);
    }
  }

  public onPrimaryEnd(): void {
    this.primaryHeld = false;
  }

  public onSecondaryStart(ctx: TechniqueContext): void {
    this.secondaryHeld = true;
    this.refreshCandidate(ctx);
    if (!this.activeAbsorbTarget && this.candidateTarget) {
      this.activeAbsorbTarget = this.candidateTarget;
      this.absorbProgress = 0.08;
      this.candidateTarget.setPinned?.(true);
      ctx.audio.startCleaveHold();
      ctx.setPlayerPose('cleave_hold');
    }
  }

  public onSecondaryEnd(ctx: TechniqueContext): void {
    this.secondaryHeld = false;
    if (this.activeAbsorbTarget) {
      if (this.absorbProgress >= 0.18) this.completeAbsorb(ctx);
      else this.cancelAbsorb(ctx);
    }
  }

  public onFireArrowStart(ctx: TechniqueContext): void {
    if (this.dragonMeter < 50 || this.dragonCharging || this.uzumakiCharging) return;
    if (this.activeAbsorbTarget) this.cancelAbsorb(ctx);
    this.dragonCharging = true;
    this.dragonOvercharge = 0;
    ctx.setPlayerPose('fire_charge');
    ctx.audio.playFireCharge();
  }

  public onFireArrowEnd(ctx: TechniqueContext): void {
    if (!this.dragonCharging) return;
    this.fireRainbowDragon(ctx);
  }

  public onWorldSlashStart(ctx: TechniqueContext): void {
    if (this.uzumakiMeter < 100 || this.uzumakiCharging) return;
    if (this.activeAbsorbTarget) this.cancelAbsorb(ctx);
    this.uzumakiCharging = true;
    this.uzumakiOvercharge = 0;
    ctx.setPlayerPose('world_chant');
    ctx.vfx.triggerChantBanner(1, `極ノ番・うずまき — MAXIMUM: UZUMAKI (${this.stockpiledCurses} CURSES)`);
    ctx.audio.playChantBeat(2);
  }

  public onWorldSlashEnd(ctx: TechniqueContext): void {
    if (!this.uzumakiCharging) return;
    this.fireUzumaki(ctx);
  }

  public onDomainActivate(ctx: TechniqueContext): boolean {
    if (this.domainActive || this.domainBurnoutRemaining > 0 || this.domainMeter < 100) return false;
    this.domainMeter = 0;
    this.domainActive = true;
    this.domainRemaining = Math.max(5.5, 9.5 + ctx.vows.domainDurationDelta);
    this.domainTickTimer = 0.25;
    this.domainCenter.copy(ctx.playerPos);
    ctx.setPlayerPose('domain');
    ctx.triggerHitStop(0.09);
    ctx.addTrauma(0.7);
    ctx.vfx.triggerImpactFlash(0.22, 'black_flash');
    ctx.vfx.triggerDomainBanner(true, '領域展開 ・ 胎蔵遍野', 'DOMAIN EXPANSION: WOMB PROFUSION');
    ctx.vfx.spawnDomainMonument(this.domainCenter, DOMAIN_RADIUS, 0xeab308);
    ctx.audio.playDomainExpansion();
    return true;
  }

  public update(dt: number, ctx: TechniqueContext): void {
    this.swarmCooldown = Math.max(0, this.swarmCooldown - dt);
    this.zoneTimer = Math.max(0, this.zoneTimer - dt);
    this.domainBurnoutRemaining = Math.max(0, this.domainBurnoutRemaining - dt);
    this.refreshCandidate(ctx);

    if (this.secondaryHeld && !this.activeAbsorbTarget && this.candidateTarget) {
      this.activeAbsorbTarget = this.candidateTarget;
      this.absorbProgress = 0.08;
      this.candidateTarget.setPinned?.(true);
      ctx.audio.startCleaveHold();
    }

    if (this.activeAbsorbTarget) {
      const t = this.activeAbsorbTarget;
      if (!t.isAlive || distToTargetSurface(ctx.playerPos, t) > CLEAVE_RANGE + 2.2) {
        this.cancelAbsorb(ctx);
      } else {
        ctx.setPlayerPose('cleave_hold');
        ctx.snapPlayerToward(t.position, t.radius + 1.4, dt);
        this.absorbProgress = Math.min(1, this.absorbProgress + dt / 0.8);
        ctx.audio.updateCleaveHold(this.absorbProgress, dt);
        ctx.vfx.updateCleaveGrid(true, t, this.absorbProgress, ctx.castOrigin, false, 0xeab308);
        if (this.absorbProgress >= 1) this.completeAbsorb(ctx);
      }
    } else {
      ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin, false);
    }

    // Hold-to-Overcharge Rainbow Dragon (manual release only — never auto-fires!)
    if (this.dragonCharging) {
      ctx.setPlayerPose('fire_charge');
      if (this.dragonOvercharge < 1 && (ctx.infiniteCe || ctx.consumeCe(24 * dt))) {
        this.dragonOvercharge = Math.min(1, this.dragonOvercharge + dt / 1.4);
      }
      ctx.addTrauma(0.05 * dt + this.dragonOvercharge * 0.06 * dt);
    }

    // Hold-to-Overcharge Maximum: Uzumaki (manual release only — never auto-fires!)
    if (this.uzumakiCharging) {
      ctx.setPlayerPose('world_chant');
      if (this.uzumakiOvercharge < 1 && (ctx.infiniteCe || ctx.consumeCe(32 * dt))) {
        this.uzumakiOvercharge = Math.min(1, this.uzumakiOvercharge + dt / 1.45);
      }
      ctx.vfx.updateWorldSlashTelegraph(true, ctx.castOrigin, ctx.aimDirection, this.uzumakiOvercharge, 0xeab308);
      ctx.addTrauma(0.06 * dt + this.uzumakiOvercharge * 0.08 * dt);
    } else {
      ctx.vfx.updateWorldSlashTelegraph(false, ctx.castOrigin, ctx.aimDirection, 0);
    }

    if (this.primaryHeld && !this.activeAbsorbTarget && !this.dragonCharging && !this.uzumakiCharging && this.swarmCooldown <= 0) {
      this.fireSwarm(ctx);
    }

    // Update homing Cursed Swarm orbs
    for (let i = this.swarm.length - 1; i >= 0; i--) {
      const orb = this.swarm[i];
      orb.life -= dt;

      // Mild homing toward nearest living enemy
      let nearest: CombatTarget | null = null;
      let bestDist = 18;
      for (const t of ctx.targets) {
        if (!t.isAlive || t.isPillar) continue;
        const d = orb.pos.distanceTo(t.position);
        if (d < bestDist) {
          bestDist = d;
          nearest = t;
        }
      }
      if (nearest) {
        const desired = nearest.position
          .clone()
          .add(new THREE.Vector3(0, nearest.height * 0.5, 0))
          .sub(orb.pos)
          .normalize()
          .multiplyScalar(28);
        orb.vel.lerp(desired, Math.min(1, dt * 4.5));
      }

      orb.pos.addScaledVector(orb.vel, dt);
      orb.visual.update(orb.pos);

      let hitAny = false;
      for (const t of ctx.targets) {
        if (!t.isAlive) continue;
        if (distToTargetSurface(orb.pos, t) <= 0.9) {
          const res = t.takeDamage(orb.damage, 'dismantle', orb.pos);
          ctx.vfx.spawnHitSparks(orb.pos, 0xeab308, 7);
          ctx.vfx.spawnDamagePopup(orb.pos, `${res.dealt}`, 'dismantle');
          if (!t.isPillar) {
            this.dragonMeter = Math.min(100, this.dragonMeter + 7 * ctx.vows.furnaceGainMult);
            this.uzumakiMeter = Math.min(100, this.uzumakiMeter + 6 * ctx.vows.worldChargeGainMult);
            if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
              this.domainMeter = Math.min(100, this.domainMeter + 3 * ctx.vows.domainGainMult);
            }
            ctx.registerComboHit(res.killed);
          }
          if (res.killed) {
            this.stockpiledCurses = Math.min(12, this.stockpiledCurses + 1);
            ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 0.75);
          }
          hitAny = true;
          break;
        }
      }

      if (hitAny || orb.life <= 0) {
        orb.visual.remove();
        this.swarm.splice(i, 1);
      }
    }

    if (this.domainActive) {
      this.domainRemaining -= dt;
      this.domainTickTimer -= dt;
      ctx.vfx.updateDomainVisuals(true, Math.max(0, this.domainRemaining), 9.5, 0x1e1608);
      if (this.domainTickTimer <= 0) {
        this.domainTickTimer = 0.28;
        ctx.vfx.spawnShockwaveRing(this.domainCenter, DOMAIN_RADIUS * 0.85, 0xeab308);
        for (const t of ctx.targets) {
          if (!t.isAlive || distToTargetSurface(this.domainCenter, t) > DOMAIN_RADIUS) continue;
          const pos = t.position.clone().add(new THREE.Vector3(0, t.height * 0.5, 0));
          const res = t.takeDamage(Math.round(64 * this.dmgMult(ctx)), 'domain', pos);
          ctx.vfx.spawnDamagePopup(pos, `${res.dealt}`, 'domain');
          if (!t.isPillar) ctx.registerComboHit(res.killed);
          if (res.killed) {
            this.stockpiledCurses = Math.min(12, this.stockpiledCurses + 1);
            ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 1.0);
          }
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

  private fireSwarm(ctx: TechniqueContext): void {
    if (!ctx.consumeCe(7)) return;
    this.swarmCooldown = 0.24;
    const baseDir = ctx.aimDirection.clone().normalize();
    for (let k = -1; k <= 1; k += 2) {
      const dir = baseDir
        .clone()
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), k * 0.12)
        .normalize();
      const pos = ctx.castOrigin.clone().addScaledVector(dir, 0.8);
      const visual = ctx.vfx.spawnCursedSwarmSpirit
        ? ctx.vfx.spawnCursedSwarmSpirit(pos)
        : ctx.vfx.spawnEnergyOrbMesh(pos, 0x18181b, 0xeab308, 0.34);
      this.swarm.push({
        pos,
        vel: dir.multiplyScalar(28),
        life: 1.9,
        damage: Math.round(24 * this.dmgMult(ctx)),
        visual,
      });
    }
    ctx.audio.playDismantle(0.8);
    ctx.setPlayerPose('slash_right');
  }

  private completeAbsorb(ctx: TechniqueContext): void {
    const t = this.activeAbsorbTarget;
    if (!t) return;
    const dmg = Math.round(computeAdaptiveCleaveDamage(t.maxHp, t.armor, this.absorbProgress) * this.dmgMult(ctx));
    const hitPos = t.position.clone().add(new THREE.Vector3(0, t.height * 0.55, 0));
    const res = t.takeDamage(dmg, 'cleave', hitPos);
    t.setPinned?.(false);
    ctx.audio.stopCleaveHold();
    ctx.audio.playCleaveDetonate(this.absorbProgress);
    ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin, false);
    ctx.refundCe(24);
    const gained = res.killed ? 2 : 1;
    this.stockpiledCurses = Math.min(12, this.stockpiledCurses + gained);
    ctx.vfx.spawnDamagePopup(hitPos, `${res.dealt} ABSORB +${gained}`, 'cleave');
    if (!t.isPillar) {
      this.dragonMeter = Math.min(100, this.dragonMeter + 24);
      this.uzumakiMeter = Math.min(100, this.uzumakiMeter + 24);
      if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
        this.domainMeter = Math.min(100, this.domainMeter + 12);
      }
      ctx.registerComboHit(res.killed);
    }
    if (res.killed) ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 1.0);
    this.activeAbsorbTarget = null;
    this.absorbProgress = 0;
    ctx.setPlayerPose('idle');
  }

  private cancelAbsorb(ctx: TechniqueContext): void {
    this.activeAbsorbTarget?.setPinned?.(false);
    this.activeAbsorbTarget = null;
    this.absorbProgress = 0;
    ctx.audio.stopCleaveHold();
    ctx.vfx.updateCleaveGrid(false, null, 0, ctx.castOrigin, false);
    ctx.setPlayerPose('idle');
  }

  private fireRainbowDragon(ctx: TechniqueContext): void {
    const oc = this.dragonOvercharge;
    this.dragonMeter = 0;
    this.dragonCharging = false;
    this.dragonOvercharge = 0;

    const dir = ctx.aimDirection.clone().normalize();
    const len = 36 + oc * 16;
    const width = 3.2 + oc * 2.4;
    const dmg = Math.round(155 * (1 + oc * 1.25) * this.dmgMult(ctx));

    ctx.setPlayerPose('fire_release');
    ctx.triggerPlayerRecoil(0.32 + oc * 0.25);
    ctx.vfx.spawnRainbowDragonSweep?.(ctx.castOrigin, dir, len, 1 + oc * 0.55);
    ctx.vfx.spawnEnergyBeam(ctx.castOrigin, dir, len, width * 0.42, 0x38bdf8, 0xeab308, 0.32);
    ctx.audio.playFireExplosion(oc >= 0.65);

    const end = ctx.castOrigin.clone().addScaledVector(dir, len);
    for (const t of ctx.targets) {
      if (!t.isAlive) continue;
      const hit = segmentHitsCylinder(ctx.castOrigin, end, t, width * 0.5);
      if (!hit) continue;
      t.applyKnockback?.(dir, 20 + oc * 12);
      const res = t.takeDamage(dmg, 'fire_arrow', hit);
      ctx.vfx.spawnDamagePopup(hit, `${res.dealt} 虹龍!`, 'fire');
      if (!t.isPillar) {
        this.uzumakiMeter = Math.min(100, this.uzumakiMeter + 16);
        ctx.registerComboHit(res.killed);
      }
      if (res.killed) {
        this.stockpiledCurses = Math.min(12, this.stockpiledCurses + 1);
        ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 1.1);
      }
    }
  }

  private fireUzumaki(ctx: TechniqueContext): void {
    const oc = this.uzumakiOvercharge;
    const cursesSpent = this.stockpiledCurses;
    this.uzumakiMeter = 0;
    this.uzumakiCharging = false;
    this.uzumakiOvercharge = 0;
    this.stockpiledCurses = 0;
    ctx.vfx.triggerChantBanner(0);
    ctx.vfx.updateWorldSlashTelegraph(false, ctx.castOrigin, ctx.aimDirection, 0);

    const dir = ctx.aimDirection.clone().normalize();
    const len = 48 + oc * 16;
    const width = 4.2 + oc * 3.0;
    const dmg = Math.round((280 + cursesSpent * 55) * (1 + oc * 1.1) * this.dmgMult(ctx));

    ctx.setPlayerPose('world_release');
    ctx.triggerPlayerRecoil(0.5);
    ctx.vfx.spawnUzumakiVortex?.(ctx.castOrigin, dir, width, len);
    ctx.vfx.spawnEnergyBeam(ctx.castOrigin, dir, len, width * 0.58, 0x18181b, 0xeab308, 0.45);
    ctx.vfx.triggerImpactFlash(0.24, 'world');
    ctx.audio.playWorldSlash();
    ctx.triggerHitStop(0.09);
    ctx.addTrauma(0.85);

    const end = ctx.castOrigin.clone().addScaledVector(dir, len);
    for (const t of ctx.targets) {
      if (!t.isAlive) continue;
      const hit = segmentHitsCylinder(ctx.castOrigin, end, t, width * 0.55);
      if (!hit) continue;
      t.applyKnockback?.(dir, 26 + oc * 12);
      const res = t.takeDamage(dmg, 'world_slash', hit); // Bypasses Boss adaptation!
      ctx.vfx.spawnDamagePopup(hit, `${res.dealt} UZUMAKI!`, 'world');
      if (!t.isPillar) {
        if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
          this.domainMeter = Math.min(100, this.domainMeter + 14);
        }
        ctx.registerComboHit(res.killed);
      }
      if (res.killed) ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 1.4);
    }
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
    const t = this.activeAbsorbTarget ?? this.candidateTarget;
    return {
      techniqueId: this.id,
      techniqueName: this.name,
      kanji: this.kanji,
      meta: this.meta,
      cleaveInRange: Boolean(t && t.isAlive),
      cleaveTargetName: t ? `${t.name} (Stock: ${this.stockpiledCurses})` : '',
      cleaveTargetArmor: t?.armor ?? 0,
      cleaveTargetIsPillar: Boolean(t?.isPillar),
      cleaveHolding: Boolean(this.activeAbsorbTarget),
      cleaveProgress: this.absorbProgress,
      cleaveInSweetSpot: false,
      furnaceMeter: this.dragonMeter,
      fireArrowReady: this.dragonMeter >= 50,
      fireArrowCharging: this.dragonCharging,
      fireArrowCharge: this.dragonOvercharge,
      worldSlashMeter: this.uzumakiMeter,
      worldSlashReady: this.uzumakiMeter >= 100 && !this.uzumakiCharging,
      worldSlashChanting: this.uzumakiCharging,
      special2Charge: this.uzumakiOvercharge,
      chantStage: this.uzumakiCharging ? 2 : 0,
      stockpileCount: this.stockpiledCurses,
      zoneTimer: this.zoneTimer,
      domainMeter: this.domainMeter,
      domainReady: this.domainMeter >= 100 && this.domainBurnoutRemaining <= 0,
      domainActive: this.domainActive,
      domainTimeRemaining: this.domainRemaining,
      domainBurnoutRemaining: this.domainBurnoutRemaining,
      dismantleCooldownRatio: Math.max(0, this.swarmCooldown / 0.24),
    };
  }

  public reset(): void {
    for (const o of this.swarm) o.visual.remove();
    this.swarm.length = 0;
    this.swarmCooldown = 0;
    this.primaryHeld = false;
    this.secondaryHeld = false;
    this.activeAbsorbTarget?.setPinned?.(false);
    this.activeAbsorbTarget = null;
    this.candidateTarget = null;
    this.absorbProgress = 0;
    this.stockpiledCurses = 2;
    this.dragonMeter = 60;
    this.dragonCharging = false;
    this.dragonOvercharge = 0;
    this.uzumakiMeter = 0;
    this.uzumakiCharging = false;
    this.uzumakiOvercharge = 0;
    this.domainMeter = 0;
    this.domainActive = false;
    this.domainRemaining = 0;
    this.domainBurnoutRemaining = 0;
  }
}
