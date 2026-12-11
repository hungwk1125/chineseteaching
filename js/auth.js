/**
 * 賜豪「閲」遊記 — 學生個人帳户系統（教師開帳、學號＋密碼登入、首次入學男女選角）
 * 設計原則：
 * 1. 不設公開註冊，所有學生帳户（預設 4A01–4A30）均由教師預先開立。
 * 2. 支援 4–6 位數密碼／PIN 碼驗證，並優先接駁 Google Apps Script 跨 iPad 同步；
 *    未接駁雲端時自動於本機離線開箱即用。
 * 3. 教師後台保有重設密碼、重設性別及批次匯入／匯出帳户名單權限。
 */

import {
  DEFAULT_TEACHER_PIN,
  PASSWORD_PATTERN,
  STUDENT_IDS,
  STUDENT_ID_PATTERN,
  getDefaultInitialPassword
} from "./config.js";
import {
  hashPin,
  loadProfile,
  normalizeProfile,
  safeGet,
  safeSet,
  saveActiveSession,
  saveProfile
} from "./state.js";
import {
  cloudSaveStudentProfile,
  cloudStudentLogin,
  cloudTeacherResetAccount,
  cloudTeacherSyncAccounts,
  isCloudSyncConfigured
} from "./cloud-sync.js";

const ACCOUNTS_KEY = "chihao_4a_accounts_v2";
const TEACHER_PIN_KEY = "chihao_4a_teacher_pin_v2";

function buildDefaultAccountsMap() {
  const map = {};
  for (const id of STUDENT_IDS) {
    const initPwd = getDefaultInitialPassword(id);
    map[id] = {
      studentId: id,
      passwordHash: hashPin(id, initPwd),
      initialPasswordHint: initPwd, // 僅供教師後台查閲預設初始碼；一旦自訂修改可選擇更新
      active: true,
      updatedAt: Date.now()
    };
  }
  return map;
}

export function loadAccountsMap() {
  const raw = safeGet(ACCOUNTS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && Object.keys(parsed).length > 0) {
        // 補齊任何缺漏的 4A01–4A30 帳户
        const defaults = buildDefaultAccountsMap();
        return { ...defaults, ...parsed };
      }
    } catch {
      // 忽略損毀資料
    }
  }
  const initial = buildDefaultAccountsMap();
  safeSet(ACCOUNTS_KEY, JSON.stringify(initial));
  return initial;
}

export function saveAccountsMap(map) {
  return safeSet(ACCOUNTS_KEY, JSON.stringify(map));
}

export function getTeacherPin() {
  return safeGet(TEACHER_PIN_KEY) || DEFAULT_TEACHER_PIN;
}

export function verifyTeacherPin(input) {
  return String(input || "").trim() === getTeacherPin();
}

export function setTeacherPin(newPin) {
  const clean = String(newPin || "").trim();
  if (!/^\d{4,6}$/.test(clean)) return false;
  safeSet(TEACHER_PIN_KEY, clean);
  return true;
}

/**
 * 驗證並登入學生帳户
 * - 若已配置雲端 Apps Script 端點，優先向雲端驗證並拉取最新跨 iPad 個人檔案
 * - 否則使用本機教師開帳名單驗證
 */
export async function authenticateStudent(studentId, password) {
  const cleanId = String(studentId || "").trim().toUpperCase();
  const cleanPwd = String(password || "").trim();

  if (!STUDENT_ID_PATTERN.test(cleanId)) {
    return { ok: false, message: "請選擇正確的 4A 學號（4A01–4A30）。" };
  }
  if (!PASSWORD_PATTERN.test(cleanPwd)) {
    return { ok: false, message: "請輸入 4 至 6 位數字密碼。" };
  }

  const pwdHash = hashPin(cleanId, cleanPwd);
  const localProfile = loadProfile(cleanId);

  // 1. 若已接駁雲端，嘗試雲端登入與跨裝置進度合併
  if (isCloudSyncConfigured()) {
    const cloudRes = await cloudStudentLogin(cleanId, pwdHash);
    if (cloudRes && cloudRes.ok) {
      const merged = cloudRes.profile
        ? normalizeProfile(cloudRes.profile, cleanId)
        : localProfile;
      // 若雲端記錄了性別，以雲端為主
      if (cloudRes.gender === "boy" || cloudRes.gender === "girl") {
        merged.gender = cloudRes.gender;
      } else if (cloudRes.gender === "") {
        merged.gender = null;
      }
      saveProfile(merged);
      saveActiveSession(cleanId, "cloud");
      return {
        ok: true,
        mode: "cloud",
        profile: merged,
        needsOnboarding: !merged.gender
      };
    }
    if (cloudRes && !cloudRes.offline && cloudRes.error === "invalid_credentials") {
      return { ok: false, message: "學號或密碼錯誤，如忘記密碼請向老師查詢或重設。" };
    }
    // 若網路暫時離線，往下嘗試本機驗證
  }

  // 2. 本機教師開帳名單驗證
  const accounts = loadAccountsMap();
  const acct = accounts[cleanId];
  if (!acct || acct.active === false) {
    return { ok: false, message: "此學號尚未開通帳户，請聯絡中文科老師。" };
  }
  if (acct.passwordHash !== pwdHash) {
    return { ok: false, message: "密碼不正確，請再試一次（預設密碼可向老師查詢）。" };
  }

  saveActiveSession(cleanId, "local");
  return {
    ok: true,
    mode: "local",
    profile: localProfile,
    needsOnboarding: !localProfile.gender
  };
}

