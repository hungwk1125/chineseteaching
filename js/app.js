/**
 * 賜豪「閲」遊記 — V2 主應用程式入口
 * 完整流程：
 * 1. 學生個人帳户登入（無公開註冊，4A01–4A30 學號＋4–6 位數密碼）
 * 2. 首次登入「入學登記」雙 3D 舞台選擇男／女角色形象
 * 3. 全屏《賜豪「閲」遊記》手遊大廳（青玉金邊琉璃狀態欄、中央 GLTF/VRM 3D 蓮花舞台、每日任務、靈山傳書、右下角操作塢與取經出征）
 * 4. 天宮寶庫 3D 即時換裝、裝備庫賜豪存摺、4A 龍虎榜、教師五分頁後台（含 Excel 與 Notion CMS）
 */

import {
  GENDER_CONFIG,
  STUDENT_IDS,
  THEME_LIST,
  THEME_NAMES,
  getGenderAvatar,
  getHkTimeString,
  getLevelInfo,
  getPetEvolution
} from "./config.js";
import {
  clearActiveSession,
  evaluateQuest,
  getActiveSession,
  getCloudEndpoint,
  getLastStudentId,
  getNotionAutoSync,
  getNotionProxyUrl,
  loadAnnouncements,
  loadCustomQuestionBank,
  loadCustomShopData,
  loadProfile,
  loadSavedTheme,
  saveProfile,
  saveTheme
} from "./state.js";
import {
  authenticateStudent,
  loadAccountsMap,
  selectStudentGender
} from "./auth.js";
import { cloudSaveStudentProfile, isCloudSyncConfigured } from "./cloud-sync.js";
import { initAudioUnlock, isSoundEnabled, playTone, toggleSound } from "./audio.js";
import { createLeaderboardAdapter } from "./leaderboard.js";
import { GameEngine } from "./game-engine.js";
import {
  DEFAULT_OUTFIT_ITEM,
  DEFAULT_WEAPON_ITEM,
  buyShopItem,
  equipShopItem,
  exportProfileBackup,
  importProfileBackup,
  renderPassbookAndInventory,
  renderShopView
} from "./passbook.js";
import { initTeacherTools } from "./teacher-tools.js";
import { Avatar3DStage, resolveAvatarUrls } from "./avatar3d.js";
import { AmbientParticles } from "./particles.js";
import { syncFromNotionProxy } from "./notion-cms.js";

// ---------- 應用程式全域狀態 ----------
let modesCatalog = [];
let shopCatalog = { outfits: [], pets: [], weapons: [], gifts: [] };
let questsCatalog = [];
let questionBank = { vocab: [], grammar: [], punctuation: [], idiom: [], typo: [], reading: [] };
let currentProfile = null;
let activeShopTab = "outfits";
let currentTheme = "celestial";
let leaderboardAdapter = createLeaderboardAdapter(getCloudEndpoint());
let gameEngine = null;
let avatar3D = null;
let ambientParticles = null;
let onboardingSelectedGender = "boy";
let onboardingStages = [];
let toastTimer = null;

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2900);
}

function showScreen(screenId) {
  document.querySelectorAll(".screen-layer").forEach(sec => {
    sec.classList.toggle("active", sec.id === screenId);
  });
}

function openOverlay(overlayId) {
  const el = document.getElementById(overlayId);
  if (!el) return;
  el.classList.add("open");

  if (overlayId === "overlay-shop") {
    dockAvatar3DStage("shop");
    renderShop();
  } else if (overlayId === "overlay-profile") {
    renderPassbookAndInventory(currentProfile, shopCatalog);
  } else if (overlayId === "overlay-leaderboard") {
    renderLeaderboard();
  } else if (overlayId === "overlay-quests") {
    renderQuests();
  } else if (overlayId === "overlay-arena") {
    renderModeCards();
  }
}

function closeOverlay(overlayId) {
  const el = document.getElementById(overlayId);
  if (el) el.classList.remove("open");

  if (overlayId === "overlay-shop") {
    dockAvatar3DStage("lobby");
  }
  if (overlayId === "overlay-arena" && gameEngine?.isActive()) {
    gameEngine.exitGame();
  }
}

