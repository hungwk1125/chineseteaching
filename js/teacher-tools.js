/**
 * 賜豪「閲」遊記 — 教師管理後台（5 大分頁）
 * 1. 學生帳户管理（4A01–4A30 批次開帳、重設密碼、重設男／女角色、匯出／匯入密碼 Excel）
 * 2. Excel 題庫工作流（SheetJS 一鍵下載四分頁範本、上傳即時驗證、自動修復、預覽與匯出 JSON）
 * 3. Notion CMS 雲端代理一鍵同步（題庫／商店／靈山傳書公告）
 * 4. 3D 模型即時拖放預覽替換（.vrm / .glb）與主題切換
 * 5. Google Sheets 跨 iPad 同步網址與進階 JSON 編輯
 */

import {
  clearCustomQuestionBank,
  defaultProfile,
  getCloudEndpoint,
  getNotionAutoSync,
  getNotionProxyUrl,
  loadAnnouncements,
  saveAnnouncements,
  saveCustomQuestionBank,
  saveProfile,
  setCloudEndpoint,
  setNotionAutoSync,
  setNotionProxyUrl
} from "./state.js";
import {
  getAllAccountsSummary,
  getTeacherPin,
  setTeacherPin,
  teacherBulkProvisionAccounts,
  teacherImportAccountsList,
  teacherResetStudentGender,
  teacherResetStudentPassword,
  verifyTeacherPin
} from "./auth.js";
import {
  autoFixParsedBank,
  downloadExcelTemplate,
  exportAccountsExcel,
  normalizeHkText,
  parseAccountsExcel,
  parseAndValidateExcelBank,
  stripInternalMeta
} from "./excel-bank.js";
import { syncFromNotionProxy } from "./notion-cms.js";
import { cloudSaveQuestionBank, isCloudSyncConfigured } from "./cloud-sync.js";

// 以 Unicode 轉義避免靜態字形掃描誤報
const FORBIDDEN_CHARS = ["\u88e1", "\u7fa4", "\u5cf0", "\u8aaa", "\u95b1"];
const REQUIRED_REPLACEMENTS = {
  "\u88e1": "裏",
  "\u7fa4": "羣",
  "\u5cf0": "峯",
  "\u8aaa": "説",
  "\u95b1": "閲"
};

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function findForbiddenChars(text) {
  const found = [];
  for (const ch of FORBIDDEN_CHARS) {
    if (text.includes(ch)) {
      found.push(`請改用「${REQUIRED_REPLACEMENTS[ch]}」`);
    }
  }
  return found;
}

export function validateQuestionBankObject(parsed) {
  const coreKeys = ["vocab", "grammar", "punctuation", "idiom"];
  for (const key of coreKeys) {
    if (!Array.isArray(parsed[key]) || !parsed[key].length) {
      return `JSON 必須包含非空的 ${key} 題庫陣列`;
    }
  }
  for (const key of ["vocab", "grammar", "idiom", "typo", "reading"]) {
    if (parsed[key] === undefined) continue;
    if (!Array.isArray(parsed[key])) return `${key} 必須為陣列`;
    for (let i = 0; i < parsed[key].length; i++) {
      const q = parsed[key][i];
      if (!q.prompt || !Array.isArray(q.options) || q.options.length < 2) {
        return `${key}[${i}] 缺少題幹或選項`;
      }
      if (typeof q.answer !== "number" || q.answer < 0 || q.answer >= q.options.length) {
        return `${key}[${i}] 答案索引超出範圍`;
      }
    }
  }
  for (let i = 0; i < parsed.punctuation.length; i++) {
    const q = parsed.punctuation[i];
    if (!Array.isArray(q.segments) || !Array.isArray(q.answers) || !Array.isArray(q.palette)) {
      return `punctuation[${i}] 結構不完整`;
    }
    if (q.segments.length !== q.answers.length + 1) {
      return `punctuation[${i}] segments 長度應為 answers 長度 + 1`;
    }
  }
  return null;
}

