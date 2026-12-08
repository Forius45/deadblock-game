// Complete Project Zomboid Systems Module:
// - Professions & Traits (Character Creation)
// - 6-Part Body Health & Wound System (Scratches, Lacerations, Bites, Fractures, Dirty Bandages)
// - 7-Skill XP Progression System with Real Gameplay Bonuses
// - Stress, Boredom, Sickness, Helicopter Event & Power Outage

export const PROFESSIONS = {
  firefighter: {
    id: 'firefighter',
    name: 'Пожарный',
    icon: '🪓',
    cost: 0,
    desc: '+2 Ближний бой, +15 макс. HP, стартовый Пожарный топор.',
    skills: { melee: 2, carpentry: 1 },
    maxHpBonus: 15,
    starterItems: [
      { id: 'axe', count: 1 },
      { id: 'pistol', count: 1 },
      { id: 'ammo_pistol', count: 16 },
    ],
  },
  police: {
    id: 'police',
    name: 'Полицейский',
    icon: '🔫',
    cost: 0,
    desc: '+2 Стрельба, быстрее перезарядка, пистолет + 48 патронов.',
    skills: { aiming: 2, sneaking: 1 },
    reloadBonus: 0.25,
    starterItems: [
      { id: 'pistol', count: 1 },
      { id: 'ammo_pistol', count: 48 },
      { id: 'knife', count: 1 },
    ],
  },
  carpenter: {
    id: 'carpenter',
    name: 'Плотник',
    icon: '🔨',
    cost: 0,
    desc: '+2 Строительство, прочные баррикады, молоток, доски и гвозди.',
    skills: { carpentry: 2, melee: 1 },
    starterItems: [
      { id: 'hammer', count: 1 },
      { id: 'axe', count: 1 },
      { id: 'planks', count: 20 },
      { id: 'nails', count: 16 },
    ],
  },
  burglar: {
    id: 'burglar',
    name: 'Взломщик',
    icon: '🕵️',
    cost: 0,
    desc: '+2 Скрытность, тихий шаг, стартовая Монтировка и Нож.',
    skills: { sneaking: 2, foraging: 1 },
    stealthBonus: 0.22,
    starterItems: [
      { id: 'crowbar', count: 1 },
      { id: 'knife', count: 1 },
      { id: 'pistol', count: 1 },
      { id: 'ammo_pistol', count: 12 },
    ],
  },
  doctor: {
    id: 'doctor',
    name: 'Врач',
    icon: '🩺',
    cost: 0,
    desc: '+2 Медицина, ниже риск заражения, расширенная аптечка.',
    skills: { firstAid: 2, cooking: 1 },
    infectionResist: 0.45,
    starterItems: [
      { id: 'knife', count: 1 },
      { id: 'bandage', count: 5 },
      { id: 'antibiotics', count: 3 },
      { id: 'pills', count: 3 },
    ],
  },
  survivor: {
    id: 'survivor',
    name: 'Выживальщик',
    icon: '🌲',
    cost: 0,
    desc: '+2 Собирательство, +1 Кулинария, медленнее голод и жажда.',
    skills: { foraging: 2, cooking: 1 },
    metabolismBonus: 0.25,
    starterItems: [
      { id: 'axe', count: 1 },
      { id: 'pickaxe', count: 1 },
      { id: 'shovel', count: 1 },
      { id: 'raw_food', count: 3 },
    ],
  },
};

export const TRAITS = [
  { id: 'strong', name: 'Крепкий', points: -4, positive: true, desc: '+5 кг лимит веса, +15% урон в ближнем бою.' },
  { id: 'brave', name: 'Храбрый', points: -3, positive: true, desc: '-55% накопления паники рядом с зомби.' },
  { id: 'fast_learner', name: 'Способный', points: -3, positive: true, desc: '+50% к получаемому опыту всех навыков.' },
  { id: 'keen_hearing', name: 'Острый слух', points: -2, positive: true, desc: 'Дальше видимость зомби на радаре.' },
  { id: 'smoker', name: 'Курильщик', points: 3, positive: false, desc: 'Со временем растёт Стресс — снимается Сигаретами.' },
  { id: 'cowardly', name: 'Пугливый', points: 2, positive: false, desc: '+45% к росту паники (нужны Бета-блокаторы).' },
  { id: 'hearty_appetite', name: 'Обжора', points: 2, positive: false, desc: 'Голод тратится на 30% быстрее.' },
];

