import type { SorcererId } from '../techniques/CursedTechnique';

export interface VowModifiers {
  dismantleDouble: boolean;
  dismantleDamageMult: number;
  dismantleExtraCeCost: number;
  cleaveRangeBonus: number;
  cleaveChargeSpeedMult: number;
  cleaveCeDrainMult: number;
  fireRadiusMult: number;
  furnaceGainMult: number;
  domainDurationDelta: number;
  domainGainMult: number;
  worldChargeGainMult: number;
  worldChantSpeedMult: number;
  allDamageMult: number;
  enemyDamageTakenMult: number;
  blackFlashMinProgress: number;
  zoneDurationBonus: number;
  ceRegenMult: number;
  healOnKill: number;
  dashCooldownMult: number;
  dashFurnaceBonus: number;
  maxHpMult: number;
  maxCeDelta: number;
}

export interface BindingVow {
  readonly id: string;
  readonly name: string;
  readonly kanji: string;
  readonly boon: string;
  readonly price: string;
  /** Undefined = universal vow; set to SorcererId for character-tailored vows */
  readonly sorcerer?: SorcererId;
  apply(mod: VowModifiers): void;
}

/** 5 to 10 minutes (300s - 600s) randomized interval so Binding Vows feel rare and narrative */
export const MIN_VOW_INTERVAL_SEC = 300;
export const MAX_VOW_INTERVAL_SEC = 600;

export function createDefaultVowModifiers(): VowModifiers {
  return {
    dismantleDouble: false,
    dismantleDamageMult: 1,
    dismantleExtraCeCost: 0,
    cleaveRangeBonus: 0,
    cleaveChargeSpeedMult: 1,
    cleaveCeDrainMult: 1,
    fireRadiusMult: 1,
    furnaceGainMult: 1,
    domainDurationDelta: 0,
    domainGainMult: 1,
    worldChargeGainMult: 1,
    worldChantSpeedMult: 1,
    allDamageMult: 1,
    enemyDamageTakenMult: 1,
    blackFlashMinProgress: 0.86,
    zoneDurationBonus: 0,
    ceRegenMult: 1,
    healOnKill: 0,
    dashCooldownMult: 1,
    dashFurnaceBonus: 0,
    maxHpMult: 1,
    maxCeDelta: 0,
  };
}

