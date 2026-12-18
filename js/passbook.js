/**
 * 賜豪文學院 — 賜豪存摺、寶物閣（含神獸進化展示）與 Base64 備份碼
 */

import { getLevelInfo, getPetEvolution, getHkTimeString, STUDENT_ID_PATTERN } from "./config.js";
import { hasStudentPin, normalizeProfile, saveProfile } from "./state.js";
import { cloudSaveStudentProfile, isCloudSyncConfigured } from "./cloud-sync.js";
import { playTone } from "./audio.js";
import { resolveAvatarUrls } from "./avatar3d.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function encodeBase64Utf8(jsonStr) {
  const bytes = new TextEncoder().encode(jsonStr);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function decodeBase64Utf8(code) {
  const binary = atob(code);
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // 兼容舊版雛形以 unescape(encodeURIComponent(...)) 匯出的備份碼
    return decodeURIComponent(escape(binary));
  }
}

export const DEFAULT_OUTFIT_ITEM = {
  id: "outfit_summer_uniform",
  name: "保良局夏季校服",
  price: 0,
  emoji: "👔",
  buffText: "4A 班經典短袖白恤衫校服（預設外觀，隨角色自動切換男女款）"
};

export const DEFAULT_WEAPON_ITEM = {
  id: "wp_basic",
  name: "木製練習筆",
  price: 0,
  emoji: "✏️",
  buffText: "學院新生基本文房練習筆（預設裝備）"
};

export function renderPassbookAndInventory(profile, shopCatalog) {
  const list = document.getElementById("ledgerList");
  const ledgerRows = (profile.ledger || []).slice().reverse();
  list.innerHTML = ledgerRows.map(item => `
    <div class="ledger-row">
      <div>
        <div style="font-weight:700;">${escapeHtml(item.desc)}</div>
        <div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(item.time)}</div>
      </div>
      <div class="${item.delta >= 0 ? "ledger-plus" : "ledger-minus"}">
        ${item.delta >= 0 ? "+" : ""}${item.delta} 💰
      </div>
    </div>
  `).join("");

  const sidEl = document.getElementById("profileStudentId");
  if (sidEl) sidEl.textContent = profile.id;
  const gEl = document.getElementById("profileGenderLabel");
  if (gEl) {
    gEl.textContent = profile.gender === "girl" ? "女同學・靈韻仙童" : profile.gender === "boy" ? "男同學・書院少俠" : "未選擇";
  }

  document.getElementById("ownedPetsCount").textContent = profile.ownedPets.length;
  const outfitsCountEl = document.getElementById("ownedOutfitsCount");
  if (outfitsCountEl) {
    outfitsCountEl.textContent = Math.max(0, (profile.ownedOutfits || []).length - 1);
  }
  document.getElementById("ownedWeaponsCount").textContent = Math.max(0, profile.ownedWeapons.length - 1);
  document.getElementById("ownedGiftsCount").textContent = profile.ownedGifts.length;

  const lv = getLevelInfo(profile.xp);
  const inv = document.getElementById("inventoryPreview");
  const chips = [];

  (profile.ownedOutfits || []).forEach(oid => {
    const o = (shopCatalog.outfits || []).find(x => x.id === oid) || (oid === "outfit_summer_uniform" ? DEFAULT_OUTFIT_ITEM : null);
    if (o) chips.push(`<span class="hud-pill">${o.emoji} ${escapeHtml(o.name)}</span>`);
  });
  profile.ownedPets.forEach(pid => {
    const p = shopCatalog.pets.find(x => x.id === pid);
    if (p) {
      const evo = getPetEvolution(p, lv.level);
      chips.push(`<span class="hud-pill">🐾 ${escapeHtml(evo.title)}（${escapeHtml(evo.badge)}）</span>`);
    }
  });
  profile.ownedWeapons.forEach(wid => {
    const w = shopCatalog.weapons.find(x => x.id === wid);
    if (w) chips.push(`<span class="hud-pill">${w.emoji} ${escapeHtml(w.name)}</span>`);
  });
  profile.ownedGifts.forEach(gid => {
    const g = shopCatalog.gifts.find(x => x.id === gid);
    if (g) chips.push(`<span class="hud-pill">${g.emoji} ${escapeHtml(g.name)}</span>`);
  });

  inv.innerHTML = chips.length
    ? chips.join("")
    : `<span style="color:var(--text-muted);font-size:0.86rem;">尚未兌換寶物，快去挑戰賺取賜豪幣吧！</span>`;

  // 更新 PIN 碼狀態與按鈕文字
  const pinStatusEl = document.getElementById("pinStatusText");
  const pinActionBtn = document.getElementById("pinManageBtn");
  const pinRemoveBtn = document.getElementById("pinRemoveBtn");
  const hasPin = hasStudentPin(profile);
  if (pinStatusEl) {
    pinStatusEl.textContent = hasPin
      ? `🔒 ${profile.id} 已啟用 4 位數字 PIN 碼保護，切換學號時須驗證。`
      : `🔓 ${profile.id} 尚未設定 PIN 碼（選設，共用 iPad 建議啟用防誤選）。`;
  }
  if (pinActionBtn) {
    pinActionBtn.textContent = hasPin ? "更改 4 位數字 PIN 碼" : "設定 4 位數字 PIN 碼";
  }
  if (pinRemoveBtn) {
    pinRemoveBtn.style.display = hasPin ? "inline-flex" : "none";
  }
}

