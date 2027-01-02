// Phase 2+: Arcade baseball skills (4 batter + 4 pitcher) with custom SVG icons, strong effects & cosmetics.
// Shared between client and server. All 8 skills are equally open in Ranked PvP!
import * as bot from './bot.js';

export const SKILLS = {
  hawk: {
    id: 'hawk',
    role: 'bat',
    cost: 0,
    accent: '#e69f00',
    bg: 'linear-gradient(135deg, #2b1d07 0%, #6b4408 55%, #f2b705 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="32" cy="32" r="28" fill="#1b1407" stroke="#f5c43d" stroke-width="3.5"/>
      <path d="M10 32C16 20 24 15 32 15C40 15 48 20 54 32C48 44 40 49 32 49C24 49 16 44 10 32Z" fill="#f5c43d" fill-opacity=".22" stroke="#ffd86b" stroke-width="3"/>
      <circle cx="32" cy="32" r="10" fill="#f5c43d" stroke="#1b1407" stroke-width="3"/>
      <circle cx="32" cy="32" r="4" fill="#1b1407"/>
      <path d="M32 6V16M32 48V58M6 32H16M48 32H58" stroke="#ffd86b" stroke-width="3" stroke-linecap="round"/>
    </svg>`,
  },
  longbat: {
    id: 'longbat',
    role: 'bat',
    cost: 120,
    accent: '#d9381e',
    bg: 'linear-gradient(135deg, #2d0b07 0%, #8f1d14 55%, #f97316 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="32" cy="32" r="28" fill="#240906" stroke="#ff6b4a" stroke-width="3.5"/>
      <path d="M14 50L22 42L44 14C47 11 52 13 51 18L30 46L18 53L14 50Z" fill="#ffbe55" stroke="#fff2c6" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M16 24C21 15 30 11 39 12" stroke="#ff6b4a" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M40 48C48 43 53 35 53 26" stroke="#ff9f43" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="46" cy="18" r="3" fill="#fff"/>
    </svg>`,
  },
  steel: {
    id: 'steel',
    role: 'pitch',
    cost: 0,
    accent: '#0ea5e9',
    bg: 'linear-gradient(135deg, #071b2e 0%, #0b4f7c 55%, #38bdf8 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="32" cy="32" r="28" fill="#071929" stroke="#38bdf8" stroke-width="3.5"/>
      <path d="M32 10L50 18V33C50 44 42 51 32 55C22 51 14 44 14 33V18L32 10Z" fill="#38bdf8" fill-opacity=".22" stroke="#7dd3fc" stroke-width="3" stroke-linejoin="round"/>
      <path d="M19 33H26L29 24L34 42L38 30L41 33H46" stroke="#e0f2fe" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
  magic: {
    id: 'magic',
    role: 'pitch',
    cost: 120,
    accent: '#8b5cf6',
    bg: 'linear-gradient(135deg, #1b0b33 0%, #5b21b6 55%, #ec4899 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="32" cy="32" r="28" fill="#170a2b" stroke="#c084fc" stroke-width="3.5"/>
      <path d="M14 38C14 23 26 13 40 16C49 18 54 27 50 36C46 44 36 47 28 43C22 40 21 31 27 27" stroke="#f472b6" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="33" cy="32" r="9" fill="#fff" stroke="#a855f7" stroke-width="3"/>
      <path d="M29 25C31 29 31 35 29 39M37 25C35 29 35 35 37 39" stroke="#e11d48" stroke-width="2" stroke-linecap="round"/>
      <path d="M18 16L22 20M48 48L44 44" stroke="#fde047" stroke-width="3" stroke-linecap="round"/>
    </svg>`,
  },
  clutch: {
    id: 'clutch',
    role: 'bat',
    cost: 160,
    accent: '#ea580c',
    bg: 'linear-gradient(135deg, #2c1005 0%, #9a3412 55%, #facc15 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="32" cy="32" r="28" fill="#230c04" stroke="#fb923c" stroke-width="3.5"/>
      <path d="M35 10L17 35H31L27 54L47 28H33L35 10Z" fill="#fde047" stroke="#fff7ed" stroke-width="2.5" stroke-linejoin="round"/>
    </svg>`,
  },
  fireball: {
    id: 'fireball',
    role: 'pitch',
    cost: 160,
    accent: '#dc2626',
    bg: 'linear-gradient(135deg, #2b0707 0%, #991b1b 55%, #f97316 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="32" cy="32" r="28" fill="#210606" stroke="#f87171" stroke-width="3.5"/>
      <path d="M12 40C16 24 28 14 44 14C40 22 48 24 50 32C52 44 40 52 28 50C18 48 12 44 12 40Z" fill="#f97316" fill-opacity=".35" stroke="#fb923c" stroke-width="3"/>
      <circle cx="35" cy="34" r="10" fill="#fff" stroke="#dc2626" stroke-width="3"/>
      <path d="M31 27C33 31 33 37 31 41M39 27C37 31 37 37 39 41" stroke="#dc2626" stroke-width="2.2" stroke-linecap="round"/>
    </svg>`,
  },
  reliever: {
    id: 'reliever',
    role: 'pitch',
    cost: 140,
    accent: '#16a34a',
    bg: 'linear-gradient(135deg, #052312 0%, #166534 55%, #4ade80 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="32" cy="32" r="28" fill="#062111" stroke="#4ade80" stroke-width="3.5"/>
      <path d="M27 16H37V27H48V37H37V48H27V37H16V27H27V16Z" fill="#4ade80" stroke="#dcfce7" stroke-width="2.5" stroke-linejoin="round"/>
    </svg>`,
  },
  speed: {
    id: 'speed',
    role: 'bat',
    cost: 140,
    accent: '#10b981',
    bg: 'linear-gradient(135deg, #042f2e 0%, #065f46 55%, #34d399 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="32" cy="32" r="28" fill="#052321" stroke="#34d399" stroke-width="3.5"/>
      <path d="M12 24H28M10 32H24M14 40H26" stroke="#6ee7b7" stroke-width="3" stroke-linecap="round"/>
      <path d="M29 18L49 32L29 46L34 32L29 18Z" fill="#34d399" stroke="#ecfdf5" stroke-width="2.5" stroke-linejoin="round"/>
    </svg>`,
  },
};

export const COSMETICS = {
  default: { id: 'default', cost: 0, color: null },
  gold: { id: 'gold', cost: 80, color: '#d49a1a' },
  emerald: { id: 'emerald', cost: 100, color: '#1b8a5a' },
  royal: { id: 'royal', cost: 150, color: '#5b3cc4' },
  sakura: { id: 'sakura', cost: 180, color: '#d94c7a' },
};

export const STADIUM_THEMES = {
  day: { id: 'day', cost: 0 },
  night: { id: 'night', cost: 120 },
};

export const DEFAULT_LOADOUT = { bat: 'hawk', pitch: 'steel' };
export const DEFAULT_UNLOCKED_SKILLS = ['hawk', 'steel'];
export const DEFAULT_UNLOCKED_COSMETICS = ['default'];

/** Green gauge multiplier for pitcher skill ('steel' makes hitting green super reliable). */
export const pitchGreenScale = (skillId) => (skillId === 'steel' ? 1.85 : 1);

/** Bat width/sweet-spot multiplier for batter skill ('longbat' noticeably enlarges the barrel). */
export const batSizeScale = (skillId) => (skillId === 'longbat' ? 1.6 : 1);

/** Home-run timing window multiplier for batter skills. */
export const batHomerScale = (skillId, half = null) => {
  if (skillId === 'clutch') {
    const clutchSpot = !half || half.outs === 2 || half.bases?.some(Boolean);
    return clutchSpot ? 1.85 : 1.3;
  }
  return skillId === 'hawk' ? 1.35 : skillId === 'longbat' ? 1.25 : 1;
};

/** Stamina cost multiplier & heal amount for pitcher skills. */
export const pitchCostScale = (skillId) => (skillId === 'steel' || skillId === 'reliever' ? 0 : 1);
export const pitchHealAmount = (skillId) => (skillId === 'reliever' ? 1.0 : skillId === 'steel' ? 0.2 : 0);

/** Whether a batter skill is consumed even on a taken pitch (no swing). */
export const isTakeConsumable = (skillId) => skillId === 'hawk';

/** Compute thrown pitch with optional pitcher skill ('steel' widens green; 'magic' bends 2x; 'fireball' = 165 km/h heater; 'reliever' = full stamina). */
export function throwWithSkill({ x, y }, hold, left = 1, skillId = null, selectedKind = null, rand = Math.random) {
  if (skillId === 'fireball') {
    return { x, y, kind: 'fast', travel: 0.48, kmh: 165, fireball: true, costScale: 1.4 };
  }
  const effectiveLeft = skillId === 'reliever' ? 1 : left;
  if (selectedKind) {
    const controlBonus = skillId === 'steel' || skillId === 'reliever' ? 0.35 : 0;
    const base = bot.thrownPower({ x, y }, selectedKind, hold, effectiveLeft, rand, controlBonus);
    if (skillId === 'magic' && !base.slip) {
      return { ...base, magic: true, travel: base.travel * 0.90, turns: Math.min(0.80, bot.TURNS + 0.18) };
    }
    return base;
  }

  const scale = pitchGreenScale(skillId);
  const g = bot.green(effectiveLeft) * scale;
  const i = bot.MARKS.reduce((best, m, k) => (Math.abs(hold - m) < Math.abs(hold - bot.MARKS[best]) ? k : best), 0);

  let thrown;
  if (hold > bot.MARKS[2] + g) {
    thrown = { x: 0, y: 0, kind: 'fast', slip: true, travel: 1, kmh: 128 };
  } else if (Math.abs(hold - bot.MARKS[i]) > g) {
    thrown = { ...bot.thrownAt({ x, y }, hold, effectiveLeft), missed: true };
    if (!thrown.ball) {
      thrown = bot.thrownAt({ x, y }, hold > bot.MARKS[0] ? 0.5 : 0.2, effectiveLeft);
    }
  } else {
    thrown = bot.thrownAt({ x, y }, bot.MARKS[i], effectiveLeft);
  }

  if (skillId === 'magic' && !thrown.slip) {
    return {
      ...thrown,
      magic: true,
      travel: thrown.travel * 0.90,
      turns: Math.min(0.80, bot.TURNS + 0.18),
    };
  }
  return thrown;
}

/** Apply batter skill ('hawk' locks onto the pitch immediately & deepens bullet-time slow-mo). */
export function viewPitchWithSkill(thrown, skillId = null) {
  if (skillId === 'hawk') {
    return {
      ...thrown,
      hawk: true,
      shows: 0,
      turns: 0.15,
      slow: Math.max(0.20, (thrown.slow ?? 0.42) * 0.65),
    };
  }
  return thrown;
}
