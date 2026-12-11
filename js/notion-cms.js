/**
 * 賜豪「閲」遊記 — Notion CMS 前端同步模組
 * 透過教師部署的 Cloudflare Worker 安全代理讀取 Notion 題庫、天宮寶庫道具與「靈山傳書」公告
 */

import {
  getNotionProxyUrl,
  saveAnnouncements,
  saveCustomQuestionBank,
  saveCustomShopData
} from "./state.js";
import { scanForbiddenCharsInText, normalizeHkText } from "./excel-bank.js";

/**
 * 從 Cloudflare Worker 代理拉取 Notion 最新聚合內容（題庫＋商店＋公告）
 */
export async function syncFromNotionProxy(options = {}) {
  const baseUrl = (options.proxyUrl || getNotionProxyUrl()).replace(/\/+$/, "");
  if (!baseUrl) {
    return { ok: false, error: "尚未設定 Notion Cloudflare Worker 代理網址。" };
  }

  const refreshQuery = options.forceRefresh ? "?refresh=1" : "";
  const url = `${baseUrl}/api/bundle${refreshQuery}`;

  try {
    const res = await fetch(url, { method: "GET", cache: "no-store" });
    if (!res.ok) {
      return { ok: false, error: `代理伺服器回應錯誤（HTTP ${res.status}）` };
    }
    const payload = await res.json();
    if (!payload || !payload.ok) {
      return { ok: false, error: payload?.error || "Notion 同步回傳格式不正確" };
    }

    const warnings = [];
    let updatedBank = null;
    let updatedShop = null;
    let updatedAnnouncements = null;

    if (payload.questions && typeof payload.questions === "object") {
      const serialized = JSON.stringify(payload.questions);
      const hits = scanForbiddenCharsInText(serialized);
      if (hits.length) {
        warnings.push("偵測到部分 Notion 題目含非香港規範字形，已自動轉為香港五字形（裏、羣、峯、説、閲）。");
        updatedBank = JSON.parse(normalizeHkText(serialized));
      } else {
        updatedBank = payload.questions;
      }
      saveCustomQuestionBank(updatedBank);
    }

    if (payload.shop && typeof payload.shop === "object") {
      updatedShop = JSON.parse(normalizeHkText(JSON.stringify(payload.shop)));
      saveCustomShopData(updatedShop);
    }

    if (Array.isArray(payload.announcements) && payload.announcements.length) {
      updatedAnnouncements = payload.announcements.map(txt => normalizeHkText(txt));
      saveAnnouncements(updatedAnnouncements);
    }

    const qCounts = updatedBank
      ? {
          vocab: updatedBank.vocab?.length || 0,
          grammar: updatedBank.grammar?.length || 0,
          punctuation: updatedBank.punctuation?.length || 0,
          idiom: updatedBank.idiom?.length || 0
        }
      : null;

    return {
      ok: true,
      syncedAt: payload.syncedAt || new Date().toISOString(),
      questionBank: updatedBank,
      shopCatalog: updatedShop,
      announcements: updatedAnnouncements,
      counts: qCounts,
      warnings
    };
  } catch (err) {
    return {
      ok: false,
      error: `無法連線至 Notion 代理（${err?.message || err}），將繼續使用本機題庫。`
    };
  }
}