export function renderShopView({ profile, shopCatalog, activeShopTab, onBuy, onEquip }) {
  const grid = document.getElementById("shopGrid");
  let items = (shopCatalog[activeShopTab] || []).slice();
  if (activeShopTab === "outfits" && !items.some(x => x.id === "outfit_summer_uniform")) {
    items = [DEFAULT_OUTFIT_ITEM, ...items];
  } else if (activeShopTab === "weapons") {
    items = [DEFAULT_WEAPON_ITEM, ...items];
  }
  const lv = getLevelInfo(profile.xp);

  grid.innerHTML = items.map(item => {
    const owned = activeShopTab === "pets"
      ? profile.ownedPets.includes(item.id)
      : activeShopTab === "outfits"
      ? (profile.ownedOutfits || ["outfit_summer_uniform"]).includes(item.id) || item.price === 0
      : activeShopTab === "weapons"
      ? profile.ownedWeapons.includes(item.id)
      : profile.ownedGifts.includes(item.id);
    const equipped =
      (activeShopTab === "pets" && profile.equippedPet === item.id) ||
      (activeShopTab === "outfits" && profile.equippedOutfit === item.id) ||
      (activeShopTab === "weapons" && profile.equippedWeapon === item.id);

    const evo = activeShopTab === "pets" ? getPetEvolution(item, lv.level) : null;
    const displayName = evo && owned ? evo.title : item.name;
    const displayBuff = evo && owned ? evo.buffText : item.buffText;
    const glowCls = evo && owned && evo.stage >= 2 ? `evo-glow-${evo.stage}` : "";

    let actionBtn = "";
    if (!owned) {
      actionBtn = `<button class="btn-primary" style="width:100%;" data-action="buy" data-cat="${activeShopTab}" data-id="${item.id}">💰 ${item.price} 兌換</button>`;
    } else if (activeShopTab === "gifts") {
      actionBtn = `<button class="btn-secondary" style="width:100%;" disabled>✅ 已擁有</button>`;
    } else if (equipped) {
      actionBtn = `<button class="btn-secondary" style="width:100%;border-color:var(--accent-emerald);color:var(--accent-emerald);" disabled>✨ 裝備中</button>`;
    } else {
      actionBtn = `<button class="btn-secondary" style="width:100%;" data-action="equip" data-cat="${activeShopTab}" data-id="${item.id}">設為裝備</button>`;
    }

    const outfitImgUrl = activeShopTab === "outfits" ? resolveAvatarUrls(profile.gender, item.id).front : null;
    const visual = outfitImgUrl
      ? `<img class="shop-outfit-img" src="${outfitImgUrl}" alt="${escapeHtml(displayName)}">`
      : item.img
      ? `<img src="${item.img}" alt="${escapeHtml(displayName)}">`
      : `<div class="shop-emoji">${item.emoji}</div>`;

    const evoListHtml = activeShopTab === "pets" && Array.isArray(item.evolutions)
      ? `
        <div class="evo-preview-list">
          ${item.evolutions.map(st => {
            const isCurrent = owned && evo && evo.stage === st.stage;
            return `
              <div class="evo-preview-row ${isCurrent ? "active-stage" : ""}">
                <span>${st.badge}：${escapeHtml(st.title)}</span>
                <span>${lv.level >= st.minLevel ? "✓" : `Lv.${st.minLevel}`}</span>
              </div>
            `;
          }).join("")}
        </div>
      `
      : "";

    const stageBadgeHtml = evo && owned
      ? `<span class="pet-evo-badge evo-${evo.stage}">${escapeHtml(evo.badge)}</span>`
      : "";

    return `
      <div class="shop-item ${glowCls}">
        ${visual}
        <div style="font-weight:800;font-size:1rem;">${escapeHtml(displayName)}${stageBadgeHtml}</div>
        <div style="font-size:0.8rem;color:var(--text-muted);min-height:36px;">${escapeHtml(displayBuff)}</div>
        ${evoListHtml}
        ${actionBtn}
      </div>
    `;
  }).join("");

  grid.querySelectorAll("button[data-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const { action, cat, id } = btn.dataset;
      if (action === "buy") onBuy(cat, id);
      if (action === "equip") onEquip(cat, id);
    });
  });
}

