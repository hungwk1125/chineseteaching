/**
 * 賜豪文學院 — 本機存檔、防誤選 PIN 碼與每日／每週任務狀態管理
 * 全面以 try/catch 保護 localStorage，防止 iPad Safari 私密瀏覽報錯
 */

import {
  STUDENT_IDS,
  STUDENT_ID_PATTERN,
  getHkDateKey,
  getHkWeekKey
} from "./config.js";

export const STORAGE_PREFIX = "chihao_4a_v1_";
const THEME_KEY = "chihao_theme";
const LAST_STUDENT_KEY = "chihao_4a_last_student";
const CLOUD_URL_KEY = "chihao_4a_cloud_url";
const CUSTOM_BANK_KEY = "chihao_4a_custom_bank";

export function safeGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSet(key, val) {
  try {
    window.localStorage.setItem(key, val);
    return true;
  } catch {
    return false;
  }
}

export function safeRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // 忽略私密瀏覽限制
  }
}

export function defaultQuestState() {
  return {
    dailyDate: getHkDateKey(),
    dailyRounds: 0,
    dailyModes: [],
    dailyClaimed: [],
    weeklyKey: getHkWeekKey(),
    weeklyCorrect: 0,
    weeklyModes: [],
    weeklyClaimed: []
  };
}

export function defaultProfile(id) {
  return {
    id,
    xp: 0,
    coins: 40, // 新生見面禮 40 賜豪幣，方便試用寶物閣
    bestCombo: 0,
    ownedPets: [],
    equippedPet: null,
    ownedOutfits: ["outfit_uniform"],
    equippedOutfit: "outfit_uniform",
    ownedWeapons: ["wp_basic"],
    equippedWeapon: "wp_basic",
    ownedGifts: [],
    pinHash: null,
    questState: defaultQuestState(),
    ledger: [
      { desc: "賜豪文學院迎新禮金", delta: 40, time: "初始發放" }
    ]
  };
}

/**
 * 確保個人檔案包含最新版本所需欄位，並自動刷新每日／每週任務週期
 */
export function normalizeProfile(rawProfile, fallbackId) {
  const base = defaultProfile(fallbackId);
  const merged = {
    ...base,
    ...(rawProfile || {}),
    id: STUDENT_ID_PATTERN.test(rawProfile?.id) ? rawProfile.id : fallbackId
  };

  merged.ownedPets = Array.isArray(merged.ownedPets) ? merged.ownedPets : [];
  merged.ownedOutfits = Array.isArray(merged.ownedOutfits) ? merged.ownedOutfits : ["outfit_uniform"];
  if (!merged.ownedOutfits.includes("outfit_uniform")) {
    merged.ownedOutfits.unshift("outfit_uniform");
  }
  merged.equippedOutfit = merged.equippedOutfit || "outfit_uniform";
  merged.ownedWeapons = Array.isArray(merged.ownedWeapons) ? merged.ownedWeapons : ["wp_basic"];
  if (!merged.ownedWeapons.includes("wp_basic")) {
    merged.ownedWeapons.unshift("wp_basic");
  }
  merged.equippedWeapon = merged.equippedWeapon || "wp_basic";
  merged.ownedGifts = Array.isArray(merged.ownedGifts) ? merged.ownedGifts : [];
  merged.ledger = Array.isArray(merged.ledger) ? merged.ledger : base.ledger;
  merged.questState = {
    ...defaultQuestState(),
    ...(rawProfile?.questState || {})
  };

  ensureQuestPeriods(merged);
  return merged;
}

export function ensureQuestPeriods(profile) {
  const today = getHkDateKey();
  const thisWeek = getHkWeekKey();

  if (profile.questState.dailyDate !== today) {
    profile.questState.dailyDate = today;
    profile.questState.dailyRounds = 0;
    profile.questState.dailyModes = [];
    profile.questState.dailyClaimed = [];
  }
  if (profile.questState.weeklyKey !== thisWeek) {
    profile.questState.weeklyKey = thisWeek;
    profile.questState.weeklyCorrect = 0;
    profile.questState.weeklyModes = [];
    profile.questState.weeklyClaimed = [];
  }
}

export function loadProfile(id) {
  const safeId = STUDENT_ID_PATTERN.test(id) ? id : "4A01";
  const raw = safeGet(STORAGE_PREFIX + safeId);
  if (raw) {
    try {
      return normalizeProfile(JSON.parse(raw), safeId);
    } catch {
      return defaultProfile(safeId);
    }
  }
  return defaultProfile(safeId);
}