export const BINDING_VOW_POOL: BindingVow[] = [
  // ---- SUKUNA (Shrine) ----
  {
    id: 'twin_blade',
    sorcerer: 'sukuna',
    name: 'Vow of the Twin Blade',
    kanji: '双刃',
    boon: 'Dismantle always fires twin cross-slashes (+35% barrage output)',
    price: '-15% Max Vitality',
    apply: (m) => {
      m.dismantleDouble = true;
      m.maxHpMult *= 0.85;
    },
  },
  {
    id: 'crimson_palm',
    sorcerer: 'sukuna',
    name: 'Crimson Palm',
    kanji: '紅掌',
    boon: 'Cleave reach +1.6m and charges 30% faster',
    price: '+25% Cleave CE drain',
    apply: (m) => {
      m.cleaveRangeBonus += 1.6;
      m.cleaveChargeSpeedMult *= 1.3;
      m.cleaveCeDrainMult *= 1.25;
    },
  },
  {
    id: 'open_furnace',
    sorcerer: 'sukuna',
    name: 'Open Furnace',
    kanji: '開竈',
    boon: 'Fire Arrow blast radius +45% & Furnace charges 50% faster',
    price: 'Malevolent Shrine lasts -2s',
    apply: (m) => {
      m.fireRadiusMult *= 1.45;
      m.furnaceGainMult *= 1.5;
      m.domainDurationDelta -= 2.0;
    },
  },
  {
    id: 'chantless_edge',
    sorcerer: 'sukuna',
    name: 'Chantless Edge',
    kanji: '無詠',
    boon: 'World Cutting Slash charges 40% faster & chants 2x faster',
    price: 'Dismantle costs +2 CE',
    apply: (m) => {
      m.worldChargeGainMult *= 1.4;
      m.worldChantSpeedMult *= 2.0;
      m.dismantleExtraCeCost += 2;
    },
  },

  // ---- MODULO YUJI ITADORI ----
  {
    id: 'yuji_black_sparks',
    sorcerer: 'yuji',
    name: 'Blessed by the Sparks of Black',
    kanji: '黒閃',
    boon: 'Wider Black Flash window (76–99%) & Zone lasts +6s',
    price: '-18% passive CE regen',
    apply: (m) => {
      m.blackFlashMinProgress = Math.min(m.blackFlashMinProgress, 0.76);
      m.zoneDurationBonus += 6.0;
      m.ceRegenMult *= 0.82;
    },
  },
  {
    id: 'yuji_blood_convergence',
    sorcerer: 'yuji',
    name: 'Blood Convergence Pact',
    kanji: '穿血',
    boon: 'Piercing Blood charges 55% faster & deals +30% all damage',
    price: '-12% Max Vitality',
    apply: (m) => {
      m.furnaceGainMult *= 1.55;
      m.allDamageMult *= 1.3;
      m.maxHpMult *= 0.88;
    },
  },
  {
    id: 'yuji_soul_boundary',
    sorcerer: 'yuji',
    name: 'Soul Boundary Cleave',
    kanji: '魂捌',
    boon: 'Soul Cleave reach +1.8m & exorcisms restore +14 Vitality (RCT)',
    price: 'Domain charges 15% slower',
    apply: (m) => {
      m.cleaveRangeBonus += 1.8;
      m.healOnKill += 14;
      m.domainGainMult *= 0.85;
    },
  },

  // ---- SATORU GOJO ----
  {
    id: 'gojo_six_eyes',
    sorcerer: 'gojo',
    name: 'Six Eyes Precision',
    kanji: '六眼',
    boon: '+45% passive CE regen & +30 Max Cursed Energy',
    price: '-10% Max Vitality',
    apply: (m) => {
      m.ceRegenMult *= 1.45;
      m.maxCeDelta += 30;
      m.maxHpMult *= 0.9;
    },
  },
  {
    id: 'gojo_200_purple',
    sorcerer: 'gojo',
    name: '200% Hollow Incantation',
    kanji: '茈極',
    boon: 'Hollow Purple charges 45% faster & +30% technique power',
    price: 'Unlimited Void lasts -1.5s',
    apply: (m) => {
      m.worldChargeGainMult *= 1.45;
      m.allDamageMult *= 1.3;
      m.domainDurationDelta -= 1.5;
    },
  },
  {
    id: 'gojo_blue_singularity',
    sorcerer: 'gojo',
    name: 'Limitless Singularity',
    kanji: '蒼極',
    boon: 'Cursed Step cooldown -45% & Lapse Blue / Red output +25%',
    price: 'Enemies deal +20% damage through shields',
    apply: (m) => {
      m.dashCooldownMult *= 0.55;
      m.allDamageMult *= 1.25;
      m.enemyDamageTakenMult *= 1.2;
    },
  },

  // ---- MEGUMI FUSHIGURO ----
  {
    id: 'megumi_totality',
    sorcerer: 'megumi',
    name: 'Totality Inheritance',
    kanji: '玉犬',
    boon: '+35% Shikigami output & Nue charges 50% faster',
    price: '-12 Max Cursed Energy',
    apply: (m) => {
      m.allDamageMult *= 1.35;
      m.furnaceGainMult *= 1.5;
      m.maxCeDelta -= 12;
    },
  },
  {
    id: 'megumi_mahoraga_ritual',
    sorcerer: 'megumi',
    name: 'Sacred Treasure Ritual',
    kanji: '魔虚',
    boon: 'Mahoraga meter charges 55% faster & Chimera Shadow Garden +2s',
    price: 'Enemies deal +22% damage',
    apply: (m) => {
      m.worldChargeGainMult *= 1.55;
      m.domainDurationDelta += 2.0;
      m.enemyDamageTakenMult *= 1.22;
    },
  },
  {
    id: 'megumi_shadow_step',
    sorcerer: 'megumi',
    name: 'Shadow Pool Slip',
    kanji: '影步',
    boon: 'Cursed Step cooldown -45% & exorcisms heal +10 Vitality',
    price: '-15% passive CE regen',
    apply: (m) => {
      m.dashCooldownMult *= 0.55;
      m.healOnKill += 10;
      m.ceRegenMult *= 0.85;
    },
  },

  // ---- SUGURU GETO ----
  {
    id: 'geto_spirit_hoarder',
    sorcerer: 'geto',
    name: 'Spirit Hoarder Pact',
    kanji: '呪操',
    boon: 'Absorption reach +1.8m & Maximum Uzumaki charges 45% faster',
    price: '-14% Max Vitality',
    apply: (m) => {
      m.cleaveRangeBonus += 1.8;
      m.worldChargeGainMult *= 1.45;
      m.maxHpMult *= 0.86;
    },
  },
  {
    id: 'geto_dragon_scale',
    sorcerer: 'geto',
    name: 'Iridescent Dragon Scale',
    kanji: '虹龍',
    boon: 'Rainbow Dragon charges 55% faster & +28% cursed spirit damage',
    price: 'Womb Profusion lasts -1.5s',
    apply: (m) => {
      m.furnaceGainMult *= 1.55;
      m.allDamageMult *= 1.28;
      m.domainDurationDelta -= 1.5;
    },
  },
  {
    id: 'geto_relentless_swarm',
    sorcerer: 'geto',
    name: 'Parade of a Hundred Demons',
    kanji: '百鬼',
    boon: '+35% CE regen & Domain meter charges 30% faster',
    price: 'Enemies deal +20% damage',
    apply: (m) => {
      m.ceRegenMult *= 1.35;
      m.domainGainMult *= 1.3;
      m.enemyDamageTakenMult *= 1.2;
    },
  },

  // ---- UNIVERSAL BINDING VOWS ----
  {
    id: 'glass_sorcerer',
    name: 'Glass Sorcerer',
    kanji: '捨身',
    boon: '+35% damage on every Cursed Technique',
    price: 'Enemies deal +25% damage',
    apply: (m) => {
      m.allDamageMult *= 1.35;
      m.enemyDamageTakenMult *= 1.25;
    },
  },
  {
    id: 'bloodthirsty_shrine',
    name: 'Exorcist Momentum',
    kanji: '血勢',
    boon: 'Exorcising curses restores +12 Vitality',
    price: 'Domain meter charges 15% slower',
    apply: (m) => {
      m.healOnKill += 12;
      m.domainGainMult *= 0.85;
    },
  },
  {
    id: 'overwhelming_aura',
    name: 'Overwhelming Aura',
    kanji: '圧迫',
    boon: 'Cursed Step cooldown -40% & dashing grants +16 Special charge',
    price: '-12 Max Cursed Energy',
    apply: (m) => {
      m.dashCooldownMult *= 0.6;
      m.dashFurnaceBonus += 16;
      m.maxCeDelta -= 12;
    },
  },
];

