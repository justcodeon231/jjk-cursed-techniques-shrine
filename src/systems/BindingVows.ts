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
  apply(mod: VowModifiers): void;
}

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
  {
    id: 'twin_blade',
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
    id: 'black_sparks',
    name: 'Sparks of Black',
    kanji: '黒閃',
    boon: 'Wider Black Flash sweet spot (78–99%) & Zone lasts +5s',
    price: '-22% passive CE regen',
    apply: (m) => {
      m.blackFlashMinProgress = Math.min(m.blackFlashMinProgress, 0.78);
      m.zoneDurationBonus += 5.0;
      m.ceRegenMult *= 0.78;
    },
  },
  {
    id: 'bloodthirsty_shrine',
    name: 'Bloodthirsty Shrine',
    kanji: '血廚',
    boon: 'Exorcising curses restores +10 Vitality',
    price: 'Domain meter charges 15% slower',
    apply: (m) => {
      m.healOnKill += 10;
      m.domainGainMult *= 0.85;
    },
  },
  {
    id: 'overwhelming_aura',
    name: 'Overwhelming Aura',
    kanji: '圧迫',
    boon: 'Cursed Step cooldown -40% & dashing grants +16 Furnace Heat',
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

  public reset(): void {
    this.chosen.length = 0;
    this.modifiers = createDefaultVowModifiers();
  }

  public getChosen(): readonly BindingVow[] {
    return this.chosen;
  }

  public rollChoices(count = 3): BindingVow[] {
    const pickedIds = new Set(this.chosen.map((v) => v.id));
    const available = BINDING_VOW_POOL.filter((v) => !pickedIds.has(v.id));
    const pool = available.length >= count ? [...available] : [...BINDING_VOW_POOL];
    const result: BindingVow[] = [];
    while (result.length < count && pool.length > 0) {
      const idx = Math.floor(Math.random() * pool.length);
      result.push(pool.splice(idx, 1)[0]);
    }
    return result;
  }

  public selectVow(vowId: string): BindingVow | null {
    const vow = BINDING_VOW_POOL.find((v) => v.id === vowId) ?? null;
    if (!vow) return null;
    this.chosen.push(vow);
    this.recompute();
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
