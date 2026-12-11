/**
 * 賜豪「閲」遊記 — 跨 iPad 雲端同步適配層（支援 Google Apps Script + Google Sheets）
 * 同時預留統一介面以便日後切換至 Firebase Auth / Firestore
 */

import { getCloudEndpoint } from "./state.js";

const DEFAULT_TIMEOUT_MS = 9000;

async function postCloudAction(payload) {
  const endpoint = getCloudEndpoint();
  if (!endpoint) {
    return { ok: false, offline: true, error: "no_endpoint" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) {
      return { ok: false, error: `http_${res.status}` };
    }
    const data = await res.json();
    return data && typeof data === "object" ? data : { ok: false, error: "invalid_json" };
  } catch (err) {
    return { ok: false, offline: true, error: String(err?.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

export function isCloudSyncConfigured() {
  return Boolean(getCloudEndpoint());
}

/**
 * 學生帳户雲端登入與拉取個人檔案（進度、賜豪存摺、已購裝備、男女性別）
 */
export async function cloudStudentLogin(studentId, passwordHash) {
  return postCloudAction({
    action: "login",
    studentId,
    passwordHash
  });
}

/**
 * 同步完整學生個人檔案至雲端（支援跨 iPad 無縫接續）
 */
export async function cloudSaveStudentProfile(profile) {
  if (!profile?.id) return { ok: false, error: "missing_profile" };
  return postCloudAction({
    action: "saveProfile",
    studentId: profile.id,
    profile: {
      id: profile.id,
      gender: profile.gender || "",
      xp: profile.xp || 0,
      coins: profile.coins || 0,
      bestCombo: profile.bestCombo || 0,
      ownedPets: profile.ownedPets || [],
      equippedPet: profile.equippedPet || null,
      ownedOutfits: profile.ownedOutfits || ["outfit_uniform"],
      equippedOutfit: profile.equippedOutfit || "outfit_uniform",
      ownedWeapons: profile.ownedWeapons || ["wp_basic"],
      equippedWeapon: profile.equippedWeapon || "wp_basic",
      ownedGifts: profile.ownedGifts || [],
      questState: profile.questState || {},
      ledger: (profile.ledger || []).slice(0, 60),
      updatedAt: profile.updatedAt || Date.now()
    }
  });
}

/**
 * 教師批次開帳／更新帳户密碼至雲端
 */
export async function cloudTeacherSyncAccounts(accounts, teacherPin) {
  return postCloudAction({
    action: "teacherBulkAccounts",
    teacherPin,
    accounts
  });
}

/**
 * 教師重設單一學生密碼或性別
 */
export async function cloudTeacherResetAccount(studentId, options, teacherPin) {
  return postCloudAction({
    action: "teacherResetAccount",
    teacherPin,
    studentId,
    passwordHash: options.passwordHash || null,
    resetGender: Boolean(options.resetGender)
  });
}

/**
 * 教師將更新後的題庫寫入雲端資料庫
 */
export async function cloudSaveQuestionBank(questionBank, teacherPin) {
  return postCloudAction({
    action: "saveQuestionBank",
    teacherPin,
    questionBank
  });
}