/**
 * 首次「入學登記」選擇男／女 3D 角色形象並同步雲端
 */
export async function selectStudentGender(profile, gender) {
  if (!profile || (gender !== "boy" && gender !== "girl")) return false;
  profile.gender = gender;
  saveProfile(profile);
  if (isCloudSyncConfigured()) {
    cloudSaveStudentProfile(profile).catch(() => {});
  }
  return true;
}

/**
 * 教師重設單一學生密碼（4–6 位數）
 */
export async function teacherResetStudentPassword(studentId, newPassword) {
  const cleanId = String(studentId || "").trim().toUpperCase();
  const cleanPwd = String(newPassword || "").trim();
  if (!STUDENT_ID_PATTERN.test(cleanId) || !PASSWORD_PATTERN.test(cleanPwd)) {
    return { ok: false, message: "密碼須為 4 至 6 位純數字。" };
  }
  const accounts = loadAccountsMap();
  const pwdHash = hashPin(cleanId, cleanPwd);
  accounts[cleanId] = {
    ...(accounts[cleanId] || { studentId: cleanId, active: true }),
    passwordHash: pwdHash,
    initialPasswordHint: cleanPwd,
    updatedAt: Date.now()
  };
  saveAccountsMap(accounts);

  if (isCloudSyncConfigured()) {
    await cloudTeacherResetAccount(cleanId, { passwordHash: pwdHash }, getTeacherPin());
  }
  return { ok: true, studentId: cleanId, newPassword: cleanPwd };
}

/**
 * 教師重設學生性別（清除 gender，使該學生下次登入重新進入「入學登記」選角）
 */
export async function teacherResetStudentGender(studentId) {
  const cleanId = String(studentId || "").trim().toUpperCase();
  if (!STUDENT_ID_PATTERN.test(cleanId)) {
    return { ok: false, message: "無效學號。" };
  }
  const profile = loadProfile(cleanId);
  profile.gender = null;
  saveProfile(profile);

  if (isCloudSyncConfigured()) {
    await cloudTeacherResetAccount(cleanId, { resetGender: true }, getTeacherPin());
  }
  return { ok: true, profile };
}

/**
 * 教師批次產生 4A01–4A30 密碼（default = 0401..0430；random4 = 隨機 4 位數；random6 = 隨機 6 位數）
 */
export async function teacherBulkProvisionAccounts(mode = "default") {
  const accounts = loadAccountsMap();
  const exportedRows = [];
  const cloudPayload = [];

  for (const id of STUDENT_IDS) {
    let pwd;
    if (mode === "random4") {
      pwd = String(Math.floor(1000 + Math.random() * 9000));
    } else if (mode === "random6") {
      pwd = String(Math.floor(100000 + Math.random() * 900000));
    } else {
      pwd = getDefaultInitialPassword(id);
    }
    const pwdHash = hashPin(id, pwd);
    accounts[id] = {
      studentId: id,
      passwordHash: pwdHash,
      initialPasswordHint: pwd,
      active: true,
      updatedAt: Date.now()
    };
    exportedRows.push({ 學號: id, 初始密碼: pwd });
    cloudPayload.push({ studentId: id, passwordHash: pwdHash });
  }

  saveAccountsMap(accounts);
  if (isCloudSyncConfigured()) {
    await cloudTeacherSyncAccounts(cloudPayload, getTeacherPin());
  }
  return exportedRows;
}

/**
 * 教師匯入自訂帳户密碼名單（陣列：[{ studentId, password }]）
 */
export async function teacherImportAccountsList(entries) {
  const accounts = loadAccountsMap();
  let updatedCount = 0;
  const errors = [];
  const cloudPayload = [];

  for (let i = 0; i < entries.length; i++) {
    const id = String(entries[i].studentId || "").trim().toUpperCase();
    const pwd = String(entries[i].password || "").trim();
    if (!STUDENT_ID_PATTERN.test(id)) {
      errors.push(`第 ${i + 2} 列：學號「${id}」不在 4A01–4A30 範圍內`);
      continue;
    }
    if (!PASSWORD_PATTERN.test(pwd)) {
      errors.push(`第 ${i + 2} 列（${id}）：密碼須為 4–6 位純數字`);
      continue;
    }
    const pwdHash = hashPin(id, pwd);
    accounts[id] = {
      studentId: id,
      passwordHash: pwdHash,
      initialPasswordHint: pwd,
      active: true,
      updatedAt: Date.now()
    };
    cloudPayload.push({ studentId: id, passwordHash: pwdHash });
    updatedCount++;
  }

  if (updatedCount > 0) {
    saveAccountsMap(accounts);
    if (isCloudSyncConfigured()) {
      await cloudTeacherSyncAccounts(cloudPayload, getTeacherPin());
    }
  }
  return { updatedCount, errors };
}

/**
 * 取得全班 30 個帳户摘要供教師後台顯示
 */
export function getAllAccountsSummary() {
  const accounts = loadAccountsMap();
  return STUDENT_IDS.map(id => {
    const acct = accounts[id];
    const profile = loadProfile(id);
    return {
      studentId: id,
      passwordHint: acct?.initialPasswordHint || getDefaultInitialPassword(id),
      gender: profile.gender,
      xp: profile.xp || 0,
      coins: profile.coins || 0,
      bestCombo: profile.bestCombo || 0
    };
  });
}