export function saveProfile(profile) {
  if (!profile || !STUDENT_ID_PATTERN.test(profile.id)) return false;
  return safeSet(STORAGE_PREFIX + profile.id, JSON.stringify(profile));
}

export function getLastStudentId() {
  const saved = safeGet(LAST_STUDENT_KEY);
  return STUDENT_ID_PATTERN.test(saved) ? saved : "4A01";
}

export function setLastStudentId(id) {
  if (STUDENT_ID_PATTERN.test(id)) {
    safeSet(LAST_STUDENT_KEY, id);
  }
}

/**
 * 4 位數字 PIN 碼簡易雜湊（防學生誤選他人學號，純數字鍵盤無自由輸入）
 */
export function hashPin(studentId, fourDigits) {
  const str = `chihao4a::${studentId}::${fourDigits}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return "pin_" + (h >>> 0).toString(16);
}

export function hasStudentPin(profile) {
  return Boolean(profile && typeof profile.pinHash === "string" && profile.pinHash.startsWith("pin_"));
}

export function verifyStudentPin(profile, fourDigits) {
  if (!hasStudentPin(profile)) return true;
  return profile.pinHash === hashPin(profile.id, fourDigits);
}

export function setStudentPin(profile, fourDigits) {
  if (!/^\d{4}$/.test(fourDigits)) return false;
  profile.pinHash = hashPin(profile.id, fourDigits);
  saveProfile(profile);
  return true;
}

export function clearStudentPin(profile) {
  profile.pinHash = null;
  saveProfile(profile);
}

/**
 * 記錄完成一局後的每日／每週任務進度
 */
export function recordRoundProgress(profile, modeId, correctCount) {
  ensureQuestPeriods(profile);
  const qs = profile.questState;
  qs.dailyRounds += 1;
  if (!qs.dailyModes.includes(modeId)) {
    qs.dailyModes.push(modeId);
  }
  qs.weeklyCorrect += Math.max(0, Number(correctCount) || 0);
  if (!qs.weeklyModes.includes(modeId)) {
    qs.weeklyModes.push(modeId);
  }
}

/**
 * 評估單一任務的當前進度、是否達成及是否已領取
 */
export function evaluateQuest(profile, quest) {
  ensureQuestPeriods(profile);
  const qs = profile.questState;
  const claimedList = quest.period === "weekly" ? qs.weeklyClaimed : qs.dailyClaimed;
  const claimed = claimedList.includes(quest.id);

  let current = 0;
  let target = quest.target || 1;

  if (quest.type === "modes_combo") {
    const doneModes = quest.period === "weekly" ? qs.weeklyModes : qs.dailyModes;
    const req = quest.requiredModes || [];
    target = req.length;
    current = req.filter(m => doneModes.includes(m)).length;
  } else if (quest.type === "rounds_count") {
    current = qs.dailyRounds;
  } else if (quest.type === "correct_count") {
    current = qs.weeklyCorrect;
  }

  const completed = current >= target;
  return {
    current: Math.min(current, target),
    target,
    completed,
    claimed,
    claimable: completed && !claimed
  };
}

/**
 * 讀取同一部 iPad 上所有已存檔學號的簡要成績，供本機龍虎榜使用
 */
export function getAllLocalStudentSummaries() {
  const results = [];
  for (const id of STUDENT_IDS) {
    const raw = safeGet(STORAGE_PREFIX + id);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      results.push({
        id,
        xp: Number(parsed.xp) || 0,
        bestCombo: Number(parsed.bestCombo) || 0
      });
    } catch {
      // 略過損毀條目
    }
  }
  return results;
}

export function loadSavedTheme() {
  return safeGet(THEME_KEY);
}

export function saveTheme(name) {
  safeSet(THEME_KEY, name);
}

export function getCloudEndpoint() {
  return (safeGet(CLOUD_URL_KEY) || "").trim();
}

export function setCloudEndpoint(url) {
  const clean = (url || "").trim();
  if (!clean) {
    safeRemove(CLOUD_URL_KEY);
  } else {
    safeSet(CLOUD_URL_KEY, clean);
  }
}

export function loadCustomQuestionBank() {
  const raw = safeGet(CUSTOM_BANK_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveCustomQuestionBank(bank) {
  return safeSet(CUSTOM_BANK_KEY, JSON.stringify(bank));
}

export function clearCustomQuestionBank() {
  safeRemove(CUSTOM_BANK_KEY);
}
