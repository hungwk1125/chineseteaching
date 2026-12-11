/**
 * 賜豪文學院 — 主應用程式控制器
 * 負責資料載入、UI 協作、每日／每週任務領獎、學號防誤選確認與 4 位數字 PIN 盤
 */

import {
  DEFAULT_PET_IMAGE,
  STUDENT_IDS,
  THEME_LIST,
  THEME_NAMES,
  getHkTimeString,
  getLevelInfo,
  getPetEvolution
} from "./config.js";
import { initAudioUnlock, playTone, toggleSound } from "./audio.js";
import {
  clearStudentPin,
  ensureQuestPeriods,
  evaluateQuest,
  getCloudEndpoint,
  getLastStudentId,
  hasStudentPin,
  loadCustomQuestionBank,
  loadProfile,
  loadSavedTheme,
  saveProfile,
  saveTheme,
  setLastStudentId,
  setStudentPin,
  verifyStudentPin
} from "./state.js";
import { createLeaderboardAdapter } from "./leaderboard.js";
import {
  buyShopItem,
  equipShopItem,
  exportProfileBackup,
  importProfileBackup,
  renderPassbookAndInventory,
  renderShopView
} from "./passbook.js";
import { GameEngine } from "./game-engine.js";
import { initTeacherTools } from "./teacher-tools.js";
import { Avatar3DStage } from "./avatar3d.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

let modesConfig = [];
let shopCatalog = { outfits: [], pets: [], weapons: [], gifts: [] };
let questsConfig = [];
let questionBank = {
  vocab: [],
  grammar: [],
  punctuation: [],
  idiom: [],
  typo: [],
  reading: []
};

let currentStudentId = getLastStudentId();
let profile = loadProfile(currentStudentId);
let activeShopTab = "outfits";
let themeIdx = 0;
let leaderboardAdapter = createLeaderboardAdapter(getCloudEndpoint());
let gameEngine = null;
let avatar3d = null;

// 防誤選與 PIN 盤狀態（零自由文字輸入）
let pinFlow = null; // { kind: 'verify-switch' | 'set-pin', targetId, buffer: '' }

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => t.classList.remove("show"), 2500);
}

function closeModal(id) {
  document.getElementById(id).classList.remove("open");
}

function applyTheme(name, silent = false) {
  const safeName = THEME_LIST.includes(name) ? name : "sakura";
  if (safeName === "sakura") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.setAttribute("data-theme", safeName);
  }
  themeIdx = Math.max(0, THEME_LIST.indexOf(safeName));
  saveTheme(safeName);
  if (avatar3d) {
    avatar3d.setTheme(safeName);
  }
  if (!silent) {
    showToast(`已切換至「${THEME_NAMES[safeName]}」`);
  }
}

async function fetchJson(path) {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) throw new Error(`無法載入 ${path} (${res.status})`);
  return res.json();
}

async function loadDefaultQuestionBank() {
  const loaded = {};
  await Promise.all(
    modesConfig.map(async mode => {
      try {
        loaded[mode.id] = await fetchJson(mode.dataFile);
      } catch {
        loaded[mode.id] = [];
      }
    })
  );
  questionBank = {
    vocab: [],
    grammar: [],
    punctuation: [],
    idiom: [],
    typo: [],
    reading: [],
    ...loaded
  };
}

/* ==========================================================================
   UI 渲染：主角欄（含神獸進化）、每日／每週任務、模式卡片、龍虎榜
   ========================================================================== */
