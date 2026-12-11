/**
 * 賜豪文學院 — 核心設定與常數
 * 香港繁體中文規範：裏、羣、峯、説、閲
 */

export const THEME_LIST = ["sakura", "jade", "starlight"];

export const THEME_NAMES = {
  sakura: "櫻花學院風",
  jade: "碧海書院風",
  starlight: "星夜奇譚風"
};

export const LEVEL_TITLES = [
  "見習書童",
  "文墨學士",
  "修辭劍客",
  "翰林星使",
  "賜豪大宗師"
];

export const STUDENT_ID_PATTERN = /^4A(0[1-9]|[12][0-9]|30)$/;

export const STUDENT_IDS = Array.from({ length: 30 }, (_, idx) => {
  return "4A" + String(idx + 1).padStart(2, "0");
});

export const SAMPLE_CLASSMATES = [
  { id: "4A07", xp: 420, bestCombo: 8 },
  { id: "4A14", xp: 355, bestCombo: 7 },
  { id: "4A22", xp: 290, bestCombo: 6 },
  { id: "4A03", xp: 210, bestCombo: 5 },
  { id: "4A19", xp: 140, bestCombo: 4 }
];

export const DEFAULT_PET_IMAGE = "assets/images/pet-dragon.jpg";
export const HERO_AVATAR_IMAGE = "assets/images/hero-avatar.jpg";

/**
 * 依經驗值計算等級、進度與稱號
 */
export function getLevelInfo(xp = 0) {
  const safeXp = Math.max(0, Number(xp) || 0);
  const level = Math.floor(safeXp / 100) + 1;
  const intoLevel = safeXp % 100;
  const title = LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)];
  return { level, intoLevel, nextReq: 100, title };
}

/**
 * 依學生等級解析神獸當前進化階段（Lv.1 幼年期 / Lv.3 進階期 / Lv.5 覺醒期）
 */
export function getPetEvolution(pet, level = 1) {
  if (!pet) return null;
  const stages = Array.isArray(pet.evolutions) ? pet.evolutions : [];
  if (!stages.length) {
    return {
      stage: 1,
      minLevel: 1,
      title: pet.name,
      badge: "幼年期",
      buffText: pet.buffText || "",
      bonusCoin: pet.bonusCoin || 0,
      bonusXp: pet.bonusXp || 0
    };
  }
  let unlocked = stages[0];
  for (const st of stages) {
    if (level >= st.minLevel) {
      unlocked = st;
    }
  }
  return unlocked;
}

/**
 * 取得香港時區（Asia/Hong_Kong）今日日期字串 YYYY-MM-DD
 */
export function getHkDateKey(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Hong_Kong",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * 取得香港時區 ISO 週次字串 YYYY-Wxx
 */
export function getHkWeekKey(date = new Date()) {
  const dateStr = getHkDateKey(date);
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

/**
 * 取得香港時間 HH:MM
 */
export function getHkTimeString(date = new Date()) {
  try {
    return date.toLocaleTimeString("zh-HK", {
      timeZone: "Asia/Hong_Kong",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
  } catch {
    return date.toTimeString().slice(0, 5);
  }
}