export const BODY_PARTS = [
  { id: 'head', name: 'Голова' },
  { id: 'torso', name: 'Торс' },
  { id: 'leftArm', name: 'Левая рука' },
  { id: 'rightArm', name: 'Правая рука' },
  { id: 'leftLeg', name: 'Левая нога' },
  { id: 'rightLeg', name: 'Правая нога' },
];

export const SKILL_DEFS = [
  { id: 'melee', name: 'Ближний бой', icon: '🪓', desc: '+10% урона в ближнем бою за уровень' },
  { id: 'aiming', name: 'Стрельба', icon: '🎯', desc: '-12% разброса и +8% урона огнестрела за уровень' },
  { id: 'carpentry', name: 'Строительство', icon: '🔨', desc: '+прочность баррикад и быстрее стройка' },
  { id: 'sneaking', name: 'Скрытность', icon: '🤫', desc: '-10% радиуса обнаружения зомби за уровень' },
  { id: 'firstAid', name: 'Медицина', icon: '🩺', desc: '+15% эффективности бинтов и ниже риск заражения' },
  { id: 'cooking', name: 'Кулинария', icon: '🍳', desc: '+15% сытности от приготовленной у костра еды' },
  { id: 'foraging', name: 'Собирательство', icon: '🌿', desc: 'Лучше находки при поиске на [G]' },
];

export class ZomboidState {
  constructor() {
    this.reset('firefighter', []);
  }

  reset(professionId = 'firefighter', traitIds = []) {
    this.professionId = PROFESSIONS[professionId] ? professionId : 'firefighter';
    this.traits = new Set(traitIds);
    const prof = this.getProfession();

    // Skills: level 0..5, xp 0..100 per level
    this.skills = {};
    for (const s of SKILL_DEFS) {
      this.skills[s.id] = {
        level: prof.skills?.[s.id] || 0,
        xp: 0,
      };
    }

    // 6-part PZ Body Health
    this.body = {};
    for (const bp of BODY_PARTS) {
      this.body[bp.id] = {
        wound: null, // null | 'scratch' | 'laceration' | 'bite' | 'fracture'
        bandaged: false,
        dirty: false,
        infected: false,
        healTimer: 0,
        dirtyTimer: 0,
      };
    }

    // Mental & physical PZ states
    this.stress = 0; // 0..100
    this.boredom = 0; // 0..100
    this.sickness = 0; // 0..100 (food poisoning / infection nausea)
    this.wetness = 0; // 0..100

    // Iconic PZ World Events
    this.helicopterTriggered = false;
    this.helicopterActiveTimer = 0;
    this.powerOutageTriggered = false;
  }

  getProfession() {
    return PROFESSIONS[this.professionId] || PROFESSIONS.firefighter;
  }

  hasTrait(id) {
    return this.traits.has(id);
  }

  getMaxHp() {
    return 100 + (this.getProfession().maxHpBonus || 0);
  }

  getMaxCarryWeight() {
    return 20 + (this.hasTrait('strong') ? 5 : 0);
  }

  getSkillLevel(skillId) {
    return this.skills[skillId]?.level || 0;
  }

  addSkillXp(skillId, amount, onLevelUp) {
    const sk = this.skills[skillId];
    if (!sk || sk.level >= 5) return;
    const mult = this.hasTrait('fast_learner') ? 1.5 : 1.0;
    sk.xp += amount * mult;
    while (sk.level < 5) {
      const needed = 60 + sk.level * 50;
      if (sk.xp < needed) break;
      sk.xp -= needed;
      sk.level++;
      const def = SKILL_DEFS.find((d) => d.id === skillId);
      if (onLevelUp && def) onLevelUp(def, sk.level);
    }
    if (sk.level >= 5) sk.xp = 0;
  }