function renderHero() {
  const lv = getLevelInfo(profile.xp);
  document.getElementById("headerCoins").textContent = profile.coins;
  document.getElementById("shopCoins").textContent = profile.coins;
  document.getElementById("heroStudentId").textContent = profile.id;
  document.getElementById("heroLevelBadge").textContent = `Lv.${lv.level}`;
  document.getElementById("heroTitleTag").textContent = lv.title;
  document.getElementById("heroXpText").textContent = `${lv.intoLevel} / ${lv.nextReq}`;
  document.getElementById("heroXpFill").style.width = `${lv.intoLevel}%`;
  document.getElementById("heroBestCombo").textContent = profile.bestCombo;

  const pinIndicator = document.getElementById("headerPinIndicator");
  if (pinIndicator) {
    pinIndicator.textContent = hasStudentPin(profile) ? "🔒" : "";
    pinIndicator.title = hasStudentPin(profile) ? "已啟用 4 位數字 PIN 碼保護" : "";
  }

  const wp = shopCatalog.weapons.find(w => w.id === profile.equippedWeapon);
  const wpName = wp ? wp.name : "木製練習筆";
  document.getElementById("heroWeaponName").textContent = wpName;

  const outfit = (shopCatalog.outfits || []).find(o => o.id === profile.equippedOutfit);
  const outfitName = outfit ? outfit.name : "賜豪學院制服";
  const heroOutfitEl = document.getElementById("heroOutfitName");
  if (heroOutfitEl) heroOutfitEl.textContent = outfitName;

  const petBox = document.getElementById("heroPetBox");
  const petImg = document.getElementById("heroPetImg");
  const petNameEl = document.getElementById("heroPetName");
  const petBuffEl = document.getElementById("heroPetBuff");

  petBox.classList.remove("pet-evo-2", "pet-evo-3");
  const pet = shopCatalog.pets.find(p => p.id === profile.equippedPet);
  let petStage = 1;
  let petDisplayName = "尚未領養";
  if (pet) {
    const evo = getPetEvolution(pet, lv.level);
    petStage = evo.stage;
    petDisplayName = `${evo.title}（${evo.badge}）`;
    petImg.src = pet.img;
    petNameEl.innerHTML = `${escapeHtml(evo.title)}<span class="pet-evo-badge evo-${evo.stage}">${escapeHtml(evo.badge)}</span>`;
    petBuffEl.textContent = evo.buffText;
    if (evo.stage >= 2) {
      petBox.classList.add(`pet-evo-${evo.stage}`);
    }
  } else {
    petImg.src = DEFAULT_PET_IMAGE;
    petNameEl.textContent = "尚未領養";
    petBuffEl.textContent = "前往寶物閣領養神獸！";
  }

  // 同步更新 3D 全身形象（服飾、右手武器、腳邊神獸與進化光效）
  if (avatar3d) {
    avatar3d.updateAppearance({
      outfitId: profile.equippedOutfit || "outfit_uniform",
      weaponId: profile.equippedWeapon || "wp_basic",
      petId: profile.equippedPet || null,
      petStage,
      theme: THEME_LIST[themeIdx] || "sakura"
    });
  }

  const shopSummary = document.getElementById("shopEquippedSummary");
  if (shopSummary) {
    shopSummary.innerHTML = `👘 <strong>${escapeHtml(outfitName)}</strong>｜🖌️ <strong>${escapeHtml(wpName)}</strong><br/>🐉 神獸：<strong>${escapeHtml(petDisplayName)}</strong>`;
  }
}

function renderQuests() {
  const grid = document.getElementById("questGrid");
  if (!grid) return;

  ensureQuestPeriods(profile);
  grid.innerHTML = questsConfig.map(quest => {
    const status = evaluateQuest(profile, quest);
    const periodLabel = quest.period === "weekly" ? "每週挑戰" : "每日任務";
    const itemCls = status.claimed
      ? "quest-claimed"
      : status.claimable
      ? "quest-ready"
      : "";

    let btnHtml = "";
    if (status.claimed) {
      btnHtml = `<button type="button" class="quest-claim-btn pending" disabled>✅ 已領獎</button>`;
    } else if (status.claimable) {
      btnHtml = `<button type="button" class="quest-claim-btn ready" data-claim-quest="${quest.id}">領取 +${quest.rewardCoins}💰</button>`;
    } else {
      btnHtml = `<button type="button" class="quest-claim-btn pending" disabled>${status.current} / ${status.target}</button>`;
    }

    return `
      <div class="quest-item ${itemCls}">
        <div class="quest-info">
          <div class="quest-title-row">
            <span>${quest.icon} ${escapeHtml(quest.title)}</span>
            <span class="quest-period-tag ${quest.period}">${periodLabel}</span>
          </div>
          <div class="quest-desc">${escapeHtml(quest.description)}</div>
          <div class="quest-progress-text">獎勵：+${quest.rewardCoins} 賜豪幣、+${quest.rewardXp} XP</div>
        </div>
        ${btnHtml}
      </div>
    `;
  }).join("");

  grid.querySelectorAll("button[data-claim-quest]").forEach(btn => {
    btn.addEventListener("click", () => claimQuestReward(btn.dataset.claimQuest));
  });
}

