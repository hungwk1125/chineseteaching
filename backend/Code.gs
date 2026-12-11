/**
 * 賜豪文學院 — Google Sheets 4A 班雲端龍虎榜後端（Google Apps Script）
 * 保良局王賜豪（田心谷）小學 2026–2027 學年 4A 班第二學期中文科
 *
 * 安全設計：
 * 1. 嚴格白名單驗證學號（4A01–4A30），拒絕任何其他字串或學生姓名。
 * 2. 使用 LockService.getScriptLock() 防止全班同時提交成績時寫入衝突。
 * 3. 以單局 XP 增量（xpDelta，上限 500）累加，並僅保留歷史最高連擊（bestCombo）。
 */

const SHEET_NAME = "4A_Leaderboard";
const STUDENT_ID_REGEX = /^4A(0[1-9]|[12][0-9]|30)$/;
const MAX_XP_DELTA_PER_ROUND = 500;
const MAX_BEST_COMBO = 999;

function getOrCreateLeaderboardSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(["studentId", "xp", "bestCombo", "updatedAt"]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function buildJsonOutput_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function formatHkTimestamp_() {
  return Utilities.formatDate(new Date(), "Asia/Hong_Kong", "yyyy-MM-dd HH:mm:ss");
}

/**
 * GET: 讀取 4A01–4A30 龍虎榜排名
 */
function doGet() {
  try {
    const sheet = getOrCreateLeaderboardSheet_();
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

    return buildJsonOutput_({
      ok: true,
      updatedAt: formatHkTimestamp_(),
      rankings: rankings
    });
  } catch (err) {
    return buildJsonOutput_({
      ok: false,
      error: "read_failed",
      message: String(err)
    });
  }
}

/**
 * POST: 學生完成一局後原子累加 XP 並更新最高連擊
 * 請求 Body（text/plain JSON）：{ "studentId": "4A08", "xpDelta": 95, "bestCombo": 5 }
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);

    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : "";
    const body = JSON.parse(rawBody || "{}");
    const studentId = String(body.studentId || "").trim();

    if (!STUDENT_ID_REGEX.test(studentId)) {
      return buildJsonOutput_({
        ok: false,
        error: "invalid_student_id"
      });
    }

    const rawDelta = Math.floor(Number(body.xpDelta) || 0);
    const xpDelta = Math.min(MAX_XP_DELTA_PER_ROUND, Math.max(0, rawDelta));
    const incomingCombo = Math.min(MAX_BEST_COMBO, Math.max(0, Math.floor(Number(body.bestCombo) || 0)));
    const nowText = formatHkTimestamp_();

    const sheet = getOrCreateLeaderboardSheet_();
    const lastRow = sheet.getLastRow();
    let targetRow = -1;
    let currentXp = 0;
    let currentCombo = 0;

    if (lastRow >= 2) {
      const rows = sheet.getRange(2, 1, lastRow - 1, 3).getValues();
      for (let i = 0; i < rows.length; i++) {
        if (String(rows[i][0] || "").trim() === studentId) {
          targetRow = i + 2;
          currentXp = Math.max(0, Math.floor(Number(rows[i][1]) || 0));
          currentCombo = Math.max(0, Math.floor(Number(rows[i][2]) || 0));
          break;
        }
      }
    }

    const nextXp = currentXp + xpDelta;
    const nextCombo = Math.max(currentCombo, incomingCombo);

    if (targetRow === -1) {
      sheet.appendRow([studentId, nextXp, nextCombo, nowText]);
    } else {
      sheet.getRange(targetRow, 2, 1, 3).setValues([[nextXp, nextCombo, nowText]]);
    }

    return buildJsonOutput_({
      ok: true,
      studentId: studentId,
      xp: nextXp,
      bestCombo: nextCombo,
      updatedAt: nowText
    });
  } catch (err) {
    return buildJsonOutput_({
      ok: false,
      error: "write_failed",
      message: String(err)
    });
  } finally {
    lock.releaseLock();
  }
}