  // Inflict a localized PZ body wound from a zombie attack or fall!
  inflictZombieWound(onToast) {
    const parts = BODY_PARTS.map((b) => b.id);
    const partId = parts[Math.floor(Math.random() * parts.length)];
    const part = this.body[partId];
    const partName = BODY_PARTS.find((b) => b.id === partId).name;

    const r = Math.random();
    const res = this.getProfession().infectionResist || 0;
    const aidResist = this.getSkillLevel('firstAid') * 0.06;
    const severity = { scratch: 1, laceration: 2, bite: 3, fracture: 4 };
    const newWound = r < 0.14 ? 'bite' : r < 0.42 ? 'laceration' : r < 0.72 ? 'scratch' : null;

    if (newWound) {
      const curSev = severity[part.wound] || 0;
      const newSev = severity[newWound];
      const newTimer = newWound === 'bite' ? 140 : newWound === 'laceration' ? 95 : 60;
      const infChance = newWound === 'bite'
        ? Math.max(0.25, 0.78 - res - aidResist)
        : newWound === 'laceration'
          ? Math.max(0.08, 0.28 - res - aidResist)
          : Math.max(0.03, 0.10 - res - aidResist);

      if (part.wound !== 'fracture' && newSev >= curSev) {
        part.wound = newWound;
        part.bandaged = false;
        part.dirty = false;
        part.healTimer = Math.max(part.healTimer || 0, newTimer);
      }
      if (Math.random() < infChance) {
        part.infected = true;
      }
      if (onToast) {
        if (newWound === 'bite') onToast(`🩸 УКУС: ${partName}! Срочно перевяжите и примите антибиотики!`);
        else if (newWound === 'laceration') onToast(`🩸 Рваная рана: ${partName}! Нужен Бинт.`);
        else onToast(`🩹 Царапина: ${partName}.`);
      }
    }
    this.stress = Math.min(100, this.stress + 16);
  }

  inflictLegFracture(onToast) {
    const legId = Math.random() < 0.5 ? 'leftLeg' : 'rightLeg';
    const part = this.body[legId];
    if (part.wound !== 'fracture') {
      part.wound = 'fracture';
      part.bandaged = false;
      part.dirty = false;
      part.dirtyTimer = 0;
      part.healTimer = 180;
      const partName = BODY_PARTS.find((b) => b.id === legId).name;
      if (onToast) onToast(`🦴 ПЕРЕЛОМ: ${partName}! Бег невозможен — наложите Шину!`);
    }
  }

  hasBleedingWound() {
    return Object.values(this.body).some(
      (p) => (p.wound === 'scratch' || p.wound === 'laceration' || p.wound === 'bite') && !p.bandaged
    );
  }

  hasInfectedWound() {
    return Object.values(this.body).some((p) => p.infected);
  }

  hasDirtyBandage() {
    return Object.values(this.body).some((p) => p.bandaged && p.dirty && p.wound !== 'fracture');
  }

  hasLegFracture() {
    return (
      (this.body.leftLeg.wound === 'fracture' && !this.body.leftLeg.bandaged) ||
      (this.body.rightLeg.wound === 'fracture' && !this.body.rightLeg.bandaged)
    );
  }