function claimQuestReward(questId) {
  const quest = questsConfig.find(q => q.id === questId);
  if (!quest) return;
  const status = evaluateQuest(profile, quest);
  if (!status.claimable) return;

  const claimedList = quest.period === "weekly"
    ? profile.questState.weeklyClaimed
    : profile.questState.dailyClaimed;
  claimedList.push(quest.id);

  profile.coins += quest.rewardCoins;
  profile.xp += quest.rewardXp;
  profile.ledger.push({
    desc: `${quest.period === "weekly" ? "每週挑戰" : "每日任務"}「${quest.title}」獎勵`,
    delta: quest.rewardCoins,
    time: getHkTimeString()
  });

  saveProfile(profile);
  playTone("quest");
  if (avatar3d) avatar3d.celebrate("levelup");
  showToast(`🎉 已領取「${quest.title}」獎勵：+${quest.rewardCoins} 賜豪幣、+${quest.rewardXp} XP！`);
  renderAll();
}

function renderModeCards() {
  const container = document.getElementById("modeSelector");
  if (!container) return;

  container.innerHTML = modesConfig.map(mode => {
    const count = (questionBank[mode.id] || []).length;
    const available = count > 0;
    const isReserved = !available;
    const btnText = available
      ? `${mode.buttonLabel.replace(/（\d+題）/, "")}（${Math.min(mode.questionCount, count)}題）`
      : "待教師匯入題庫 JSON 啟用";

    return `
      <div class="mode-card ${isReserved ? "mode-reserved" : ""}" data-mode-card="${mode.id}">
        <div>
          <div class="mode-top">
            <div class="mode-icon">${mode.icon}</div>
            <span class="mode-badge">${escapeHtml(mode.badge)}${available ? `・共 ${count} 題` : ""}</span>
          </div>
          <h3>${escapeHtml(mode.title)}</h3>
          <p>${escapeHtml(mode.description)}</p>
        </div>
        <button
          type="button"
          class="${available ? "btn-primary" : "btn-secondary"}"
          data-start-mode="${mode.id}"
          ${available ? "" : "disabled"}
        >${escapeHtml(btnText)}</button>
      </div>
    `;
  }).join("");

  container.querySelectorAll("button[data-start-mode]").forEach(btn => {
    btn.addEventListener("click", () => {
      gameEngine.startGame(btn.dataset.startMode);
    });
  });
}