export function buyShopItem({ profile, shopCatalog, cat, id, showToast, onUpdated, onCelebrate }) {
  const item = (shopCatalog[cat] || []).find(x => x.id === id);
  if (!item) return false;
  if (profile.coins < item.price) {
    playTone("bad");
    showToast("賜豪幣不足，先去挑戰題目賺取吧！");
    return false;
  }

  profile.coins -= item.price;
  if (cat === "pets") {
    if (!profile.ownedPets.includes(id)) profile.ownedPets.push(id);
    profile.equippedPet = id;
  } else if (cat === "outfits") {
    if (!Array.isArray(profile.ownedOutfits)) profile.ownedOutfits = ["outfit_summer_uniform"];
    if (!profile.ownedOutfits.includes(id)) profile.ownedOutfits.push(id);
    profile.equippedOutfit = id;
  } else if (cat === "weapons") {
    if (!profile.ownedWeapons.includes(id)) profile.ownedWeapons.push(id);
    profile.equippedWeapon = id;
  } else {
    if (!profile.ownedGifts.includes(id)) profile.ownedGifts.push(id);
  }

  profile.ledger.push({
    desc: `寶物閣兌換「${item.name}」`,
    delta: -item.price,
    time: getHkTimeString()
  });

  saveProfile(profile);
  if (isCloudSyncConfigured()) {
    cloudSaveStudentProfile(profile).catch(() => {});
  }
  playTone("buy");
  showToast(`成功兌換並裝備「${item.name}」！`);
  onUpdated();
  if (typeof onCelebrate === "function") onCelebrate("equip");
  return true;
}

export function equipShopItem({ profile, cat, id, onUpdated, onCelebrate }) {
  if (cat === "pets") profile.equippedPet = id;
  if (cat === "outfits") profile.equippedOutfit = id;
  if (cat === "weapons") profile.equippedWeapon = id;
  saveProfile(profile);
  if (isCloudSyncConfigured()) {
    cloudSaveStudentProfile(profile).catch(() => {});
  }
  playTone("good");
  onUpdated();
  if (typeof onCelebrate === "function") onCelebrate("equip");
}

export function exportProfileBackup(profile, showToast) {
  const code = encodeBase64Utf8(JSON.stringify(profile));
  const input = document.getElementById("backupInput");
  input.value = code;
  document.getElementById("backupModal").classList.add("open");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code)
      .then(() => showToast("備份碼已複製！"))
      .catch(() => {});
  }
}

export function importProfileBackup({ rawCode, showToast, onRestored }) {
  try {
    const trimmed = (rawCode || "").trim();
    const parsed = JSON.parse(decodeBase64Utf8(trimmed));
    if (!parsed || !STUDENT_ID_PATTERN.test(parsed.id)) {
      throw new Error("invalid_id");
    }
    const clean = normalizeProfile(parsed, parsed.id);
    saveProfile(clean);
    onRestored(clean);
    showToast(`已還原 ${clean.id} 的存摺紀錄！`);
    return true;
  } catch {
    showToast("備份碼無效，請重新貼上");
    return false;
  }
}
