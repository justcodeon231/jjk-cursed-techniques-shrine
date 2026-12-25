import * as THREE from 'three';
import type {
  CursedTechnique,
  SorcererAbilityMeta,
  TechniqueContext,
  TechniqueHudState,
} from './CursedTechnique';
import { DOMAIN_BURNOUT_DURATION, DOMAIN_RADIUS, distToTargetSurface } from './ShrineTechnique';

interface ActiveBlueOrb {
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  life: number;
  visual: { id: number; update(pos: THREE.Vector3, scale?: number): void; remove(): void };
}

interface ActivePurpleSphere {
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  radius: number;
  damage: number;
  life: number;
  hitIds: Set<string>;
  visual: { id: number; update(pos: THREE.Vector3, scale?: number): void; remove(): void };
}

export const GOJO_META: SorcererAbilityMeta = {
  sorcererId: 'gojo',
  sorcererName: 'Satoru Gojo',
  techniqueName: 'Limitless',
  kanji: '無下限',
  primary: { kanji: '蒼', label: 'BLUE', accentHex: '#38bdf8' },
  secondary: { kanji: '赫', label: 'RED', accentHex: '#ff2647' },
  special1: { kanji: '無', label: 'INFINITY', accentHex: '#7dd3fc' },
  special2: { kanji: '茈', label: 'PURPLE', accentHex: '#c084fc' },
  domain: { kanji: '領域', label: 'VOID', accentHex: '#38bdf8' },
};

/**
 * Satoru Gojo — Limitless (無下限):
 * - Lapse: Blue (蒼): Gravity singularity orb that pulls enemies inward & crushes them
 * - Reversal: Red (赫): Hold-to-Overcharge crimson blast launching enemies backward as ragdolls
 * - Infinity Shield (無): 5s spatial invulnerability barrier
 * - Hollow Purple (茈): Hold-to-Overcharge massive erasing sphere (CE drain -> 1.0x..2.3x scale & damage)
 * - Unlimited Void (領域): Freezes/stuns all enemies in 26m for 8s + 1.5x vulnerability
 */
export class GojoTechnique implements CursedTechnique {
  public readonly id = 'gojo' as const;
  public readonly name = 'Limitless';
  public readonly kanji = '無下限';
  public readonly accentColor = 0x38bdf8;
  public readonly meta = GOJO_META;

  private readonly blues: ActiveBlueOrb[] = [];
  private readonly purples: ActivePurpleSphere[] = [];
  private blueCooldown = 0;
  private primaryHeld = false;

  private redCharging = false;
  private redOvercharge = 0;

  public infinityMeter = 100;
  public purpleMeter = 0;
  private purpleCharging = false;
  private purpleOvercharge = 0;

  public zoneTimer = 0;
  public domainMeter = 0;
  private domainActive = false;
  private domainRemaining = 0;
  public domainBurnoutRemaining = 0;

  public setMaxPower(): void {
    this.domainBurnoutRemaining = 0;
    this.domainMeter = 100;
    this.infinityMeter = 100;
    this.purpleMeter = 100;
  }

  public addBonusHeat(amount: number): void {
    this.infinityMeter = Math.min(100, this.infinityMeter + amount);
  }

  private dmgMult(ctx: TechniqueContext): number {
    return ctx.vows.allDamageMult * (this.zoneTimer > 0 ? 1.2 : 1.0);
  }

  public onPrimaryStart(ctx: TechniqueContext): void {
    this.primaryHeld = true;
    if (!this.redCharging && !this.purpleCharging && this.blueCooldown <= 0) {
      this.fireBlue(ctx);
    }
  }

  public onPrimaryEnd(): void {
    this.primaryHeld = false;
  }

  public onSecondaryStart(ctx: TechniqueContext): void {
    if (this.redCharging || this.purpleCharging) return;
    this.redCharging = true;
    this.redOvercharge = 0;
    ctx.setPlayerPose('cleave_hold');
    ctx.audio.startCleaveHold();
  }

  public onSecondaryEnd(ctx: TechniqueContext): void {
    if (!this.redCharging) return;
    this.fireRed(ctx);
  }

  public onFireArrowStart(ctx: TechniqueContext): void {
    if (this.infinityMeter < 50) return;
    this.infinityMeter = 0;
    ctx.setPlayerInvuln(5.0);
    ctx.vfx.spawnShockwaveRing(ctx.playerPos, 6.0, 0x38bdf8);
    ctx.vfx.spawnDamagePopup(
      ctx.playerPos.clone().add(new THREE.Vector3(0, 2.2, 0)),
      '無下限 INFINITY',
      'dismantle',
    );
    ctx.audio.playChantBeat(3);
  }

