import * as THREE from 'three';

export type DomainClashPhase = 'none' | 'enemy_domain' | 'clashing' | 'player_won' | 'enemy_won';

export interface DomainClashEvent {
  type: 'player_won' | 'enemy_won' | 'enemy_domain_ended' | 'enemy_tick';
  ownerId: string;
  center: THREE.Vector3;
}

/**
 * Manages Enemy Domain Expansions (e.g. Coffin of the Iron Mountain, Self-Embodiment of Perfection)
 * and interactive Domain Clashes (領域の押し合い) when the player expands their own Domain.
 */
export class DomainClashSystem {
  public phase: DomainClashPhase = 'none';
  public ownerId = '';
  public titleJp = '';
  public titleEn = '';
  public enemyColorHex = 0xff5a1f;
  public playerColorHex = 0xff2647;
  public readonly center = new THREE.Vector3();
  public radius = 26;

  /** 0..100 tug-of-war meter during 'clashing' (100 = player wins, 0 = enemy wins) */
  public clashBalance = 50;
  public remaining = 0;
  private tickTimer = 0;
  private resolveBannerTimer = 0;

  public isEnemyDomainActive(): boolean {
    return this.phase === 'enemy_domain' || this.phase === 'clashing';
  }

  public isClashing(): boolean {
    return this.phase === 'clashing';
  }

  public startEnemyDomain(
    ownerId: string,
    center: THREE.Vector3,
    radius: number,
    titleJp: string,
    titleEn: string,
    enemyColorHex: number,
    duration = 11.0,
  ): boolean {
    if (this.phase === 'enemy_domain' || this.phase === 'clashing') return false;
    this.phase = 'enemy_domain';
    this.ownerId = ownerId;
    this.center.copy(center);
    this.radius = radius;
    this.titleJp = titleJp;
    this.titleEn = titleEn;
    this.enemyColorHex = enemyColorHex;
    this.remaining = duration;
    this.tickTimer = 0.6;
    this.clashBalance = 50;
    return true;
  }

  /** Called when the player activates Domain Expansion while an Enemy Domain is active. */
  public triggerClash(playerColorHex: number): boolean {
    if (this.phase !== 'enemy_domain') return false;
    this.phase = 'clashing';
    this.playerColorHex = playerColorHex;
    this.clashBalance = 52;
    this.remaining = Math.max(this.remaining, 7.5);
    return true;
  }

  /** Player hits, combos, or rapid casts push the Domain Clash bar toward 100%. */
  public pushPlayerAdvantage(amount: number): void {
    if (this.phase !== 'clashing') return;
    this.clashBalance = Math.min(100, this.clashBalance + amount);
  }

  /** Cancel enemy domain immediately if the boss dies. */
  public cancelIfOwnerDead(ownerId: string): void {
    if (this.ownerId === ownerId && (this.phase === 'enemy_domain' || this.phase === 'clashing')) {
      this.reset();
    }
  }

  public update(dt: number, playerPos: THREE.Vector3, simpleDomainActive: boolean): DomainClashEvent | null {
    if (this.phase === 'player_won' || this.phase === 'enemy_won') {
      this.resolveBannerTimer -= dt;
      if (this.resolveBannerTimer <= 0) {
        this.phase = 'none';
      }
      return null;
    }

    if (this.phase === 'none') return null;

    this.remaining -= dt;

    if (this.phase === 'clashing') {
      if (this.clashBalance >= 100) {
        this.phase = 'player_won';
        this.resolveBannerTimer = 2.0;
        return { type: 'player_won', ownerId: this.ownerId, center: this.center.clone() };
      }
      // Enemy continuously presses the clash toward 0; player hits push it to 100
      this.clashBalance = Math.max(0, this.clashBalance - 11.5 * dt);
      if (this.clashBalance <= 0) {
        this.phase = 'enemy_won';
        this.resolveBannerTimer = 2.0;
        return { type: 'enemy_won', ownerId: this.ownerId, center: this.center.clone() };
      }
      if (this.remaining <= 0) {
        const won = this.clashBalance >= 50;
        this.phase = won ? 'player_won' : 'enemy_won';
        this.resolveBannerTimer = 2.0;
        return {
          type: won ? 'player_won' : 'enemy_won',
          ownerId: this.ownerId,
          center: this.center.clone(),
        };
      }
      return null;
    }

    // Uncontested enemy_domain: sure-hit ticks unless player is protected by Simple Domain!
    this.tickTimer -= dt;
    if (this.remaining <= 0) {
      const owner = this.ownerId;
      const c = this.center.clone();
      this.phase = 'none';
      return { type: 'enemy_domain_ended', ownerId: owner, center: c };
    }

    if (this.tickTimer <= 0) {
      this.tickTimer = 0.85;
      const dist = Math.hypot(playerPos.x - this.center.x, playerPos.z - this.center.z);
      if (dist <= this.radius && !simpleDomainActive) {
        return { type: 'enemy_tick', ownerId: this.ownerId, center: this.center.clone() };
      }
    }

    return null;
  }

  public reset(): void {
    this.phase = 'none';
    this.ownerId = '';
    this.titleJp = '';
    this.titleEn = '';
    this.clashBalance = 50;
    this.remaining = 0;
    this.tickTimer = 0;
    this.resolveBannerTimer = 0;
  }
}
