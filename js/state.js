/**
 * 賜豪「閲」遊記 — 本機存檔、學生檔案、主題、Notion 與雲端設定狀態管理
 * 全面以 try/catch 保護 localStorage，防止 iPad Safari 私密瀏覽報錯
 */

import {
  DEFAULT_ANNOUNCEMENTS,
  STUDENT_IDS,
  STUDENT_ID_PATTERN,
  getHkDateKey,
  getHkWeekKey
} from "./config.js";

export const STORAGE_PREFIX = "chihao_4a_v1_";
const THEME_KEY = "chihao_theme";
const LAST_STUDENT_KEY = "chihao_4a_last_student";
const SESSION_KEY = "chihao_4a_session_v2";
const CLOUD_URL_KEY = "chihao_4a_cloud_url";
const CUSTOM_BANK_KEY = "chihao_4a_custom_bank";
const CUSTOM_SHOP_KEY = "chihao_4a_custom_shop";
const NOTION_PROXY_KEY = "chihao_4a_notion_proxy";
const NOTION_AUTO_SYNC_KEY = "chihao_4a_notion_autosync";
const ANNOUNCEMENTS_KEY = "chihao_4a_announcements";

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
    gender: null, // null 代表尚未完成「入學登記」選擇男／女角色
    xp: 0,
    coins: 40, // 新生見面禮 40 賜豪幣，方便試用天宮寶庫
    bestCombo: 0,
    ownedPets: [],
    equippedPet: null,
    ownedOutfits: ["outfit_summer_uniform"],
    equippedOutfit: "outfit_summer_uniform",
    ownedWeapons: ["wp_basic"],
    equippedWeapon: "wp_basic",
    ownedGifts: [],
    pinHash: null,
    updatedAt: Date.now(),
    questState: defaultQuestState(),
    ledger: [
      { desc: "賜豪書院迎新禮金", delta: 40, time: "初始發放" }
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

  merged.gender = merged.gender === "boy" || merged.gender === "girl" ? merged.gender : null;
  merged.xp = Math.max(0, Number(merged.xp) || 0);
  merged.coins = Math.max(0, Number(merged.coins) || 0);
  merged.bestCombo = Math.max(0, Number(merged.bestCombo) || 0);
  merged.ownedPets = Array.isArray(merged.ownedPets) ? merged.ownedPets : [];
  const legacyOutfitMap = {
    outfit_uniform: "outfit_summer_uniform",
    outfit_sakura_cape: "outfit_pe_kit",
    outfit_scholar_robe: "outfit_winter_uniform",
    outfit_jade_hanfu: "outfit_winter_uniform",
    outfit_festival_gala: "outfit_winter_sweater"
  };
  merged.ownedOutfits = Array.isArray(merged.ownedOutfits)
    ? Array.from(new Set(merged.ownedOutfits.map(id => legacyOutfitMap[id] || id)))
    : ["outfit_summer_uniform"];
  if (!merged.ownedOutfits.includes("outfit_summer_uniform")) {
    merged.ownedOutfits.unshift("outfit_summer_uniform");
  }
  merged.equippedOutfit = legacyOutfitMap[merged.equippedOutfit] || merged.equippedOutfit || "outfit_summer_uniform";
  merged.ownedWeapons = Array.isArray(merged.ownedWeapons) ? merged.ownedWeapons : ["wp_basic"];
  if (!merged.ownedWeapons.includes("wp_basic")) {
    merged.ownedWeapons.unshift("wp_basic");
  }
  merged.equippedWeapon = merged.equippedWeapon || "wp_basic";
  merged.ownedGifts = Array.isArray(merged.ownedGifts) ? merged.ownedGifts : [];
  merged.ledger = Array.isArray(merged.ledger) ? merged.ledger : base.ledger;
  merged.updatedAt = Number(merged.updatedAt) || Date.now();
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
  profile.updatedAt = Date.now();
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

export function getActiveSession() {
  const raw = safeGet(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && STUDENT_ID_PATTERN.test(parsed.studentId)) {
      return parsed;
    }
  } catch {
    // 忽略
  }
  return null;
}

export function saveActiveSession(studentId, mode = "local") {
  if (!STUDENT_ID_PATTERN.test(studentId)) return;
  safeSet(SESSION_KEY, JSON.stringify({ studentId, mode, loggedInAt: Date.now() }));
  setLastStudentId(studentId);
}

export function clearActiveSession() {
  safeRemove(SESSION_KEY);
}

/**
 * 簡易雜湊（支援 4–6 位數字密碼／PIN 碼）
 */
export function hashPin(studentId, digits) {
  const str = `chihao4a::${studentId}::${digits}`;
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

export function verifyStudentPin(profile, digits) {
  if (!hasStudentPin(profile)) return true;
  return profile.pinHash === hashPin(profile.id, digits);
}

export function setStudentPin(profile, digits) {
  if (!/^\d{4,6}$/.test(digits)) return false;
  profile.pinHash = hashPin(profile.id, digits);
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

export function getNotionProxyUrl() {
  return (safeGet(NOTION_PROXY_KEY) || "").trim();
}

export function setNotionProxyUrl(url) {
  const clean = (url || "").trim();
  if (!clean) {
    safeRemove(NOTION_PROXY_KEY);
  } else {
    safeSet(NOTION_PROXY_KEY, clean);
  }
}

export function getNotionAutoSync() {
  return safeGet(NOTION_AUTO_SYNC_KEY) === "1";
}

export function setNotionAutoSync(enabled) {
  safeSet(NOTION_AUTO_SYNC_KEY, enabled ? "1" : "0");
}

export function loadAnnouncements() {
  const raw = safeGet(ANNOUNCEMENTS_KEY);
  if (!raw) return DEFAULT_ANNOUNCEMENTS.slice();
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr) && arr.length) return arr;
  } catch {
    // 忽略
  }
  return DEFAULT_ANNOUNCEMENTS.slice();
}

export function saveAnnouncements(list) {
  if (!Array.isArray(list) || !list.length) return;
  safeSet(ANNOUNCEMENTS_KEY, JSON.stringify(list));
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

export function loadCustomShopData() {
  const raw = safeGet(CUSTOM_SHOP_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveCustomShopData(shop) {
  return safeSet(CUSTOM_SHOP_KEY, JSON.stringify(shop));
}

export function clearCustomShopData() {
  safeRemove(CUSTOM_SHOP_KEY);
}