  // Bandage a specific body part (or worst bleeding/dirty part automatically)
  applyBandage(partId = null) {
    const severity = { bite: 3, laceration: 2, scratch: 1 };
    const targetId =
      partId ||
      Object.keys(this.body)
        .filter((k) => this.body[k].wound && this.body[k].wound !== 'fracture' && (!this.body[k].bandaged || this.body[k].dirty))
        .sort((a, b) => {
          const pa = this.body[a];
          const pb = this.body[b];
          if (pa.bandaged !== pb.bandaged) return pa.bandaged ? 1 : -1;
          return (severity[pb.wound] || 0) - (severity[pa.wound] || 0);
        })[0];
    if (!targetId) return null;
    const p = this.body[targetId];
    if (!p || !p.wound || p.wound === 'fracture') return null;
    p.bandaged = true;
    p.dirty = false;
    p.dirtyTimer = 55; // becomes dirty after 55s of bleeding under wrap
    return BODY_PARTS.find((b) => b.id === targetId)?.name || targetId;
  }

  applySplint(partId = null) {
    const targetId =
      partId ||
      Object.keys(this.body).find((k) => this.body[k].wound === 'fracture' && !this.body[k].bandaged);
    if (!targetId) return null;
    const p = this.body[targetId];
    if (!p || p.wound !== 'fracture') return null;
    p.bandaged = true;
    p.dirty = false;
    p.dirtyTimer = 0;
    p.healTimer = Math.min(p.healTimer, 75);
    return BODY_PARTS.find((b) => b.id === targetId)?.name || targetId;
  }

  disinfectAll(partId = null) {
    let cured = false;
    if (partId && this.body[partId]?.infected) {
      this.body[partId].infected = false;
      cured = true;
    } else {
      for (const p of Object.values(this.body)) {
        if (p.infected) {
          p.infected = false;
          cured = true;
        }
      }
    }
    if (this.sickness > 0) {
      this.sickness = Math.max(0, this.sickness - 55);
      cured = true;
    }
    return cured;
  }

  update(dt, ctx) {
    const { underRoof, nearZombies, moving, weatherExposed, day } = ctx;

    // 1. Update every body part's wound healing, bleeding DPS & dirty bandages
    let woundDps = 0;
    let infectionDps = 0;

    for (const p of Object.values(this.body)) {
      if (!p.wound) {
        p.infected = false;
        continue;
      }

      if (!p.bandaged) {
        if (p.wound === 'scratch') woundDps += 0.45;
        else if (p.wound === 'laceration') woundDps += 1.05;
        else if (p.wound === 'bite') woundDps += 1.85;
      } else {
        // Bandaged wounds heal steadily!
        const aidSpeed = 1 + this.getSkillLevel('firstAid') * 0.2;
        p.healTimer -= dt * aidSpeed;
        if (p.wound !== 'fracture') {
          p.dirtyTimer -= dt;
          if (p.dirtyTimer <= 0 && !p.dirty) {
            p.dirty = true;
          }
          if (p.dirty && !p.infected && Math.random() < 0.015 * dt) {
            p.infected = true; // dirty bandages can infect wounds just like PZ!
          }
        }
        if (p.healTimer <= 0) {
          if (p.infected) {
            p.healTimer = 1;
          } else {
            p.wound = null;
            p.bandaged = false;
            p.dirty = false;
            continue;
          }
        }
      }

      if (p.infected) {
        infectionDps += 0.65;
        this.sickness = Math.min(100, this.sickness + 0.55 * dt);
      }
    }

    // 2. Stress (rises for Smokers, when bleeding/infected, or surrounded by zombies)
    if (this.hasTrait('smoker')) {
      this.stress = Math.min(100, this.stress + 0.42 * dt);
    }
    if (nearZombies > 0 || this.hasBleedingWound()) {
      this.stress = Math.min(100, this.stress + 1.2 * dt);
    } else if (!this.hasTrait('smoker')) {
      this.stress = Math.max(0, this.stress - 0.8 * dt);
    }

    // 3. Boredom (rises when sitting idle indoors like in PZ, drops outdoors/exploring!)
    if (underRoof && !moving && nearZombies === 0) {
      this.boredom = Math.min(100, this.boredom + 0.85 * dt);
    } else if (!underRoof || moving) {
      this.boredom = Math.max(0, this.boredom - 1.4 * dt);
    }

    // 4. Wetness in acid rain / blizzard
    if (weatherExposed) {
      this.wetness = Math.min(100, this.wetness + 3.5 * dt);
    } else {
      this.wetness = Math.max(0, this.wetness - 2.5 * dt);
    }

    // 5. Sickness recovery when no infected wounds remain
    if (!this.hasInfectedWound() && this.sickness > 0) {
      this.sickness = Math.max(0, this.sickness - 0.9 * dt);
    }

    // 6. Iconic PZ World Events!
    let heliEventStart = false;
    let powerOutageNow = false;
    if (day >= 2 && !this.helicopterTriggered) {
      this.helicopterTriggered = true;
      this.helicopterActiveTimer = 38;
      heliEventStart = true;
    }
    if (this.helicopterActiveTimer > 0) {
      this.helicopterActiveTimer = Math.max(0, this.helicopterActiveTimer - dt);
    }
    if (day >= 3 && !this.powerOutageTriggered) {
      this.powerOutageTriggered = true;
      powerOutageNow = true;
    }

    return {
      woundDps,
      infectionDps,
      sicknessDps: this.sickness > 65 ? 0.65 : 0,
      heliEventStart,
      heliActive: this.helicopterActiveTimer > 0,
      powerOutageNow,
    };
  }

