/**
 * 賜豪文學院 — 可插拔龍虎榜同步介面（LeaderboardAdapter）
 * 1. LocalLeaderboardAdapter：預設本機離線模式，結合本機多學號與示範同學
 * 2. GoogleSheetsLeaderboardAdapter：雲端同步模式，接駁教師 Google Apps Script (Code.gs)
 */

import { SAMPLE_CLASSMATES, STUDENT_ID_PATTERN } from "./config.js";
import { getAllLocalStudentSummaries } from "./state.js";

/**
 * 本機離線排行榜適配器（預設）
 */
export class LocalLeaderboardAdapter {
  constructor() {
    this.isCloud = false;
    this.badgeText = "本機模式：即時更新＋示範同學";
  }

  async fetchRankings(currentProfile) {
    const map = new Map();
    for (const demo of SAMPLE_CLASSMATES) {
      map.set(demo.id, { ...demo });
    }
    for (const local of getAllLocalStudentSummaries()) {
      const existing = map.get(local.id);
      if (!existing || local.xp >= existing.xp) {
        map.set(local.id, { ...local });
      }
    }
    if (currentProfile && STUDENT_ID_PATTERN.test(currentProfile.id)) {
      map.set(currentProfile.id, {
        id: currentProfile.id,
        xp: currentProfile.xp,
        bestCombo: currentProfile.bestCombo
      });
    }

    const rows = Array.from(map.values())
      .map(row => ({
        ...row,
        isMe: Boolean(currentProfile && row.id === currentProfile.id)
      }))
      .sort((a, b) => b.xp - a.xp || b.bestCombo - a.bestCombo || a.id.localeCompare(b.id));

    return {
      rows,
      source: "local",
      badgeText: this.badgeText
    };
  }

  async submitResult() {
    return { ok: true, source: "local" };
  }
}

/**
 * Google Sheets 雲端同步適配器（配合 backend/Code.gs）
 */
export class GoogleSheetsLeaderboardAdapter {
  constructor(endpointUrl) {
    this.endpointUrl = endpointUrl.trim();
    this.isCloud = true;
    this.badgeText = "雲端同步：4A 全班即時龍虎榜";
    this.fallback = new LocalLeaderboardAdapter();
  }

  async fetchRankings(currentProfile) {
    try {
      const sep = this.endpointUrl.includes("?") ? "&" : "?";
      const res = await fetch(`${this.endpointUrl}${sep}action=rankings`, {
        method: "GET",
        cache: "no-store"
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      const rawRows = Array.isArray(payload.rankings) ? payload.rankings : [];

      const safeRows = rawRows
        .filter(r => r && STUDENT_ID_PATTERN.test(r.studentId || r.id))
        .map(r => {
          const id = r.studentId || r.id;
          return {
            id,
            xp: Math.max(0, Number(r.xp) || 0),
            bestCombo: Math.max(0, Number(r.bestCombo) || 0),
            isMe: Boolean(currentProfile && id === currentProfile.id)
          };
        });

      // 確保當前學號出現在榜單中
      if (currentProfile && !safeRows.some(r => r.id === currentProfile.id)) {
        safeRows.push({
          id: currentProfile.id,
          xp: currentProfile.xp,
          bestCombo: currentProfile.bestCombo,
          isMe: true
        });
      }

      safeRows.sort((a, b) => b.xp - a.xp || b.bestCombo - a.bestCombo || a.id.localeCompare(b.id));
      return {
        rows: safeRows,
        source: "cloud",
        badgeText: this.badgeText
      };
    } catch {
      const localRes = await this.fallback.fetchRankings(currentProfile);
      return {
        ...localRes,
        source: "cloud-fallback",
        badgeText: "雲端暫無法連線・顯示本機榜單"
      };
    }
  }

  async submitResult({ studentId, xpDelta, bestCombo }) {
    if (!STUDENT_ID_PATTERN.test(studentId)) {
      return { ok: false, reason: "invalid_student_id" };
    }
    try {
      const res = await fetch(this.endpointUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          studentId,
          xpDelta: Math.max(0, Number(xpDelta) || 0),
          bestCombo: Math.max(0, Number(bestCombo) || 0)
        })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { ok: true, source: "cloud" };
    } catch {
      return { ok: false, source: "cloud-error" };
    }
  }
}

export function createLeaderboardAdapter(endpointUrl) {
  if (endpointUrl && /^https:\/\/.+/.test(endpointUrl.trim())) {
    return new GoogleSheetsLeaderboardAdapter(endpointUrl.trim());
  }
  return new LocalLeaderboardAdapter();
}
