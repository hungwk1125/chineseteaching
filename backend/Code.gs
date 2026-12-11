/**
 * 賜豪「閲」遊記 — Google Sheets 雲端帳户、跨 iPad 進度與 4A 龍虎榜後端（Google Apps Script）
 * 保良局王賜豪（田心谷）小學 2026–2027 學年 4A 班第二學期中文科
 *
 * 工作表結構（首次執行自動建立）：
 * 1. 4A_Accounts     — 教師開立之學生帳户（studentId, passwordHash, gender, active, updatedAt）
 * 2. 4A_Profiles     — 學生跨 iPad 個人檔案（studentId, xp, coins, bestCombo, gender, profileJson, updatedAt）
 * 3. 4A_Leaderboard  — 全班龍虎榜（相容 V1，僅顯示學號、XP 與最高連擊）
 * 4. 4A_QuestionBank — 教師由後台同步上載之雲端題庫 JSON
 */

const SHEET_ACCOUNTS = "4A_Accounts";
const SHEET_PROFILES = "4A_Profiles";
const SHEET_LEADERBOARD = "4A_Leaderboard";
const SHEET_BANK = "4A_QuestionBank";

const STUDENT_ID_REGEX = /^4A(0[1-9]|[12][0-9]|30)$/;
const MAX_XP_DELTA_PER_ROUND = 500;
const MAX_BEST_COMBO = 999;

// 教師管理密鑰（部署後請於 Script Properties 設定 TEACHER_PIN，或直接修改以下預設值）
const DEFAULT_TEACHER_PIN = "2026";

function getTeacherPin_() {
  try {
    const prop = PropertiesService.getScriptProperties().getProperty("TEACHER_PIN");
    return prop ? String(prop).trim() : DEFAULT_TEACHER_PIN;
  } catch (e) {
    return DEFAULT_TEACHER_PIN;
  }
}

function buildJsonOutput_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function formatHkTimestamp_() {
  return Utilities.formatDate(new Date(), "Asia/Hong_Kong", "yyyy-MM-dd HH:mm:ss");
}

function hashPinCompat_(studentId, digits) {
  const str = "chihao4a::" + studentId + "::" + digits;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return "pin_" + (h >>> 0).toString(16);
}

function getOrCreateSheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function ensureDefaultAccounts_(sheet) {
  if (sheet.getLastRow() >= 2) return;
  const now = formatHkTimestamp_();
  const rows = [];
  for (let i = 1; i <= 30; i++) {
    const num = (i < 10 ? "0" : "") + i;
    const id = "4A" + num;
    const initPwd = "04" + num;
    rows.push([id, hashPinCompat_(id, initPwd), "", "TRUE", now]);
  }
  sheet.getRange(2, 1, rows.length, 5).setValues(rows);
}

function findRowByStudentId_(sheet, studentId) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || "").trim() === studentId) {
      return i + 2;
    }
  }
  return -1;
}

/**
 * GET: 讀取龍虎榜（預設）或讀取雲端題庫（?action=questionBank）
 */
function doGet(e) {
  try {
    const action = e && e.parameter && e.parameter.action ? String(e.parameter.action) : "leaderboard";

    if (action === "questionBank") {
      const bankSheet = getOrCreateSheet_(SHEET_BANK, ["key", "json", "updatedAt"]);
      if (bankSheet.getLastRow() >= 2) {
        const raw = String(bankSheet.getRange(2, 2).getValue() || "");
        const updatedAt = String(bankSheet.getRange(2, 3).getValue() || "");
        return buildJsonOutput_({ ok: true, questionBank: raw ? JSON.parse(raw) : null, updatedAt: updatedAt });
      }
      return buildJsonOutput_({ ok: true, questionBank: null });
    }

    const sheet = getOrCreateSheet_(SHEET_LEADERBOARD, ["studentId", "xp", "bestCombo", "updatedAt"]);
    const lastRow = sheet.getLastRow();
    const rankings = [];

    if (lastRow >= 2) {
      const values = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
      for (let i = 0; i < values.length; i++) {
        const studentId = String(values[i][0] || "").trim();
        if (!STUDENT_ID_REGEX.test(studentId)) continue;
        const xp = Math.max(0, Math.floor(Number(values[i][1]) || 0));
        const bestCombo = Math.max(0, Math.floor(Number(values[i][2]) || 0));
        const updatedAt = String(values[i][3] || "");
        rankings.push({ studentId: studentId, xp: xp, bestCombo: bestCombo, updatedAt: updatedAt });
      }
    }

    rankings.sort(function (a, b) {
      return (b.xp - a.xp) || (b.bestCombo - a.bestCombo) || a.studentId.localeCompare(b.studentId);
    });

    return buildJsonOutput_({ ok: true, updatedAt: formatHkTimestamp_(), rankings: rankings });
  } catch (err) {
    return buildJsonOutput_({ ok: false, error: "read_failed", message: String(err) });
  }
}