export class BindingVowSystem {
  private readonly chosen: BindingVow[] = [];
  public modifiers: VowModifiers = createDefaultVowModifiers();
  /** Hidden random real-time survival timer (5–10 min = 300–600s) before next Binding Vow can manifest */
  public timeUntilNextVowSec = 0;

  constructor() {
    this.rollNextVowTimer();
  }

  public rollNextVowTimer(): number {
    this.timeUntilNextVowSec =
      MIN_VOW_INTERVAL_SEC + Math.random() * (MAX_VOW_INTERVAL_SEC - MIN_VOW_INTERVAL_SEC);
    return this.timeUntilNextVowSec;
  }

  public tickSurvivalTimer(dt: number): void {
    if (this.timeUntilNextVowSec > 0) {
      this.timeUntilNextVowSec = Math.max(0, this.timeUntilNextVowSec - dt);
    }
  }

  public isVowReadyToManifest(): boolean {
    return this.timeUntilNextVowSec <= 0;
  }

  public reset(): void {
    this.chosen.length = 0;
    this.modifiers = createDefaultVowModifiers();
    this.rollNextVowTimer();
  }

  public getChosen(): readonly BindingVow[] {
    return this.chosen;
  }

  /**
   * Rolls character-tailored Binding Vow choices: prioritizes vows designed specifically
   * for `sorcererId` plus universal vows (never offers another sorcerer's exclusive vows).
   */
  public rollChoices(count = 3, sorcererId?: SorcererId): BindingVow[] {
    const pickedIds = new Set(this.chosen.map((v) => v.id));
    const eligible = BINDING_VOW_POOL.filter(
      (v) => !v.sorcerer || !sorcererId || v.sorcerer === sorcererId,
    );
    const available = eligible.filter((v) => !pickedIds.has(v.id));
    const pool = available.length >= count ? [...available] : [...eligible];

    // Prefer at least 2 character-specific vows when available
    const specific = pool.filter((v) => v.sorcerer === sorcererId);
    const universal = pool.filter((v) => !v.sorcerer);
    const result: BindingVow[] = [];

    const drawFrom = (arr: BindingVow[]) => {
      if (arr.length === 0) return;
      const idx = Math.floor(Math.random() * arr.length);
      result.push(arr.splice(idx, 1)[0]);
    };

    while (result.length < Math.min(count, 2) && specific.length > 0) drawFrom(specific);
    const remainder = [...specific, ...universal];
    while (result.length < count && remainder.length > 0) drawFrom(remainder);
    return result;
  }

  public selectVow(vowId: string): BindingVow | null {
    const vow = BINDING_VOW_POOL.find((v) => v.id === vowId) ?? null;
    if (!vow) return null;
    this.chosen.push(vow);
    this.recompute();
    this.rollNextVowTimer();
    return vow;
  }

  private recompute(): void {
    const next = createDefaultVowModifiers();
    for (const v of this.chosen) {
      v.apply(next);
    }
    this.modifiers = next;
  }
}
