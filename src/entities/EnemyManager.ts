import * as THREE from 'three';
import { Enemy, type EnemyKind } from './Enemy';

/**
 * Manages Wave Survival escalation (including Adapting Special-Grade Bosses every 3rd wave,
 * pausing between waves for Binding Vow selection) and Sandbox Dojo spawners.
 */
export class EnemyManager {
  public readonly enemies: Enemy[] = [];
  private nextId = 1;
  private readonly labelsContainer: HTMLElement | null;

  public wave = 1;
  private awaitingVow = false;
  private waveDelayTimer = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.labelsContainer = document.getElementById('world-labels');
  }

  public spawn(kind: EnemyKind, pos: THREE.Vector3, hpScale = 1): Enemy {
    const enemy = new Enemy(`curse_${this.nextId++}`, kind, pos, this.labelsContainer, hpScale);
    this.enemies.push(enemy);
    this.scene.add(enemy.group);
    return enemy;
  }

  public spawnInFront(kind: EnemyKind, playerPos: THREE.Vector3, forward: THREE.Vector3, dist = 9): Enemy {
    const pos = playerPos.clone().addScaledVector(forward, dist);
    pos.y = 0;
    pos.x = Math.max(-28, Math.min(28, pos.x + (Math.random() - 0.5) * 3.5));
    pos.z = Math.max(-28, Math.min(28, pos.z + (Math.random() - 0.5) * 3.5));
    return this.spawn(kind, pos);
  }

  public clearAll(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.group);
      e.dispose();
    }
    this.enemies.length = 0;
    this.waveDelayTimer = 0;
    this.awaitingVow = false;
  }

  public clearLiveNonDummies(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.isDummy) {
        this.scene.remove(e.group);
        e.dispose();
        this.enemies.splice(i, 1);
      }
    }
  }

  public setupSandbox(): void {
    this.clearAll();
    this.wave = 0;
    this.spawn('armored_dummy', new THREE.Vector3(0, 0, -0.4));
    this.spawn('dummy', new THREE.Vector3(-5.8, 0, -7.2));
    this.spawn('armored_dummy', new THREE.Vector3(5.8, 0, -7.2));
    this.spawn('dummy', new THREE.Vector3(0, 0, -14.5));
  }

  public startWaveSurvival(playerPos = new THREE.Vector3()): void {
    this.clearAll();
    this.wave = 1;
    this.awaitingVow = false;
    this.spawnWave(1, playerPos, false);
  }

  public startNextWaveAfterVow(playerPos = new THREE.Vector3(), isInfinite = false): void {
    this.awaitingVow = false;
    this.wave++;
    this.spawnWave(this.wave, playerPos, isInfinite);
  }

  private spawnWave(waveNum: number, centerPos: THREE.Vector3, isInfinite: boolean): void {
    const isBossWave = waveNum % 3 === 0;
    const place = (kind: EnemyKind, idx: number, total: number, radius: number, hpScale = 1) => {
      const angle = (idx / Math.max(1, total)) * Math.PI * 2 + Math.random() * 0.4;
      const pos = new THREE.Vector3(
        centerPos.x + Math.cos(angle) * radius,
        0,
        centerPos.z + Math.sin(angle) * radius - (isInfinite ? 0 : 4),
      );
      if (!isInfinite) {
        pos.x = Math.max(-28, Math.min(28, pos.x));
        pos.z = Math.max(-28, Math.min(28, pos.z));
      }
      this.spawn(kind, pos, hpScale);
    };

    if (isBossWave) {
      const bossScale = 1 + (Math.floor(waveNum / 3) - 1) * 0.35;
      this.spawn('boss', new THREE.Vector3(centerPos.x, 0, centerPos.z - 16), bossScale);
      for (let i = 0; i < 2; i++) place('agile', i, 2, 16);
      return;
    }

    const gruntCount = 3 + Math.min(6, waveNum);
    const armoredCount = Math.min(4, Math.ceil(waveNum * 0.6));
    const agileCount = waveNum >= 2 ? Math.min(4, waveNum - 1) : 0;

    for (let i = 0; i < gruntCount; i++) place('grunt', i, gruntCount, 15 + Math.random() * 5);
    for (let i = 0; i < armoredCount; i++) place('armored', i, armoredCount, 19 + Math.random() * 4);
    for (let i = 0; i < agileCount; i++) place('agile', i, agileCount, 17 + Math.random() * 5);
  }

  public isEnemyStrikingNear(playerPos: THREE.Vector3): boolean {
    return this.enemies.some((e) => e.isTelegraphingNear(playerPos));
  }

  public update(
    dt: number,
    mode: 'survival' | 'sandbox' | 'menu',
    playerPos: THREE.Vector3,
    arenaHalfSize: number,
    onAttackPlayer: (dmg: number) => void,
    onWaveCleared: (clearedWave: number) => void,
    isInfiniteArena = false,
  ): void {
    let livingNonDummies = 0;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.update(dt, playerPos, arenaHalfSize, onAttackPlayer, isInfiniteArena);
      if (e.isAlive && !e.isDummy) livingNonDummies++;
      if (e.isReadyToRemove()) {
        this.scene.remove(e.group);
        e.dispose();
        this.enemies.splice(i, 1);
      }
    }

    if (mode === 'survival' && !this.awaitingVow) {
      if (livingNonDummies === 0) {
        this.waveDelayTimer += dt;
        if (this.waveDelayTimer >= 0.9) {
          this.waveDelayTimer = 0;
          this.awaitingVow = true;
          onWaveCleared(this.wave);
        }
      }
    }
  }

  public projectLabels(camera: THREE.PerspectiveCamera, width: number, height: number): void {
    for (const e of this.enemies) {
      e.projectLabel(camera, width, height);
    }
  }
}