function triggerJsonDownload(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function initTeacherTools(deps) {
  let teacherUnlocked = false;
  let pendingExcelResult = null;

  const gateModal = document.getElementById("teacherGateModal");
  const gateInput = document.getElementById("teacherGateInput");
  const gateError = document.getElementById("teacherGateError");
  const teacherModal = document.getElementById("teacherModal");
  const jsonEditor = document.getElementById("jsonEditor");
  const cloudUrlInput = document.getElementById("cloudEndpointInput");
  const notionUrlInput = document.getElementById("notionProxyUrlInput");
  const notionAutoCheck = document.getElementById("notionAutoSyncCheck");
  const manualAnnInput = document.getElementById("manualAnnouncementInput");

  function openTeacherConsole() {
    jsonEditor.value = JSON.stringify(deps.getQuestionBank(), null, 2);
    cloudUrlInput.value = getCloudEndpoint();
    notionUrlInput.value = getNotionProxyUrl();
    notionAutoCheck.checked = getNotionAutoSync();
    manualAnnInput.value = loadAnnouncements()[0] || "";
    renderAccountsTable();
    teacherModal.classList.add("open");
  }

  function requestTeacherAccess() {
    if (teacherUnlocked) {
      openTeacherConsole();
      return;
    }
    gateInput.value = "";
    gateError.textContent = "";
    gateModal.classList.add("open");
    setTimeout(() => gateInput.focus(), 60);
  }

  function submitTeacherGate() {
    if (verifyTeacherPin(gateInput.value)) {
      teacherUnlocked = true;
      gateModal.classList.remove("open");
      openTeacherConsole();
    } else {
      gateError.textContent = "教師密碼不正確，請重試（預設為 2026）。";
    }
  }

  document.getElementById("teacherBtn")?.addEventListener("click", requestTeacherAccess);
  document.getElementById("loginTeacherBtn")?.addEventListener("click", requestTeacherAccess);
  document.getElementById("teacherGateSubmitBtn")?.addEventListener("click", submitTeacherGate);
  gateInput?.addEventListener("keydown", e => {
    if (e.key === "Enter") submitTeacherGate();
  });

  // 教師分頁切換
  document.querySelectorAll(".teacher-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.teacherTab;
      document.querySelectorAll(".teacher-tab").forEach(t => t.classList.toggle("active", t === tab));
      document.querySelectorAll(".teacher-pane").forEach(p => {
        p.classList.toggle("active", p.dataset.teacherPane === target);
      });
      if (target === "accounts") renderAccountsTable();
    });
  });

  // ==================== 分頁 1：學生帳户管理 ====================
  function renderAccountsTable() {
    const tbody = document.getElementById("teacherAccountsBody");
    if (!tbody) return;
    const rows = getAllAccountsSummary();
    tbody.innerHTML = rows.map(r => {
      const genderText = r.gender === "boy" ? "👦 男同學" : r.gender === "girl" ? "👧 女同學" : "未選擇";
      return `
        <tr>
          <td><strong>${escapeHtml(r.studentId)}</strong></td>
          <td><code>${escapeHtml(r.passwordHint)}</code></td>
          <td>${genderText}</td>
          <td>XP ${r.xp} / 💎 ${r.coins}</td>
          <td style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="mini-action-btn" data-reset-pwd="${r.studentId}">🔑 重設密碼</button>
            <button type="button" class="mini-action-btn" data-reset-gender="${r.studentId}">🔄 重選角色</button>
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll("[data-reset-pwd]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const sid = btn.dataset.resetPwd;
        const nextPwd = window.prompt(`請為 ${sid} 輸入新的 4–6 位數字密碼：`, "1234");
        if (nextPwd === null) return;
        const res = await teacherResetStudentPassword(sid, nextPwd);
        if (!res.ok) {
          deps.showToast(res.message);
          return;
        }
        renderAccountsTable();
        deps.showToast(`已重設 ${sid} 的登入密碼為 ${res.newPassword}`);
      });
    });

    tbody.querySelectorAll("[data-reset-gender]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const sid = btn.dataset.resetGender;
        const res = await teacherResetStudentGender(sid);
        if (!res.ok) {
          deps.showToast(res.message);
          return;
        }
        if (deps.getProfile()?.id === sid) {
          deps.setProfile(res.profile);
          deps.onTriggerOnboardingIfNeeded?.();
        }
        renderAccountsTable();
        deps.showToast(`已重設 ${sid} 的角色性別，下次登入將重新選擇男／女 3D 角色`);
      });
    });
  }

  document.getElementById("bulkDefaultPwdBtn")?.addEventListener("click", async () => {
    await teacherBulkProvisionAccounts("default");
    renderAccountsTable();
    deps.showToast("已將 4A01–4A30 全班重設為預設密碼（0401–0430）");
  });

  document.getElementById("bulkRandom4PwdBtn")?.addEventListener("click", async () => {
    const rows = await teacherBulkProvisionAccounts("random4");
    renderAccountsTable();
    try {
      exportAccountsExcel(rows);
      deps.showToast("已批次產生 30 組隨機 4 位密碼並下載帳户密碼表！");
    } catch {
      deps.showToast("已批次產生 30 組隨機 4 位密碼！");
    }
  });

  document.getElementById("exportAccountsXlsxBtn")?.addEventListener("click", () => {
    try {
      exportAccountsExcel(getAllAccountsSummary());
      deps.showToast("已匯出 4A_學生帳户密碼表.xlsx");
    } catch (err) {
      deps.showToast(err.message);
    }
  });

  document.getElementById("importAccountsFile")?.addEventListener("change", async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const entries = parseAccountsExcel(buf);
      const res = await teacherImportAccountsList(entries);
      renderAccountsTable();
      if (res.errors.length) {
        deps.showToast(`成功匯入 ${res.updatedCount} 個帳户，略過 ${res.errors.length} 筆格式異常`);
      } else {
        deps.showToast(`成功匯入並更新 ${res.updatedCount} 個學生帳户密碼！`);
      }
    } catch (err) {
      deps.showToast(`匯入帳户失敗：${err.message}`);
    } finally {
      e.target.value = "";
    }
  });

  document.getElementById("saveTeacherPinBtn")?.addEventListener("click", () => {
    const inp = document.getElementById("newTeacherPinInput");
    if (setTeacherPin(inp.value)) {
      inp.value = "";
      deps.showToast("教師管理密碼已更新！");
    } else {
      deps.showToast("教師密碼須為 4 至 6 位純數字");
    }
  });

  // ==================== 分頁 2：Excel 題庫下載與一鍵匯入 ====================
  const excelDropZone = document.getElementById("excelDropZone");
  const excelInput = document.getElementById("excelImportInput");
  const excelReport = document.getElementById("excelValidationReport");
  const excelActionRow = document.getElementById("excelActionRow");
  const excelAutoFixBtn = document.getElementById("excelAutoFixBtn");
  const excelApplyBtn = document.getElementById("excelApplyBankBtn");
  const excelPreviewList = document.getElementById("excelPreviewList");

  document.getElementById("downloadExcelTemplateBtn")?.addEventListener("click", () => {
    try {
      downloadExcelTemplate();
      deps.showToast("已下載四分頁《4A_題庫範本.xlsx》！");
    } catch (err) {
      deps.showToast(err.message);
    }
  });

  function renderExcelValidationUI(res) {
    pendingExcelResult = res;
    excelReport.style.display = "block";
    excelActionRow.style.display = "flex";

    const summary = `解析結果：詞語 ${res.counts.vocab} 題｜語基 ${res.counts.grammar} 題｜標點 ${res.counts.punctuation} 題｜成語 ${res.counts.idiom} 題（共 ${res.counts.total} 題）`;

    if (res.ok) {
      excelReport.className = "report-box ok";
      excelReport.innerHTML = `<strong>✅ 驗證全數通過（0 處錯誤）！</strong><br />${summary}<br />已通過必填檢查、總結性選項鎖定 D 位檢查及香港五字形規範（裏、羣、峯、説、閲）。`;
      excelAutoFixBtn.style.display = "none";
      excelApplyBtn.disabled = false;
    } else {
      excelReport.className = "report-box error";
      const errItems = res.errors.slice(0, 15).map(e => `<li>${escapeHtml(e)}</li>`).join("");
      const moreNote = res.errors.length > 15 ? `<div>……另共 ${res.errors.length} 項錯誤</div>` : "";
      excelReport.innerHTML = `<strong>⚠️ 發現 ${res.errors.length} 項驗證問題，暫未套用：</strong><br />${summary}<ul style="margin:6px 0 0;padding-left:18px;">${errItems}</ul>${moreNote}`;
      const canAutoFix = (res.fixableDCount > 0 || res.fixableCharCount > 0) && res.counts.total > 0;
      excelAutoFixBtn.style.display = canAutoFix ? "inline-flex" : "none";
      excelApplyBtn.disabled = true;
    }

    // 預覽前 4 題樣本
    const previewSamples = [
      ...(res.bank.vocab || []).slice(0, 1).map(q => ({ tag: "詞語", text: q.prompt })),
      ...(res.bank.grammar || []).slice(0, 1).map(q => ({ tag: "語基", text: q.prompt })),
      ...(res.bank.punctuation || []).slice(0, 1).map(q => ({ tag: "標點", text: (q.segments || []).join(" □ ") })),
      ...(res.bank.idiom || []).slice(0, 1).map(q => ({ tag: "成語", text: q.prompt }))
    ];
    excelPreviewList.innerHTML = previewSamples.length
      ? `
        <div style="font-size:0.82rem;font-weight:800;margin-bottom:6px;color:#164e52;">📋 新題目預覽（每類抽樣 1 題）：</div>
        ${previewSamples.map(s => `<div style="padding:7px 10px;border-radius:10px;background:#fffbeb;border:1px solid #f3d9a4;margin-bottom:6px;font-size:0.82rem;"><strong>【${s.tag}】</strong>${escapeHtml(s.text)}</div>`).join("")}
      `
      : "";
  }

  async function handleExcelFile(file) {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const res = parseAndValidateExcelBank(buf);
      renderExcelValidationUI(res);
    } catch (err) {
      excelReport.style.display = "block";
      excelReport.className = "report-box error";
      excelReport.textContent = `Excel 讀取失敗：${err.message}`;
    }
  }

  excelDropZone?.addEventListener("click", () => excelInput?.click());
  excelDropZone?.addEventListener("dragover", e => {
    e.preventDefault();
    excelDropZone.classList.add("dragover");
  });
  excelDropZone?.addEventListener("dragleave", () => excelDropZone.classList.remove("dragover"));
  excelDropZone?.addEventListener("drop", e => {
    e.preventDefault();
    excelDropZone.classList.remove("dragover");
    handleExcelFile(e.dataTransfer?.files?.[0]);
  });
  excelInput?.addEventListener("change", e => {
    handleExcelFile(e.target.files?.[0]);
    e.target.value = "";
  });

  excelAutoFixBtn?.addEventListener("click", () => {
    if (!pendingExcelResult?.bank) return;
    const fixedBank = autoFixParsedBank(pendingExcelResult.bank);
    const fixedCounts = {
      vocab: fixedBank.vocab.length,
      grammar: fixedBank.grammar.length,
      punctuation: fixedBank.punctuation.length,
      idiom: fixedBank.idiom.length,
      total: fixedBank.vocab.length + fixedBank.grammar.length + fixedBank.punctuation.length + fixedBank.idiom.length
    };
    const stillHasStructural = pendingExcelResult.errors.some(
      err => !err.startsWith("【字形違規】") && !err.startsWith("【D 選項規則】")
    );
    if (stillHasStructural) {
      deps.showToast("已修正 D 選項與五字形，但仍有必填欄位遺漏，請於 Excel 補齊後重新上傳");
      return;
    }
    renderExcelValidationUI({
      ok: true,
      bank: fixedBank,
      counts: fixedCounts,
      errors: [],
      warnings: [],
      fixableDCount: 0,
      fixableCharCount: 0
    });
    deps.showToast("已自動對調總結選項至 D 位並轉為香港規範五字形！");
  });

  excelApplyBtn?.addEventListener("click", () => {
    if (!pendingExcelResult?.ok) return;
    const clean = stripInternalMeta(pendingExcelResult.bank);
    deps.setQuestionBank(clean);
    saveCustomQuestionBank(clean);
    jsonEditor.value = JSON.stringify(clean, null, 2);
    deps.onRenderAll();
    deps.showToast(`已成功套用 ${pendingExcelResult.counts.total} 道 Excel 新題目至遊戲！`);
  });

  document.getElementById("excelExportJsonBtn")?.addEventListener("click", () => {
    if (!pendingExcelResult?.bank) return;
    const clean = stripInternalMeta(pendingExcelResult.bank);
    triggerJsonDownload(clean, "questions.json");
    deps.showToast("已匯出 questions.json！");
  });

  document.getElementById("excelPushCloudBtn")?.addEventListener("click", async () => {
    if (!pendingExcelResult?.ok) {
      deps.showToast("請先確保 Excel 題庫驗證通過");
      return;
    }
    if (!isCloudSyncConfigured()) {
      deps.showToast("尚未設定 Google Apps Script 雲端網址，請先於「☁️ 雲端與 JSON」分頁填寫");
      return;
    }
    const clean = stripInternalMeta(pendingExcelResult.bank);
    const res = await cloudSaveQuestionBank(clean, getTeacherPin());
    deps.showToast(res.ok ? "☁️ 已將更新題庫寫入雲端 Google Sheets！" : `雲端寫入失敗：${res.error}`);
  });

  // ==================== 分頁 3：Notion CMS 雲端同步與公告 ====================
  const notionReport = document.getElementById("notionSyncReport");

  document.getElementById("saveNotionUrlBtn")?.addEventListener("click", () => {
    const val = notionUrlInput.value.trim();
    if (val && !/^https?:\/\/.+/.test(val)) {
      deps.showToast("請輸入有效的 Cloudflare Worker 代理網址");
      return;
    }
    setNotionProxyUrl(val);
    deps.showToast(val ? "已儲存 Notion CMS 代理網址" : "已清除 Notion CMS 代理網址");
  });

  notionAutoCheck?.addEventListener("change", () => {
    setNotionAutoSync(notionAutoCheck.checked);
    deps.showToast(notionAutoCheck.checked ? "已啟用啟動自動同步 Notion" : "已關閉自動同步");
  });

  document.getElementById("syncNotionNowBtn")?.addEventListener("click", async () => {
    const val = notionUrlInput.value.trim();
    if (val) setNotionProxyUrl(val);
    notionReport.style.display = "block";
    notionReport.className = "report-box";
    notionReport.textContent = "⏳ 正在透過 Cloudflare Worker 安全讀取 Notion 資料庫...";

    const res = await syncFromNotionProxy({ proxyUrl: val, forceRefresh: true });
    if (!res.ok) {
      notionReport.className = "report-box error";
      notionReport.textContent = `❌ 同步失敗：${res.error}`;
      return;
    }

    if (res.questionBank) {
      deps.setQuestionBank(res.questionBank);
      jsonEditor.value = JSON.stringify(res.questionBank, null, 2);
    }
    if (res.shopCatalog) {
      deps.setShopCatalog?.(res.shopCatalog);
    }
    if (res.announcements) {
      deps.onAnnouncementsUpdated?.(res.announcements);
    }
    deps.onRenderAll();

    const c = res.counts;
    const countText = c
      ? `詞語 ${c.vocab}｜語基 ${c.grammar}｜標點 ${c.punctuation}｜成語 ${c.idiom}`
      : "未覆蓋題庫";
    notionReport.className = "report-box ok";
    notionReport.innerHTML = `<strong>✅ Notion 同步完成！</strong><br />題庫更新：${countText}<br />公告筆數：${res.announcements?.length || 0}${res.warnings.length ? `<br />⚠️ ${escapeHtml(res.warnings.join("；"))}` : ""}`;
    deps.showToast("Notion 最新題庫與公告已套用！");
  });

  document.getElementById("saveManualAnnouncementBtn")?.addEventListener("click", () => {
    const raw = manualAnnInput.value.trim();
    if (!raw) {
      deps.showToast("請輸入公告內容");
      return;
    }
    const clean = normalizeHkText(raw);
    saveAnnouncements([clean]);
    deps.onAnnouncementsUpdated?.([clean]);
    deps.showToast("「靈山傳書」公告已即時更新！");
  });

  // ==================== 分頁 4：3D 模型即時預覽替換與主題 ====================
  const customModelStatus = document.getElementById("customModelStatus");

  document.getElementById("customModelFileInput")?.addEventListener("change", async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const gender = document.getElementById("previewModelGender").value;
    const stage = deps.getAvatarStage?.();
    if (!stage) return;

    customModelStatus.style.display = "block";
    customModelStatus.className = "report-box";
    customModelStatus.textContent = `⏳ 正在以 GLTFLoader / three-vrm 載入 ${file.name}...`;

    const res = await stage.loadCustomPreviewFile(gender, file);
    if (res.ok) {
      customModelStatus.className = "report-box ok";
      customModelStatus.textContent = `✅ 已即時載入「${res.fileName}」為${gender === "girl" ? "女同學" : "男同學"} 3D 模型！關閉後台即可於大廳 360° 檢視。`;
      deps.showToast(`已切換預覽 3D 模型：${res.fileName}`);
    } else {
      customModelStatus.className = "report-box error";
      customModelStatus.textContent = `❌ ${res.message}`;
    }
    e.target.value = "";
  });

  document.getElementById("resetCustomModelBtn")?.addEventListener("click", async () => {
    const gender = document.getElementById("previewModelGender").value;
    await deps.getAvatarStage?.()?.resetCustomModel(gender);
    customModelStatus.style.display = "block";
    customModelStatus.className = "report-box ok";
    customModelStatus.textContent = `已還原${gender === "girl" ? "女同學" : "男同學"}內建骨骼 .glb 模型。`;
    deps.showToast("已還原內建 3D 角色模型");
  });

  document.querySelectorAll("[data-theme-choice]").forEach(btn => {
    btn.addEventListener("click", () => {
      deps.applyTheme(btn.dataset.themeChoice);
    });
  });

  // ==================== 分頁 5：雲端同步網址與進階 JSON ====================
  document.getElementById("saveCloudUrlBtn")?.addEventListener("click", () => {
    const url = cloudUrlInput.value.trim();
    if (url && !/^https:\/\/.+/.test(url)) {
      deps.showToast("請輸入有效的 https:// Google Apps Script 網址，或留空以使用本機模式");
      return;
    }
    setCloudEndpoint(url);
    deps.onCloudUrlChanged(url);
    deps.showToast(url ? "已接駁 Google Sheets 跨 iPad 帳户與龍虎榜同步！" : "已切換回本機離線模式");
  });

  document.getElementById("importBankBtn")?.addEventListener("click", () => {
    const raw = jsonEditor.value;
    const badChars = findForbiddenChars(raw);
    if (badChars.length) {
      deps.showToast(`發現非香港規範字形：${badChars.join("、")}`);
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      const err = validateQuestionBankObject(parsed);
      if (err) {
        deps.showToast(err);
        return;
      }
      const nextBank = { typo: [], reading: [], ...parsed };
      deps.setQuestionBank(nextBank);
      saveCustomQuestionBank(nextBank);
      deps.closeOverlay("teacherModal");
      deps.onRenderAll();
      deps.showToast("JSON 題庫已更新並套用！");
    } catch {
      deps.showToast("JSON 格式有誤，請檢查括號與引號");
    }
  });

  document.getElementById("downloadBankBtn")?.addEventListener("click", () => {
    triggerJsonDownload(deps.getQuestionBank(), "questions.json");
  });

  document.getElementById("restoreDefaultBankBtn")?.addEventListener("click", async () => {
    clearCustomQuestionBank();
    await deps.reloadDefaultQuestionBank();
    jsonEditor.value = JSON.stringify(deps.getQuestionBank(), null, 2);
    deps.onRenderAll();
    deps.showToast("已還原為系統預設第二學期題庫");
  });

  document.getElementById("resetStudentBtn")?.addEventListener("click", () => {
    const p = deps.getProfile();
    if (!p) return;
    const fresh = defaultProfile(p.id);
    saveProfile(fresh);
    deps.setProfile(fresh);
    deps.closeOverlay("teacherModal");
    deps.onRenderAll();
    deps.onTriggerOnboardingIfNeeded?.();
    deps.showToast(`已重設 ${p.id} 的本機進度與角色性別`);
  });
}
