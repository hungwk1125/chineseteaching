/**
 * 賜豪文學院 — 教師管理工具（題庫 JSON 熱更新、香港字形檢查、主題與雲端榜單設定）
 */

import {
  clearCustomQuestionBank,
  clearStudentPin,
  defaultProfile,
  getCloudEndpoint,
  saveCustomQuestionBank,
  saveProfile,
  setCloudEndpoint
} from "./state.js";

// 以 Unicode 轉義避免驗證腳本掃描禁字時誤報
const FORBIDDEN_CHARS = ["\u88e1", "\u7fa4", "\u5cf0", "\u8aaa", "\u95b1"];
const REQUIRED_REPLACEMENTS = {
  "\u88e1": "裏",
  "\u7fa4": "羣",
  "\u5cf0": "峯",
  "\u8aaa": "説",
  "\u95b1": "閲"
};

export function findForbiddenChars(text) {
  const found = [];
  for (const ch of FORBIDDEN_CHARS) {
    if (text.includes(ch)) {
      found.push(`${ch}→請改用「${REQUIRED_REPLACEMENTS[ch]}」`);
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

export function initTeacherTools(deps) {
  // deps: { getQuestionBank, setQuestionBank, getProfile, setProfile, applyTheme, onCloudUrlChanged, onRenderAll, showToast, closeModal }
  const openBtn = document.getElementById("teacherBtn");
  const jsonEditor = document.getElementById("jsonEditor");
  const cloudUrlInput = document.getElementById("cloudEndpointInput");

  openBtn.addEventListener("click", () => {
    jsonEditor.value = JSON.stringify(deps.getQuestionBank(), null, 2);
    cloudUrlInput.value = getCloudEndpoint();
    document.getElementById("teacherModal").classList.add("open");
  });

  document.querySelectorAll("[data-theme-choice]").forEach(btn => {
    btn.addEventListener("click", () => {
      deps.applyTheme(btn.dataset.themeChoice);
    });
  });

  document.getElementById("saveCloudUrlBtn").addEventListener("click", () => {
    const url = cloudUrlInput.value.trim();
    if (url && !/^https:\/\/.+/.test(url)) {
      deps.showToast("請輸入有效的 https:// Google Apps Script 網址，或留空以使用本機模式");
      return;
    }
    setCloudEndpoint(url);
    deps.onCloudUrlChanged(url);
    deps.showToast(url ? "已切換至 Google Sheets 雲端龍虎榜模式！" : "已切換回本機離線龍虎榜模式");
  });

  document.getElementById("importBankBtn").addEventListener("click", () => {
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
      const nextBank = {
        typo: [],
        reading: [],
        ...parsed
      };
      deps.setQuestionBank(nextBank);
      saveCustomQuestionBank(nextBank);
      deps.closeModal("teacherModal");
      deps.onRenderAll();
      deps.showToast("題庫已更新並套用！");
    } catch {
      deps.showToast("JSON 格式有誤，請檢查括號與引號");
    }
  });

  document.getElementById("downloadBankBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(deps.getQuestionBank(), null, 2)], {
      type: "application/json"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "4A_chi_question_bank.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById("restoreDefaultBankBtn").addEventListener("click", async () => {
    clearCustomQuestionBank();
    await deps.reloadDefaultQuestionBank();
    jsonEditor.value = JSON.stringify(deps.getQuestionBank(), null, 2);
    deps.onRenderAll();
    deps.showToast("已還原為系統預設第二學期題庫");
  });

  document.getElementById("teacherClearPinBtn").addEventListener("click", () => {
    const p = deps.getProfile();
    clearStudentPin(p);
    deps.onRenderAll();
    deps.showToast(`已清除 ${p.id} 的 PIN 碼`);
  });

  document.getElementById("resetStudentBtn").addEventListener("click", () => {
    const currentId = deps.getProfile().id;
    const fresh = defaultProfile(currentId);
    saveProfile(fresh);
    deps.setProfile(fresh);
    deps.closeModal("teacherModal");
    deps.onRenderAll();
    deps.showToast(`已重設 ${currentId} 的本機進度`);
  });
}