  serialize() {
    return {
      professionId: this.professionId,
      traits: Array.from(this.traits),
      skills: this.skills,
      body: this.body,
      stress: this.stress,
      boredom: this.boredom,
      sickness: this.sickness,
      wetness: this.wetness,
      helicopterTriggered: this.helicopterTriggered,
      helicopterActiveTimer: this.helicopterActiveTimer,
      powerOutageTriggered: this.powerOutageTriggered,
    };
  }

  deserialize(data) {
    if (!data) return;
    const clamp = (v, min, max, fallback = 0) =>
      Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
    const VALID_WOUNDS = new Set(['scratch', 'laceration', 'bite', 'fracture']);
    const profession = Object.hasOwn(PROFESSIONS, data.professionId) ? data.professionId : 'firefighter';
    const traits = Array.isArray(data.traits) ? data.traits : [];
    this.reset(profession, traits.filter((id) => TRAITS.some((trait) => trait.id === id)));
    if (data.skills) {
      for (const s of SKILL_DEFS) {
        const src = data.skills[s.id];
        if (src) {
          const level = Number.isFinite(src.level) ? Math.max(0, Math.min(5, Math.floor(src.level))) : 0;
          const xp = level >= 5 ? 0 : (Number.isFinite(src.xp) ? Math.max(0, src.xp) : 0);
          this.skills[s.id] = { level, xp };
        }
      }
    }
    if (data.body) {
      for (const bp of BODY_PARTS) {
        const src = data.body[bp.id];
        if (src) {
          const wound = VALID_WOUNDS.has(src.wound) ? src.wound : null;
          this.body[bp.id] = {
            wound,
            bandaged: Boolean(src.bandaged && wound),
            infected: Boolean(src.infected && wound),
            dirty: Boolean(src.dirty && wound && wound !== 'fracture'),
            healTimer: wound && Number.isFinite(src.healTimer) ? Math.max(0, src.healTimer) : 0,
            dirtyTimer: Number.isFinite(src.dirtyTimer) ? Math.max(0, src.dirtyTimer) : 0,
          };
        }
      }
    }
    this.stress = clamp(data.stress, 0, 100, 0);
    this.boredom = clamp(data.boredom, 0, 100, 0);
    this.sickness = clamp(data.sickness, 0, 100, 0);
    this.wetness = clamp(data.wetness, 0, 100, 0);
    this.helicopterTriggered = Boolean(data.helicopterTriggered);
    this.helicopterActiveTimer = Number.isFinite(data.helicopterActiveTimer)
      ? Math.max(0, data.helicopterActiveTimer)
      : 0;
    this.powerOutageTriggered = Boolean(data.powerOutageTriggered);
  }
}