  public onFireArrowEnd(): void {
    /* instant activation */
  }

  public onWorldSlashStart(ctx: TechniqueContext): void {
    if (this.purpleMeter < 100 || this.purpleCharging) return;
    if (this.redCharging) {
      this.redCharging = false;
      ctx.audio.stopCleaveHold();
    }
    this.purpleCharging = true;
    this.purpleOvercharge = 0;
    ctx.setPlayerPose('world_chant');
    ctx.vfx.triggerChantBanner(1, '九綱・偏光・烏と声明 — HOLLOW PURPLE');
    ctx.audio.playChantBeat(2);
  }

  public onWorldSlashEnd(ctx: TechniqueContext): void {
    if (!this.purpleCharging) return;
    this.fireHollowPurple(ctx);
  }

  public onDomainActivate(ctx: TechniqueContext): boolean {
    if (this.domainActive || this.domainBurnoutRemaining > 0 || this.domainMeter < 100) return false;
    this.domainMeter = 0;
    this.domainActive = true;
    this.domainRemaining = Math.max(5.5, 8.0 + ctx.vows.domainDurationDelta);

    ctx.setPlayerPose('domain');
    ctx.triggerHitStop(0.1);
    ctx.addTrauma(0.65);
    ctx.vfx.triggerImpactFlash(0.24, 'world');
    ctx.vfx.triggerDomainBanner(true, '領域展開 ・ 無量空処', 'DOMAIN EXPANSION: UNLIMITED VOID');
    ctx.vfx.spawnDomainMonument(ctx.playerPos, DOMAIN_RADIUS, 0x38bdf8);
    ctx.audio.playDomainExpansion();

    // Freeze/stun all enemies within 26m and apply 1.5x vulnerability!
    for (const t of ctx.targets) {
      if (!t.isAlive || t.isPillar) continue;
      if (distToTargetSurface(ctx.playerPos, t) <= DOMAIN_RADIUS) {
        t.applyStun?.(this.domainRemaining);
        t.setDamageVuln?.(1.5, this.domainRemaining);
      }
    }
    return true;
  }

  public update(dt: number, ctx: TechniqueContext): void {
    this.blueCooldown = Math.max(0, this.blueCooldown - dt);
    this.zoneTimer = Math.max(0, this.zoneTimer - dt);
    this.domainBurnoutRemaining = Math.max(0, this.domainBurnoutRemaining - dt);
    this.infinityMeter = Math.min(100, this.infinityMeter + 7 * dt);

    // Hold-to-Overcharge Reversal: Red (drains CE while scaling knockback & damage)
    if (this.redCharging) {
      ctx.setPlayerPose('cleave_hold');
      if (ctx.infiniteCe || ctx.consumeCe(24 * dt)) {
        this.redOvercharge = Math.min(1, this.redOvercharge + dt / 1.45);
        ctx.audio.updateCleaveHold(this.redOvercharge, dt);
      } else {
        this.fireRed(ctx);
      }
      if (this.redOvercharge >= 1) this.fireRed(ctx);
    }

    // Hold-to-Overcharge Hollow Purple (drains 34 CE/sec -> up to 200% Hollow Purple!)
    if (this.purpleCharging) {
      ctx.setPlayerPose('world_chant');
      if (ctx.infiniteCe || ctx.consumeCe(34 * dt)) {
        this.purpleOvercharge = Math.min(1, this.purpleOvercharge + dt / 1.5);
        ctx.vfx.updateWorldSlashTelegraph(true, ctx.castOrigin, ctx.aimDirection, this.purpleOvercharge, 0xc084fc);
      } else {
        this.fireHollowPurple(ctx);
      }
      if (this.purpleOvercharge >= 1) this.fireHollowPurple(ctx);
    } else {
      ctx.vfx.updateWorldSlashTelegraph(false, ctx.castOrigin, ctx.aimDirection, 0);
    }

    if (this.primaryHeld && !this.redCharging && !this.purpleCharging && this.blueCooldown <= 0) {
      this.fireBlue(ctx);
    }

    // Update Lapse: Blue gravity orbs
    for (let i = this.blues.length - 1; i >= 0; i--) {
      const b = this.blues[i];
      b.life -= dt;
      b.pos.addScaledVector(b.dir, 14 * dt);
      b.visual.update(b.pos, 1 + Math.sin(b.life * 12) * 0.12);

      for (const t of ctx.targets) {
        if (!t.isAlive) continue;
        const d = distToTargetSurface(b.pos, t);
        if (d < 9.5) {
          t.applyPull?.(b.pos, 10.5, dt);
          if (d < 2.2 && Math.random() < dt * 7) {
            const res = t.takeDamage(Math.round(18 * this.dmgMult(ctx)), 'dismantle', b.pos);
            if (!t.isPillar) {
              this.purpleMeter = Math.min(100, this.purpleMeter + 4 * ctx.vows.worldChargeGainMult);
              if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
                this.domainMeter = Math.min(100, this.domainMeter + 2.5 * ctx.vows.domainGainMult);
              }
              ctx.registerComboHit(res.killed);
            }
            if (res.killed) ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 0.8);
          }
        }
      }