/**
 * POST: 處理帳户登入、跨 iPad 個人檔案同步、龍虎榜提交、教師開帳與題庫同步
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : "";
    const body = JSON.parse(rawBody || "{}");
    const action = String(body.action || "submitScore");
    const nowText = formatHkTimestamp_();

    // 1. 學生帳户登入與拉取個人檔案
    if (action === "login") {
      const studentId = String(body.studentId || "").trim();
      const passwordHash = String(body.passwordHash || "").trim();
      if (!STUDENT_ID_REGEX.test(studentId)) {
        return buildJsonOutput_({ ok: false, error: "invalid_student_id" });
      }

      const acctSheet = getOrCreateSheet_(SHEET_ACCOUNTS, ["studentId", "passwordHash", "gender", "active", "updatedAt"]);
      ensureDefaultAccounts_(acctSheet);

      const acctRow = findRowByStudentId_(acctSheet, studentId);
      if (acctRow === -1) {
        return buildJsonOutput_({ ok: false, error: "invalid_credentials" });
      }
      const acctVals = acctSheet.getRange(acctRow, 1, 1, 5).getValues()[0];
      const storedHash = String(acctVals[1] || "").trim();
      const storedGender = String(acctVals[2] || "").trim();
      const isActive = String(acctVals[3] || "TRUE").toUpperCase() !== "FALSE";

      if (!isActive || storedHash !== passwordHash) {
        return buildJsonOutput_({ ok: false, error: "invalid_credentials" });
      }

      const profSheet = getOrCreateSheet_(SHEET_PROFILES, ["studentId", "xp", "coins", "bestCombo", "gender", "profileJson", "updatedAt"]);
      const profRow = findRowByStudentId_(profSheet, studentId);
      let profile = null;
      if (profRow !== -1) {
        const rawProf = String(profSheet.getRange(profRow, 6).getValue() || "");
        if (rawProf) {
          try { profile = JSON.parse(rawProf); } catch (ignore) {}
        }
      }

      return buildJsonOutput_({
        ok: true,
        studentId: studentId,
        gender: storedGender,
        profile: profile,
        updatedAt: nowText
      });
    }

    // 2. 跨 iPad 儲存學生個人檔案
    if (action === "saveProfile") {
      const studentId = String(body.studentId || "").trim();
      const profile = body.profile || {};
      if (!STUDENT_ID_REGEX.test(studentId)) {
        return buildJsonOutput_({ ok: false, error: "invalid_student_id" });
      }

      const gender = profile.gender === "boy" || profile.gender === "girl" ? profile.gender : "";
      const xp = Math.max(0, Math.floor(Number(profile.xp) || 0));
      const coins = Math.max(0, Math.floor(Number(profile.coins) || 0));
      const bestCombo = Math.min(MAX_BEST_COMBO, Math.max(0, Math.floor(Number(profile.bestCombo) || 0)));

      const profSheet = getOrCreateSheet_(SHEET_PROFILES, ["studentId", "xp", "coins", "bestCombo", "gender", "profileJson", "updatedAt"]);
      const row = findRowByStudentId_(profSheet, studentId);
      const record = [studentId, xp, coins, bestCombo, gender, JSON.stringify(profile), nowText];
      if (row === -1) {
        profSheet.appendRow(record);
      } else {
        profSheet.getRange(row, 1, 1, 7).setValues([record]);
      }

      // 同步寫回帳户表性別欄
      const acctSheet = getOrCreateSheet_(SHEET_ACCOUNTS, ["studentId", "passwordHash", "gender", "active", "updatedAt"]);
      ensureDefaultAccounts_(acctSheet);
      const acctRow = findRowByStudentId_(acctSheet, studentId);
      if (acctRow !== -1) {
        acctSheet.getRange(acctRow, 3).setValue(gender);
        acctSheet.getRange(acctRow, 5).setValue(nowText);
      }

      return buildJsonOutput_({ ok: true, studentId: studentId, updatedAt: nowText });
    }

    // 3. 教師批次開立／更新帳户密碼
    if (action === "teacherBulkAccounts") {
      if (String(body.teacherPin || "").trim() !== getTeacherPin_()) {
        return buildJsonOutput_({ ok: false, error: "unauthorized_teacher" });
      }
      const list = Array.isArray(body.accounts) ? body.accounts : [];
      const acctSheet = getOrCreateSheet_(SHEET_ACCOUNTS, ["studentId", "passwordHash", "gender", "active", "updatedAt"]);
      ensureDefaultAccounts_(acctSheet);

      for (let i = 0; i < list.length; i++) {
        const sid = String(list[i].studentId || "").trim();
        const ph = String(list[i].passwordHash || "").trim();
        if (!STUDENT_ID_REGEX.test(sid) || !ph) continue;
        const r = findRowByStudentId_(acctSheet, sid);
        if (r === -1) {
          acctSheet.appendRow([sid, ph, "", "TRUE", nowText]);
        } else {
          acctSheet.getRange(r, 2).setValue(ph);
          acctSheet.getRange(r, 5).setValue(nowText);
        }
      }
      return buildJsonOutput_({ ok: true, count: list.length, updatedAt: nowText });
    }

    // 4. 教師重設單一學生密碼或性別
    if (action === "teacherResetAccount") {
      if (String(body.teacherPin || "").trim() !== getTeacherPin_()) {
        return buildJsonOutput_({ ok: false, error: "unauthorized_teacher" });
      }
      const sid = String(body.studentId || "").trim();
      if (!STUDENT_ID_REGEX.test(sid)) {
        return buildJsonOutput_({ ok: false, error: "invalid_student_id" });
      }
      const acctSheet = getOrCreateSheet_(SHEET_ACCOUNTS, ["studentId", "passwordHash", "gender", "active", "updatedAt"]);
      ensureDefaultAccounts_(acctSheet);
      const r = findRowByStudentId_(acctSheet, sid);
      if (r !== -1) {
        if (body.passwordHash) acctSheet.getRange(r, 2).setValue(String(body.passwordHash));
        if (body.resetGender) acctSheet.getRange(r, 3).setValue("");
        acctSheet.getRange(r, 5).setValue(nowText);
      }
      if (body.resetGender) {
        const profSheet = getOrCreateSheet_(SHEET_PROFILES, ["studentId", "xp", "coins", "bestCombo", "gender", "profileJson", "updatedAt"]);
        const pr = findRowByStudentId_(profSheet, sid);
        if (pr !== -1) {
          profSheet.getRange(pr, 5).setValue("");
          const rawP = String(profSheet.getRange(pr, 6).getValue() || "");
          if (rawP) {
            try {
              const pObj = JSON.parse(rawP);
              pObj.gender = null;
              profSheet.getRange(pr, 6).setValue(JSON.stringify(pObj));
            } catch (ignore) {}
          }
        }
      }
      return buildJsonOutput_({ ok: true, studentId: sid, updatedAt: nowText });
    }

    // 5. 教師寫入雲端題庫 JSON
    if (action === "saveQuestionBank") {
      if (String(body.teacherPin || "").trim() !== getTeacherPin_()) {
        return buildJsonOutput_({ ok: false, error: "unauthorized_teacher" });
      }
      const bankSheet = getOrCreateSheet_(SHEET_BANK, ["key", "json", "updatedAt"]);
      const rowData = ["default", JSON.stringify(body.questionBank || {}), nowText];
      if (bankSheet.getLastRow() < 2) {
        bankSheet.appendRow(rowData);
      } else {
        bankSheet.getRange(2, 1, 1, 3).setValues([rowData]);
      }
      return buildJsonOutput_({ ok: true, updatedAt: nowText });
    }

    // 6. 預設動作（相容 V1）：提交單局 XP 至 4A_Leaderboard
    const studentId = String(body.studentId || "").trim();
    if (!STUDENT_ID_REGEX.test(studentId)) {
      return buildJsonOutput_({ ok: false, error: "invalid_student_id" });
    }
    const rawDelta = Math.floor(Number(body.xpDelta) || 0);
    const xpDelta = Math.min(MAX_XP_DELTA_PER_ROUND, Math.max(0, rawDelta));
    const incomingCombo = Math.min(MAX_BEST_COMBO, Math.max(0, Math.floor(Number(body.bestCombo) || 0)));

    const lbSheet = getOrCreateSheet_(SHEET_LEADERBOARD, ["studentId", "xp", "bestCombo", "updatedAt"]);
    const targetRow = findRowByStudentId_(lbSheet, studentId);
    let currentXp = 0;
    let currentCombo = 0;
    if (targetRow !== -1) {
      const vals = lbSheet.getRange(targetRow, 2, 1, 2).getValues()[0];
      currentXp = Math.max(0, Math.floor(Number(vals[0]) || 0));
      currentCombo = Math.max(0, Math.floor(Number(vals[1]) || 0));
    }

    const nextXp = currentXp + xpDelta;
    const nextCombo = Math.max(currentCombo, incomingCombo);
    if (targetRow === -1) {
      lbSheet.appendRow([studentId, nextXp, nextCombo, nowText]);
    } else {
      lbSheet.getRange(targetRow, 2, 1, 3).setValues([[nextXp, nextCombo, nowText]]);
    }

    return buildJsonOutput_({
      ok: true,
      studentId: studentId,
      xp: nextXp,
      bestCombo: nextCombo,
      updatedAt: nowText
    });
  } catch (err) {
    return buildJsonOutput_({ ok: false, error: "write_failed", message: String(err) });
  } finally {
    lock.releaseLock();
  }
}