function applyTheme(themeName, silent = false) {
  currentTheme = THEME_LIST.includes(themeName) ? themeName : "celestial";
  document.documentElement.setAttribute("data-theme", currentTheme);
  saveTheme(currentTheme);
  ambientParticles?.setTheme(currentTheme);
  if (avatar3D) avatar3D.syncFromState({ theme: currentTheme });
  if (!silent) showToast(`已切換至「${THEME_NAMES[currentTheme]}」`);
}

// ---------- 載入靜態 JSON 資料 ----------
async function fetchJson(path) {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) throw new Error(`無法載入 ${path}`);
  return res.json();
}

async function loadDefaultQuestionBank() {
  const entries = await Promise.all(
    modesCatalog.map(async m => {
      try {
        const list = await fetchJson(m.dataFile);
        return [m.id, Array.isArray(list) ? list : []];
      } catch {
        return [m.id, []];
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
    ...Object.fromEntries(entries)
  };
}

// ---------- 3D 舞台停駐（大廳與天宮寶庫共用單一 WebGL Context） ----------
function dockAvatar3DStage(target) {
  const box = document.getElementById("avatar3dStageBox");
  const lobbyHost = document.getElementById("lobbyAvatarHost");
  const shopHost = document.getElementById("shopAvatarHost");
  if (!box || !lobbyHost || !shopHost) return;

  const host = target === "shop" ? shopHost : lobbyHost;
  if (box.parentElement !== host) {
    host.appendChild(box);
  }
  requestAnimationFrame(() => avatar3D?.resize());
}

function syncAvatar3D() {
  if (!avatar3D || !currentProfile) return;
  const lv = getLevelInfo(currentProfile.xp);
  const pet = (shopCatalog.pets || []).find(p => p.id === currentProfile.equippedPet);
  const petEvo = getPetEvolution(pet, lv.level);

  avatar3D.syncFromState({
    gender: currentProfile.gender || "boy",
    outfitId: currentProfile.equippedOutfit || "outfit_summer_uniform",
    weaponId: currentProfile.equippedWeapon || "wp_basic",
    petId: currentProfile.equippedPet || null,
    petStage: petEvo ? petEvo.stage : 1,
    theme: currentTheme
  });
}

function disposeOnboarding3D() {
  onboardingStages.forEach(s => s?.dispose?.());
  onboardingStages = [];
}

function enterOnboardingScreen() {
  if (!currentProfile) return;
  document.getElementById("onboardStudentId").textContent = currentProfile.id;
  onboardingSelectedGender = "boy";
  updateOnboardingSelectionUI();
  showScreen("screen-onboarding");

  disposeOnboarding3D();
  requestAnimationFrame(() => {
    const boyMount = document.getElementById("onboardBoyMount");
    const girlMount = document.getElementById("onboardGirlMount");
    if (boyMount && girlMount) {
      const sBoy = new Avatar3DStage(boyMount, { compact: true, fixedGender: "boy" });
      const sGirl = new Avatar3DStage(girlMount, { compact: true, fixedGender: "girl" });
      onboardingStages = [sBoy, sGirl];
    }
  });
}

function updateOnboardingSelectionUI() {
  document.querySelectorAll(".gender-choice-card").forEach(card => {
    card.classList.toggle("selected", card.dataset.gender === onboardingSelectedGender);
  });
}

function enterLobbyScreen() {
  disposeOnboarding3D();
  showScreen("screen-lobby");

  if (!avatar3D) {
    const mount = document.getElementById("avatar3dMount");
    const fallback = document.getElementById("avatar2dFallback");
    avatar3D = new Avatar3DStage(mount, { fallbackEl: fallback });
    // 開放除錯資訊給自動化測試腳本驗證 3D 狀態
    window.__CHIHAO_3D__ = avatar3D;
  }

  dockAvatar3DStage("lobby");
  renderAll();
  renderAnnouncements();
}

// ---------- UI 渲染 ----------
function renderAnnouncements(list = null) {
  const announcements = list || loadAnnouncements();
  const textEl = document.getElementById("announcementText");
  const banner = document.getElementById("announcementBanner");
  if (textEl && announcements.length) {
    textEl.textContent = announcements[0];
    if (banner) banner.style.display = "flex";
  }
}

function renderLobbyHud() {
  if (!currentProfile) return;
  const lv = getLevelInfo(currentProfile.xp);
  const avatarSrc = getGenderAvatar(currentProfile.gender);
  const genderCfg = GENDER_CONFIG[currentProfile.gender] || GENDER_CONFIG.boy;

  document.getElementById("hudAvatarImg").src = avatarSrc;
  document.getElementById("fallbackAvatarImg").src = resolveAvatarUrls(currentProfile.gender, currentProfile.equippedOutfit).front;
  document.getElementById("hudLevelBadge").textContent = `Lv.${lv.level}`;
  document.getElementById("hudRankName").textContent = lv.title;
  document.getElementById("hudStudentTag").textContent = `${currentProfile.id}・${genderCfg.label}`;
  document.getElementById("hudXpText").textContent = `${lv.intoLevel} / ${lv.nextReq}`;
  document.getElementById("hudXpFill").style.width = `${(lv.intoLevel / lv.nextReq) * 100}%`;
  document.getElementById("hudBestCombo").textContent = String(currentProfile.bestCombo || 0);
  document.getElementById("hudCoins").textContent = String(currentProfile.coins || 0);
  document.getElementById("shopCoins").textContent = String(currentProfile.coins || 0);

  const pet = (shopCatalog.pets || []).find(p => p.id === currentProfile.equippedPet);
  const petEvo = getPetEvolution(pet, lv.level);
  document.getElementById("hudPetTag").textContent = pet
    ? `🐉 ${petEvo.title}（${petEvo.badge}）`
    : "🐉 未領養神獸";

  // 寶物閣裝備摘要
  const outfitObj = (shopCatalog.outfits || []).find(o => o.id === currentProfile.equippedOutfit) || DEFAULT_OUTFIT_ITEM;
  const wpObj = currentProfile.equippedWeapon === "wp_basic"
    ? DEFAULT_WEAPON_ITEM
    : (shopCatalog.weapons || []).find(w => w.id === currentProfile.equippedWeapon) || DEFAULT_WEAPON_ITEM;
  const summaryEl = document.getElementById("shopEquippedSummary");
  if (summaryEl) {
    summaryEl.textContent = `${genderCfg.label}｜${outfitObj.name}｜${wpObj.name}｜${pet ? petEvo.title : "未裝備神獸"}`;
  }

  syncAvatar3D();
}

function renderQuests() {
  if (!currentProfile) return;
  const grid = document.getElementById("questGrid");
  let claimableAny = false;
  let primarySummary = "今日任務全部完成！";
  let primaryPct = 100;
  let pickedPrimary = false;

  const cardsHtml = questsCatalog.map(q => {
    const st = evaluateQuest(currentProfile, q);
    const pct = Math.round((st.current / st.target) * 100);
    if (st.claimable) claimableAny = true;
    if (!pickedPrimary && !st.claimed) {
      pickedPrimary = true;
      primarySummary = `${q.title}（${st.current} / ${st.target}）`;
      primaryPct = pct;
    }

    const periodTag = q.period === "weekly" ? "每週挑戰" : "每日任務";
    let btnHtml = "";
    if (st.claimed) {
      btnHtml = `<button type="button" class="btn-light" style="width:100%;" disabled>✅ 已領取</button>`;
    } else if (st.claimable) {
      btnHtml = `<button type="button" class="btn-gold" style="width:100%;" data-claim-quest="${q.id}">🎁 領取 +${q.rewardCoins} 幣 / +${q.rewardXp} XP</button>`;
    } else {
      btnHtml = `<button type="button" class="btn-light" style="width:100%;" disabled>進行中（${st.current}/${st.target}）</button>`;
    }

    return `
      <div class="quest-item ${st.claimable ? "claimable" : ""}">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>${escapeHtml(q.title)}</strong>
          <span class="mode-badge">${periodTag}</span>
        </div>
        <div style="font-size:0.82rem;color:var(--text-muted);">${escapeHtml(q.description)}</div>
        <div class="quest-progress-bar">
          <div class="quest-progress-fill" style="width:${pct}%"></div>
        </div>
        ${btnHtml}
      </div>
    `;
  }).join("");

  if (grid) {
    grid.innerHTML = cardsHtml;
    grid.querySelectorAll("[data-claim-quest]").forEach(btn => {
      btn.addEventListener("click", () => claimQuestReward(btn.dataset.claimQuest));
    });
  }

  // 同步更新大廳左下角迷你任務卡
  const sumEl = document.getElementById("lobbyQuestSummary");
  const fillEl = document.getElementById("lobbyQuestFill");
  const dotEl = document.getElementById("questClaimDot");
  if (sumEl) sumEl.textContent = primarySummary;
  if (fillEl) fillEl.style.width = `${primaryPct}%`;
  if (dotEl) dotEl.style.display = claimableAny ? "inline-flex" : "none";
}

function claimQuestReward(questId) {
  const q = questsCatalog.find(x => x.id === questId);
  if (!q || !currentProfile) return;
  const st = evaluateQuest(currentProfile, q);
  if (!st.claimable) return;

  const list = q.period === "weekly"
    ? currentProfile.questState.weeklyClaimed
    : currentProfile.questState.dailyClaimed;
  list.push(q.id);

  currentProfile.coins += q.rewardCoins;
  currentProfile.xp += q.rewardXp;
  currentProfile.ledger.push({
    desc: `完成任務「${q.title}」獎勵`,
    delta: q.rewardCoins,
    time: getHkTimeString()
  });

  saveProfile(currentProfile);
  if (isCloudSyncConfigured()) cloudSaveStudentProfile(currentProfile).catch(() => {});
  playTone("evolve");
  avatar3D?.triggerCelebrate();
  showToast(`🎁 已領取「${q.title}」：+${q.rewardCoins} 賜豪幣、+${q.rewardXp} 修為 XP！`);
  renderAll();
}

function renderModeCards() {
  const container = document.getElementById("modeSelector");
  if (!container) return;
  container.innerHTML = modesCatalog.map(m => {
    const count = (questionBank[m.id] || []).length;
    const locked = count === 0;
    return `
      <div class="mode-card ${locked ? "locked" : ""}">
        <div>
          <div class="mode-top">
            <div class="mode-icon">${m.icon}</div>
            <span class="mode-badge">${escapeHtml(m.badge)}（${count}題）</span>
          </div>
          <h3>${escapeHtml(m.title)}</h3>
          <p>${escapeHtml(m.description)}</p>
        </div>
        <button type="button" class="${locked ? "btn-light" : "btn-gold"}" data-start-mode="${m.id}" style="width:100%;">
          ${locked ? "🔒 待教師匯入題庫解鎖" : `⚔️ ${escapeHtml(m.buttonLabel)}`}
        </button>
      </div>
    `;
  }).join("");

  container.querySelectorAll("[data-start-mode]").forEach(btn => {
    btn.addEventListener("click", () => {
      gameEngine.startGame(btn.dataset.startMode);
    });
  });
}

function renderShop() {
  if (!currentProfile) return;
  renderShopView({
    profile: currentProfile,
    shopCatalog,
    activeShopTab,
    onBuy: (cat, id) => {
      buyShopItem({
        profile: currentProfile,
        shopCatalog,
        cat,
        id,
        showToast,
        onUpdated: () => renderAll(),
        onCelebrate: () => avatar3D?.triggerCelebrate()
      });
    },
    onEquip: (cat, id) => {
      equipShopItem({
        profile: currentProfile,
        cat,
        id,
        onUpdated: () => renderAll(),
        onCelebrate: () => avatar3D?.triggerCelebrate()
      });
    }
  });
}

async function renderLeaderboard() {
  if (!currentProfile) return;
  const result = await leaderboardAdapter.fetchRankings(currentProfile);
  const badge = document.getElementById("leaderboardBadge");
  if (badge) badge.textContent = result.badgeText;

  const myIndex = result.rows.findIndex(r => r.isMe);
  const rankBadge = document.getElementById("hudClassRank");
  if (rankBadge) {
    rankBadge.textContent = myIndex !== -1 ? `🏅 4A 班第 ${myIndex + 1} 名` : "🏅 4A 班榜";
  }

  const tbody = document.getElementById("leaderboardBody");
  if (!tbody) return;
  tbody.innerHTML = result.rows.map((r, i) => {
    const lv = getLevelInfo(r.xp);
    const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`;
    return `
      <tr class="${r.isMe ? "me" : ""}">
        <td>${medal}</td>
        <td>${escapeHtml(r.id)}${r.isMe ? "（我）" : ""}</td>
        <td>Lv.${lv.level} ${escapeHtml(lv.title)}</td>
        <td>${r.xp} XP</td>
        <td>🔥 ${r.bestCombo}</td>
      </tr>
    `;
  }).join("");
}

function renderAll() {
  if (!currentProfile) return;
  renderLobbyHud();
  renderQuests();
  renderModeCards();
  renderPassbookAndInventory(currentProfile, shopCatalog);
  renderShop();
  renderLeaderboard();
}

// ---------- 登入與入學登記綁定 ----------
function initLoginAndOnboardingUI() {
  loadAccountsMap(); // 預載 4A01–4A30 教師開帳名單
  const select = document.getElementById("loginStudentSelect");
  const pwdInput = document.getElementById("loginPasswordInput");
  const errEl = document.getElementById("loginErrorMsg");
  const syncHint = document.getElementById("loginSyncHint");

  select.innerHTML = STUDENT_IDS.map(id => `<option value="${id}">${id} 號同學</option>`).join("");
  select.value = getLastStudentId();

  if (syncHint) {
    syncHint.textContent = isCloudSyncConfigured()
      ? "☁️ 已接駁跨 iPad 雲端同步資料庫"
      : "本機開箱即用模式（預設初始密碼如 4A01 為 0401；教師可於右上角 ⚙️ 接駁雲端同步）";
  }

  // iPad 觸控數字鍵盤
  document.querySelectorAll("#loginNumpad [data-digit]").forEach(btn => {
    btn.addEventListener("click", () => {
      if (pwdInput.value.length < 6) {
        pwdInput.value += btn.dataset.digit;
        errEl.textContent = "";
      }
    });
  });

  document.getElementById("loginClearBtn")?.addEventListener("click", () => {
    pwdInput.value = "";
    errEl.textContent = "";
  });

  document.getElementById("loginBackspaceBtn")?.addEventListener("click", () => {
    pwdInput.value = pwdInput.value.slice(0, -1);
    errEl.textContent = "";
  });

  async function submitLogin() {
    errEl.textContent = "";
    const res = await authenticateStudent(select.value, pwdInput.value);
    if (!res.ok) {
      playTone("bad");
      errEl.textContent = res.message;
      return;
    }

    currentProfile = res.profile;
    pwdInput.value = "";
    playTone("good");

    if (res.needsOnboarding) {
      enterOnboardingScreen();
    } else {
      enterLobbyScreen();
      showToast(`歡迎回來，${currentProfile.id}！`);
    }
  }

  document.getElementById("loginSubmitBtn")?.addEventListener("click", submitLogin);
  pwdInput?.addEventListener("keydown", e => {
    if (e.key === "Enter") submitLogin();
  });

  // 入學登記：選擇男／女 3D 角色
  document.querySelectorAll(".gender-choice-card").forEach(card => {
    const pick = () => {
      onboardingSelectedGender = card.dataset.gender === "girl" ? "girl" : "boy";
      updateOnboardingSelectionUI();
      playTone("good");
      const stageIdx = onboardingSelectedGender === "girl" ? 1 : 0;
      onboardingStages[stageIdx]?.triggerCelebrate();
    };
    card.addEventListener("click", pick);
    card.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        pick();
      }
    });
  });

  document.getElementById("confirmGenderBtn")?.addEventListener("click", async () => {
    if (!currentProfile) return;
    await selectStudentGender(currentProfile, onboardingSelectedGender);
    playTone("evolve");
    enterLobbyScreen();
    avatar3D?.triggerCelebrate();
    const gLabel = onboardingSelectedGender === "girl" ? "女同學・靈韻仙童" : "男同學・書院少俠";
    showToast(`入學登記完成！已設定你的 3D 形象為「${gLabel}」`);
  });
}

// ---------- 大廳按鈕與事件綁定 ----------
function bindLobbyEvents() {
  // 覆蓋層開關
  document.getElementById("openBattleBtn")?.addEventListener("click", () => openOverlay("overlay-arena"));
  document.getElementById("openModesDockBtn")?.addEventListener("click", () => openOverlay("overlay-arena"));
  document.getElementById("openShopDockBtn")?.addEventListener("click", () => openOverlay("overlay-shop"));
  document.getElementById("quickDressBtn")?.addEventListener("click", () => openOverlay("overlay-shop"));
  document.getElementById("openProfileDockBtn")?.addEventListener("click", () => openOverlay("overlay-profile"));
  document.getElementById("openLeaderboardBtn")?.addEventListener("click", () => openOverlay("overlay-leaderboard"));
  document.getElementById("openQuestsBtn")?.addEventListener("click", () => openOverlay("overlay-quests"));

  document.querySelectorAll("[data-close-overlay]").forEach(btn => {
    btn.addEventListener("click", () => closeOverlay(btn.dataset.closeOverlay));
  });

  // 3D 舞台快捷按鈕
  document.getElementById("avatarSpinBtn")?.addEventListener("click", () => {
    avatar3D?.rotateBy(Math.PI * 0.65);
    showToast("提示：亦可用手指或滑鼠直接在角色身上 360° 拖曳旋轉！");
  });
  document.getElementById("avatarResetBtn")?.addEventListener("click", () => avatar3D?.resetView());
  document.getElementById("avatarJumpBtn")?.addEventListener("click", () => {
    playTone("good");
    avatar3D?.triggerCelebrate();
  });

  // 音效、主題、公告、登出
  document.getElementById("soundToggleBtn")?.addEventListener("click", e => {
    toggleSound();
    e.currentTarget.textContent = isSoundEnabled() ? "🔊" : "🔇";
    showToast(isSoundEnabled() ? "已開啟音效" : "已關閉音效");
  });

  document.getElementById("themeCycleBtn")?.addEventListener("click", () => {
    const nextIdx = (THEME_LIST.indexOf(currentTheme) + 1) % THEME_LIST.length;
    applyTheme(THEME_LIST[nextIdx]);
  });

  document.getElementById("closeAnnouncementBtn")?.addEventListener("click", () => {
    const b = document.getElementById("announcementBanner");
    if (b) b.style.display = "none";
  });

  document.getElementById("logoutBtn")?.addEventListener("click", () => {
    clearActiveSession();
    currentProfile = null;
    document.querySelectorAll(".overlay-view.open").forEach(el => el.classList.remove("open"));
    showScreen("screen-login");
    showToast("已安全登出帳户");
  });

  // 遊戲戰場按鈕
  document.getElementById("exitGameBtn")?.addEventListener("click", () => gameEngine?.exitGame());
  document.getElementById("nextQuestionBtn")?.addEventListener("click", () => gameEngine?.nextQuestion());

  // 商店分類
  document.querySelectorAll(".shop-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      activeShopTab = tab.dataset.shop;
      document.querySelectorAll(".shop-tab").forEach(t => t.classList.toggle("active", t === tab));
      renderShop();
    });
  });

  // 龍虎榜刷新與備份碼
  document.getElementById("refreshLeaderboardBtn")?.addEventListener("click", () => renderLeaderboard());
  document.getElementById("exportBackupBtn")?.addEventListener("click", () => exportProfileBackup(currentProfile, showToast));
  document.getElementById("openBackupBtn")?.addEventListener("click", () => {
    document.getElementById("backupInput").value = "";
    document.getElementById("backupModal").classList.add("open");
  });
  document.getElementById("importBackupBtn")?.addEventListener("click", () => {
    importProfileBackup({
      rawCode: document.getElementById("backupInput").value,
      showToast,
      onRestored: restored => {
        currentProfile = restored;
        closeOverlay("backupModal");
        renderAll();
      }
    });
  });
}

// ---------- 啟動初始化 ----------
async function boot() {
  initAudioUnlock();
  ambientParticles = new AmbientParticles(document.getElementById("particlesCanvas"));
  applyTheme(loadSavedTheme() || "celestial", true);

  try {
    [modesCatalog, shopCatalog, questsCatalog] = await Promise.all([
      fetchJson("data/modes.json"),
      fetchJson("data/shop.json"),
      fetchJson("data/quests.json")
    ]);
    const customShop = loadCustomShopData();
    if (customShop) shopCatalog = { ...shopCatalog, ...customShop };

    const customBank = loadCustomQuestionBank();
    if (customBank) {
      questionBank = { typo: [], reading: [], ...customBank };
    } else {
      await loadDefaultQuestionBank();
    }
  } catch (err) {
    console.error("[Boot] 載入初始資料失敗：", err);
    showToast("載入題庫資料時發生錯誤，請以本機伺服器或 GitHub Pages 開啟");
  }

  gameEngine = new GameEngine({
    getProfile: () => currentProfile,
    getShopCatalog: () => shopCatalog,
    getModes: () => modesCatalog,
    getQuestionBank: () => questionBank,
    getLeaderboardAdapter: () => leaderboardAdapter,
    showToast,
    onRenderAll: () => renderAll(),
    onCelebrate: () => avatar3D?.triggerCelebrate()
  });

  initLoginAndOnboardingUI();
  bindLobbyEvents();

  initTeacherTools({
    getQuestionBank: () => questionBank,
    setQuestionBank: next => { questionBank = next; },
    setShopCatalog: next => { shopCatalog = { ...shopCatalog, ...next }; },
    reloadDefaultQuestionBank: () => loadDefaultQuestionBank(),
    getProfile: () => currentProfile,
    setProfile: next => { currentProfile = next; },
    getAvatarStage: () => avatar3D,
    applyTheme: t => applyTheme(t),
    onCloudUrlChanged: url => {
      leaderboardAdapter = createLeaderboardAdapter(url);
      renderLeaderboard();
    },
    onAnnouncementsUpdated: list => renderAnnouncements(list),
    onTriggerOnboardingIfNeeded: () => {
      if (currentProfile && !currentProfile.gender) {
        closeOverlay("teacherModal");
        enterOnboardingScreen();
      }
    },
    onRenderAll: () => renderAll(),
    showToast,
    closeOverlay
  });

  // 如已啟用 Notion 自動同步，於背景靜默拉取最新題庫與公告
  if (getNotionAutoSync() && getNotionProxyUrl()) {
    syncFromNotionProxy({ forceRefresh: false }).then(res => {
      if (res.ok) {
        if (res.questionBank) questionBank = res.questionBank;
        if (res.shopCatalog) shopCatalog = { ...shopCatalog, ...res.shopCatalog };
        if (res.announcements) renderAnnouncements(res.announcements);
        if (currentProfile) renderAll();
      }
    });
  }

  // 若先前已有登入工作階段，自動恢復進入對應畫面
  const session = getActiveSession();
  if (session?.studentId) {
    currentProfile = loadProfile(session.studentId);
    if (!currentProfile.gender) {
      enterOnboardingScreen();
    } else {
      enterLobbyScreen();
    }
  } else {
    showScreen("screen-login");
  }
}

boot();