async function renderLeaderboard() {
  const badge = document.getElementById("leaderboardBadge");
  const tbody = document.getElementById("leaderboardBody");
  const result = await leaderboardAdapter.fetchRankings(profile);

  if (badge) badge.textContent = result.badgeText;
  tbody.innerHTML = result.rows.map((r, idx) => {
    const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`;
    const title = getLevelInfo(r.xp).title;
    return `
      <tr class="${r.isMe ? "me-row" : ""}">
        <td>${medal}</td>
        <td>${escapeHtml(r.id)}${r.isMe ? "（你）" : ""}</td>
        <td>${escapeHtml(title)}</td>
        <td>${r.xp} XP</td>
        <td>🔥 ${r.bestCombo}</td>
      </tr>
    `;
  }).join("");
}

function renderAll() {
  renderHero();
  renderQuests();
  renderModeCards();
  renderPassbookAndInventory(profile, shopCatalog);
  renderShopView({
    profile,
    shopCatalog,
    activeShopTab,
    onBuy: (cat, id) => buyShopItem({
      profile,
      shopCatalog,
      cat,
      id,
      showToast,
      onUpdated: renderAll,
      onCelebrate: kind => avatar3d && avatar3d.celebrate(kind)
    }),
    onEquip: (cat, id) => equipShopItem({
      profile,
      cat,
      id,
      onUpdated: renderAll,
      onCelebrate: kind => avatar3d && avatar3d.celebrate(kind)
    })
  });
  renderLeaderboard();
}

/* ==========================================================================
   防誤選切換確認與 4 位數字 PIN 鍵盤
   ========================================================================== */
function completeStudentSwitch(targetId) {
  currentStudentId = targetId;
  setLastStudentId(currentStudentId);
  profile = loadProfile(currentStudentId);
  document.getElementById("studentSelect").value = currentStudentId;
  if (gameEngine && gameEngine.isActive()) gameEngine.exitGame();
  closeModal("studentSwitchModal");
  closeModal("pinModal");
  renderAll();
  showToast(`已切換至 ${currentStudentId}`);
}

function requestStudentSwitch(targetId) {
  if (targetId === currentStudentId) return;
  const targetProfile = loadProfile(targetId);

  if (hasStudentPin(targetProfile)) {
    openPinModal({
      kind: "verify-switch",
      targetId,
      title: `🔒 請輸入 ${targetId} 的 4 位數字 PIN 碼`,
      subtitle: "為防止同學在共用 iPad 誤選他人學號，請點按數字鍵盤解鎖。"
    });
  } else {
    document.getElementById("switchTargetLabel").textContent = targetId;
    document.getElementById("switchConfirmBtn").dataset.targetId = targetId;
    document.getElementById("studentSwitchModal").classList.add("open");
  }
}

function openPinModal({ kind, targetId, title, subtitle }) {
  pinFlow = { kind, targetId, buffer: "" };
  document.getElementById("pinModalTitle").textContent = title;
  document.getElementById("pinModalSubtitle").textContent = subtitle;
  document.getElementById("pinErrorMsg").textContent = "";
  updatePinDots();
  document.getElementById("pinModal").classList.add("open");
}

function updatePinDots() {
  const dots = document.querySelectorAll("#pinDots .pin-dot");
  const len = pinFlow ? pinFlow.buffer.length : 0;
  dots.forEach((dot, i) => {
    const filled = i < len;
    dot.classList.toggle("filled", filled);
    dot.textContent = filled ? "●" : "";
  });
}

function handlePinDigit(digit) {
  if (!pinFlow || pinFlow.buffer.length >= 4) return;
  pinFlow.buffer += digit;
  document.getElementById("pinErrorMsg").textContent = "";
  updatePinDots();

  if (pinFlow.buffer.length === 4) {
    if (pinFlow.kind === "verify-switch") {
      const targetProfile = loadProfile(pinFlow.targetId);
      if (verifyStudentPin(targetProfile, pinFlow.buffer)) {
        playTone("good");
        completeStudentSwitch(pinFlow.targetId);
      } else {
        playTone("bad");
        pinFlow.buffer = "";
        updatePinDots();
        document.getElementById("pinErrorMsg").textContent = "PIN 碼不正確，請重新輸入（如忘記可請老師於 ⚙️ 清除）。";
      }
    } else if (pinFlow.kind === "set-pin") {
      setStudentPin(profile, pinFlow.buffer);
      playTone("buy");
      closeModal("pinModal");
      renderAll();
      showToast(`🔒 已為 ${profile.id} 啟用 4 位數字 PIN 碼保護！`);
    }
  }
}

function cancelPinOrSwitch() {
  document.getElementById("studentSelect").value = currentStudentId;
  pinFlow = null;
  closeModal("studentSwitchModal");
  closeModal("pinModal");
}

/* ==========================================================================
   啟動與事件綁定
   ========================================================================== */
async function bootstrap() {
  initAudioUnlock();

  try {
    const [modes, shop, quests] = await Promise.all([
      fetchJson("data/modes.json"),
      fetchJson("data/shop.json"),
      fetchJson("data/quests.json")
    ]);
    modesConfig = modes;
    shopCatalog = shop;
    questsConfig = quests;

    const customBank = loadCustomQuestionBank();
    if (customBank) {
      questionBank = {
        vocab: [],
        grammar: [],
        punctuation: [],
        idiom: [],
        typo: [],
        reading: [],
        ...customBank
      };
    } else {
      await loadDefaultQuestionBank();
    }
  } catch (err) {
    console.error(err);
    showToast("載入題庫檔案時發生錯誤，請以靜態網頁伺服器開啟本站。");
  }

  // 建立 4A01–4A30 學號下拉選單（嚴禁任何自由文字輸入）
  const sel = document.getElementById("studentSelect");
  sel.innerHTML = "";
  for (const code of STUDENT_IDS) {
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = code;
    sel.appendChild(opt);
  }
  sel.value = currentStudentId;
  sel.addEventListener("change", () => {
    requestStudentSwitch(sel.value);
  });

  // 初始化 Three.js Q 版 3D 全身角色舞台（單一 WebGL Context，於大廳與寶物閣之間平滑停駐）
  avatar3d = new Avatar3DStage({
    mountEl: document.getElementById("avatar3dMount"),
    fallbackEl: document.getElementById("avatar2dFallback")
  });
  window.__chihaoAvatar3D = avatar3d;

  document.getElementById("avatarResetBtn").addEventListener("click", () => {
    if (avatar3d) avatar3d.resetView();
  });
  document.getElementById("avatarJumpBtn").addEventListener("click", () => {
    playTone("good");
    if (avatar3d) avatar3d.celebrate("correct");
  });

  function dockAvatarStage(tabName) {
    const stageBox = document.getElementById("avatar3dStageBox");
    const targetHost = tabName === "shop"
      ? document.getElementById("shopAvatarHost")
      : document.getElementById("arenaAvatarHost");
    if (stageBox && targetHost && stageBox.parentElement !== targetHost) {
      targetHost.appendChild(stageBox);
    }
  }

  // 主分頁導覽
  document.querySelectorAll(".nav-tab").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-tab").forEach(b => b.classList.remove("active"));
      document.querySelectorAll(".view-section").forEach(v => v.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.dataset.tab;
      document.getElementById("view-" + tab).classList.add("active");
      if (tab === "arena" || tab === "shop") {
        dockAvatarStage(tab);
      }
      if (tab === "leaderboard") {
        renderLeaderboard();
      }
    });
  });

  // 寶物閣分頁
  document.querySelectorAll(".shop-tab").forEach(btn => {
    btn.addEventListener("click", () => {
      activeShopTab = btn.dataset.shop;
      document.querySelectorAll(".shop-tab").forEach(b => b.classList.toggle("active", b === btn));
      renderAll();
    });
  });

  // 音效與主題快捷鍵
  document.getElementById("soundToggleBtn").addEventListener("click", () => {
    const on = toggleSound();
    document.getElementById("soundToggleBtn").textContent = on ? "🔊" : "🔇";
  });

  document.getElementById("themeCycleBtn").addEventListener("click", () => {
    themeIdx = (themeIdx + 1) % THEME_LIST.length;
    applyTheme(THEME_LIST[themeIdx]);
  });

  // 遊戲引擎初始化
  gameEngine = new GameEngine({
    getProfile: () => profile,
    getShopCatalog: () => shopCatalog,
    getModes: () => modesConfig,
    getQuestionBank: () => questionBank,
    getLeaderboardAdapter: () => leaderboardAdapter,
    showToast,
    onRenderAll: renderAll,
    onCelebrate: kind => avatar3d && avatar3d.celebrate(kind)
  });

  document.getElementById("exitGameBtn").addEventListener("click", () => gameEngine.exitGame());
  document.getElementById("nextQuestionBtn").addEventListener("click", () => gameEngine.nextQuestion());

  // 備份碼按鈕
  document.getElementById("exportBackupBtn").addEventListener("click", () => exportProfileBackup(profile, showToast));
  document.getElementById("openBackupBtn").addEventListener("click", () => {
    document.getElementById("backupInput").value = "";
    document.getElementById("backupModal").classList.add("open");
  });
  document.getElementById("importBackupBtn").addEventListener("click", () => {
    importProfileBackup({
      rawCode: document.getElementById("backupInput").value,
      showToast,
      onRestored: restored => {
        currentStudentId = restored.id;
        setLastStudentId(currentStudentId);
        profile = restored;
        document.getElementById("studentSelect").value = currentStudentId;
        closeModal("backupModal");
        renderAll();
      }
    });
  });

  // 學號防誤選確認彈窗
  document.getElementById("switchConfirmBtn").addEventListener("click", e => {
    const targetId = e.currentTarget.dataset.targetId;
    if (targetId) completeStudentSwitch(targetId);
  });
  document.getElementById("switchCancelBtn").addEventListener("click", cancelPinOrSwitch);
  document.getElementById("switchCloseBtn").addEventListener("click", cancelPinOrSwitch);

  // PIN 碼管理與純按鈕數字鍵盤
  document.getElementById("pinManageBtn").addEventListener("click", () => {
    openPinModal({
      kind: "set-pin",
      targetId: profile.id,
      title: `🔐 為 ${profile.id} 設定 4 位數字 PIN 碼`,
      subtitle: "請點按 4 個數字；之後切換至你的學號時便須輸入此 PIN 碼。"
    });
  });
  document.getElementById("pinRemoveBtn").addEventListener("click", () => {
    clearStudentPin(profile);
    renderAll();
    showToast(`已移除 ${profile.id} 的 PIN 碼保護`);
  });
  document.querySelectorAll(".pin-key[data-digit]").forEach(btn => {
    btn.addEventListener("click", () => handlePinDigit(btn.dataset.digit));
  });
  document.getElementById("pinBackspaceBtn").addEventListener("click", () => {
    if (!pinFlow || !pinFlow.buffer.length) return;
    pinFlow.buffer = pinFlow.buffer.slice(0, -1);
    updatePinDots();
  });
  document.getElementById("pinClearBtn").addEventListener("click", () => {
    if (!pinFlow) return;
    pinFlow.buffer = "";
    updatePinDots();
  });
  document.getElementById("pinCancelBtn").addEventListener("click", cancelPinOrSwitch);
  document.getElementById("pinCloseBtn").addEventListener("click", cancelPinOrSwitch);

  // 龍虎榜手動刷新
  document.getElementById("refreshLeaderboardBtn").addEventListener("click", () => {
    renderLeaderboard();
    showToast("龍虎榜已刷新");
  });

  // 通用模態窗關閉按鈕
  document.querySelectorAll("[data-close-modal]").forEach(btn => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });

  // 教師設定工具
  initTeacherTools({
    getQuestionBank: () => questionBank,
    setQuestionBank: next => {
      questionBank = next;
    },
    reloadDefaultQuestionBank: loadDefaultQuestionBank,
    getProfile: () => profile,
    setProfile: next => {
      profile = next;
    },
    applyTheme: name => applyTheme(name, false),
    onCloudUrlChanged: url => {
      leaderboardAdapter = createLeaderboardAdapter(url);
      renderLeaderboard();
    },
    onRenderAll: renderAll,
    showToast,
    closeModal
  });

  // 套用已儲存主題
  const savedTheme = loadSavedTheme();
  if (savedTheme && THEME_LIST.includes(savedTheme)) {
    applyTheme(savedTheme, true);
  }

  renderAll();
}

bootstrap();