      if (b.life <= 0) {
        b.visual.remove();
        this.blues.splice(i, 1);
      }
    }

    // Update Hollow Purple erasing spheres
    for (let i = this.purples.length - 1; i >= 0; i--) {
      const p = this.purples[i];
      p.life -= dt;
      p.pos.addScaledVector(p.dir, 32 * dt);
      p.visual.update(p.pos);

      for (const t of ctx.targets) {
        if (!t.isAlive || p.hitIds.has(t.id)) continue;
        if (distToTargetSurface(p.pos, t) <= p.radius) {
          p.hitIds.add(t.id);
          const hitPos = t.position.clone().add(new THREE.Vector3(0, t.height * 0.5, 0));
          t.applyKnockback?.(p.dir, 26);
          const res = t.takeDamage(p.damage, 'world_slash', hitPos); // Bypasses armor & Boss adaptation!
          ctx.vfx.spawnHitSparks(hitPos, 0xc084fc, 16);
          ctx.vfx.spawnDamagePopup(hitPos, `${res.dealt} 茈 PURPLE!`, 'world');
          if (!t.isPillar) {
            if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
              this.domainMeter = Math.min(100, this.domainMeter + 12);
            }
            ctx.registerComboHit(res.killed);
          }
          if (res.killed) ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 1.4);
        }
      }

      if (p.life <= 0) {
        p.visual.remove();
        this.purples.splice(i, 1);
      }
    }

    if (this.domainActive) {
      this.domainRemaining -= dt;
      ctx.vfx.updateDomainVisuals(true, Math.max(0, this.domainRemaining), 8.0, 0x091a30);
      if (this.domainRemaining <= 0) {
        this.domainActive = false;
        this.domainBurnoutRemaining = DOMAIN_BURNOUT_DURATION;
        ctx.vfx.triggerDomainBanner(false);
        ctx.audio.stopDomainAmbience();
      }
    }
  }

  private fireBlue(ctx: TechniqueContext): void {
    if (!ctx.consumeCe(10)) return;
    this.blueCooldown = 0.55;
    const dir = ctx.aimDirection.clone().normalize();
    const origin = ctx.castOrigin.clone().addScaledVector(dir, 1.0);
    const visual = ctx.vfx.spawnEnergyOrbMesh(origin, 0x38bdf8, 0xffffff, 0.72);
    this.blues.push({ pos: origin, dir, life: 2.2, visual });
    ctx.setPlayerPose('slash_right');
    ctx.audio.playDismantle(1.3);
  }

  private fireRed(ctx: TechniqueContext): void {
    const oc = this.redOvercharge;
    this.redCharging = false;
    this.redOvercharge = 0;
    ctx.audio.stopCleaveHold();

    const dir = ctx.aimDirection.clone().normalize();
    const blastPos = ctx.castOrigin.clone().addScaledVector(dir, 6.5);
    const blastR = 7.5 + oc * 5.5;
    const dmg = Math.round(135 * (1 + oc * 1.35) * this.dmgMult(ctx));

    ctx.setPlayerPose('fire_release');
    ctx.triggerPlayerRecoil(0.35 + oc * 0.3);
    ctx.vfx.spawnShockwaveRing(blastPos, blastR, 0xff2647);
    ctx.vfx.spawnEnergyBeam(ctx.castOrigin, dir, 9 + oc * 6, 0.7 + oc * 0.7, 0xff2647, 0xffffff, 0.25);
    ctx.audio.playCleaveDetonate(0.6 + oc * 0.4);
    ctx.triggerHitStop(0.055);
    ctx.addTrauma(0.4 + oc * 0.35);

    for (const t of ctx.targets) {
      if (!t.isAlive) continue;
      if (distToTargetSurface(blastPos, t) <= blastR) {
        const hitPos = t.position.clone().add(new THREE.Vector3(0, t.height * 0.5, 0));
        t.applyKnockback?.(dir, 22 + oc * 16);
        const res = t.takeDamage(dmg, 'cleave', hitPos);
        ctx.vfx.spawnDamagePopup(hitPos, oc >= 0.65 ? `${res.dealt} MAX RED!` : `${res.dealt} 赫`, 'cleave');
        if (!t.isPillar) {
          this.purpleMeter = Math.min(100, this.purpleMeter + 22 * ctx.vows.worldChargeGainMult);
          if (this.domainBurnoutRemaining <= 0 && !this.domainActive) {
            this.domainMeter = Math.min(100, this.domainMeter + 10 * ctx.vows.domainGainMult);
          }
          ctx.registerComboHit(res.killed);
        }
        if (res.killed) ctx.vfx.spawnDicedShatter(t, Boolean(t.isPillar), 1.1);
      }
    }
  }

  private fireHollowPurple(ctx: TechniqueContext): void {
    const oc = this.purpleOvercharge;
    this.purpleMeter = 0;
    this.purpleCharging = false;
    this.purpleOvercharge = 0;
    ctx.vfx.triggerChantBanner(0);
    ctx.vfx.updateWorldSlashTelegraph(false, ctx.castOrigin, ctx.aimDirection, 0);

    const dir = ctx.aimDirection.clone().normalize();
    const radius = 3.2 + oc * 2.8;
    const damage = Math.round(420 * (1 + oc * 1.25) * this.dmgMult(ctx));
    const origin = ctx.castOrigin.clone().addScaledVector(dir, 2.0);
    const visual = ctx.vfx.spawnEnergyOrbMesh(origin, 0xc084fc, 0xffffff, radius * 0.65);

    this.purples.push({ pos: origin, dir, radius, damage, life: 2.0, hitIds: new Set(), visual });
    ctx.setPlayerPose('world_release');
    ctx.triggerPlayerRecoil(0.55);
    ctx.triggerHitStop(0.09);
    ctx.vfx.triggerImpactFlash(0.24, 'world');
    ctx.audio.playWorldSlash();
    ctx.addTrauma(0.85);
  }

  public getHudState(): TechniqueHudState {
    return {
      techniqueId: this.id,
      techniqueName: this.name,
      kanji: this.kanji,
      meta: this.meta,
      cleaveInRange: true,
      cleaveTargetName: 'REVERSAL: RED',
      cleaveTargetArmor: 0,
      cleaveTargetIsPillar: false,
      cleaveHolding: this.redCharging,
      cleaveProgress: this.redOvercharge,
      cleaveInSweetSpot: this.redOvercharge >= 0.8,
      furnaceMeter: this.infinityMeter,
      fireArrowReady: this.infinityMeter >= 50,
      fireArrowCharging: false,
      fireArrowCharge: 0,
      worldSlashMeter: this.purpleMeter,
      worldSlashReady: this.purpleMeter >= 100 && !this.purpleCharging,
      worldSlashChanting: this.purpleCharging,
      special2Charge: this.purpleOvercharge,
      chantStage: this.purpleCharging ? 2 : 0,
      stockpileCount: 0,
      zoneTimer: this.zoneTimer,
      domainMeter: this.domainMeter,
      domainReady: this.domainMeter >= 100 && this.domainBurnoutRemaining <= 0,
      domainActive: this.domainActive,
      domainTimeRemaining: this.domainRemaining,
      domainBurnoutRemaining: this.domainBurnoutRemaining,
      dismantleCooldownRatio: Math.max(0, this.blueCooldown / 0.55),
    };
  }

  public reset(): void {
    for (const b of this.blues) b.visual.remove();
    this.blues.length = 0;
    for (const p of this.purples) p.visual.remove();
    this.purples.length = 0;
    this.blueCooldown = 0;
    this.primaryHeld = false;
    this.redCharging = false;
    this.redOvercharge = 0;
    this.infinityMeter = 100;
    this.purpleMeter = 0;
    this.purpleCharging = false;
    this.purpleOvercharge = 0;
    this.domainMeter = 0;
    this.domainActive = false;
    this.domainRemaining = 0;
    this.domainBurnoutRemaining = 0;
  }
}
