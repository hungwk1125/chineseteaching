/**
 * 賜豪文學院 — 核心遊戲引擎
 * 支援 4 個核心模式（詞語／語基／標點／成語）＋ 預留擴充模式（錯別字／閲讀理解）
 * 結合神獸進化加成、連擊計算、每日／每週任務推進及雲端龍虎榜回報
 */

import { getLevelInfo, getPetEvolution, getHkTimeString } from "./config.js";
import { recordRoundProgress, saveProfile } from "./state.js";
import { cloudSaveStudentProfile, isCloudSyncConfigured } from "./cloud-sync.js";
import { playTone } from "./audio.js";
import { shuffleArray, shuffleMcqOptions } from "./mcq-shuffle.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export { shuffleArray, shuffleMcqOptions };

export class GameEngine {
  constructor(deps) {
    this.deps = deps; // { getProfile, getShopCatalog, getModes, getQuestionBank, getLeaderboardAdapter, showToast, onRenderAll }
    this.state = null;
  }

  isActive() {
    return Boolean(this.state);
  }

  startGame(modeId) {
    const modes = this.deps.getModes();
    const modeDef = modes.find(m => m.id === modeId);
    if (!modeDef) return;

    const bank = this.deps.getQuestionBank();
    const pool = shuffleArray(bank[modeId] || []);
    if (!pool.length) {
      this.deps.showToast("此擴充範疇暫無題目，教師可於右上角 ⚙️ 匯入題庫 JSON 啟用！");
      return;
    }

    const selected = pool.slice(0, Math.min(modeDef.questionCount || 5, pool.length));
    this.state = {
      modeId,
      modeType: modeDef.type || "mcq",
      label: `${modeDef.icon} ${modeDef.title}`,
      questions: selected,
      idx: 0,
      combo: 0,
      roundBestCombo: 0,
      correctCount: 0,
      earnedCoins: 0,
      earnedXp: 0,
      answered: false,
      currentShuffled: [],
      punctSlots: [],
      activeSlotIdx: 0
    };

    document.getElementById("modeSelector").style.display = "none";
    const qp = document.getElementById("questPanel");
    if (qp) qp.style.display = "none";
    document.getElementById("gameStage").style.display = "block";
    this.renderQuestion();
  }

  exitGame() {
    document.getElementById("gameStage").style.display = "none";
    document.getElementById("modeSelector").style.display = "grid";
    const qp = document.getElementById("questPanel");
    if (qp) qp.style.display = "block";
    this.state = null;
  }

  renderQuestion() {
    const st = this.state;
    if (!st) return;
    const q = st.questions[st.idx];

    document.getElementById("stageModeLabel").textContent = st.label;
    document.getElementById("stageProgress").textContent = `第 ${st.idx + 1} / ${st.questions.length} 題`;
    document.getElementById("stageCombo").textContent = `🔥 連擊 x${st.combo}`;
    document.getElementById("stageEarned").textContent = `💰 +${st.earnedCoins}`;
    document.getElementById("feedbackBox").classList.remove("show");
    st.answered = false;

    const area = document.getElementById("questionArea");
    if (st.modeType === "punctuation") {
      st.punctSlots = new Array(q.answers.length).fill("");
      st.activeSlotIdx = 0;
      this.renderPunctuationQuestion(q, area);
    } else {
      st.currentShuffled = shuffleMcqOptions(q.options, q.answer);
      const letters = ["A", "B", "C", "D"];
      area.innerHTML = `
        <span class="question-source">${escapeHtml(q.source)}</span>
        <div class="question-prompt">${escapeHtml(q.prompt)}</div>
        <div class="options-grid">
          ${st.currentShuffled.map((opt, idx) => `
            <button type="button" class="option-btn" data-choice-idx="${idx}">
              <span class="option-key">${letters[idx] || idx + 1}</span>
              <span>${escapeHtml(opt.text)}</span>
            </button>
          `).join("")}
        </div>
      `;
      area.querySelectorAll(".option-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          this.answerMcq(Number(btn.dataset.choiceIdx), btn);
        });
      });
    }
  }

  answerMcq(choiceIdx, btnEl) {
    const st = this.state;
    if (!st || st.answered) return;
    st.answered = true;

    const q = st.questions[st.idx];
    const btns = document.querySelectorAll("#questionArea .option-btn");
    btns.forEach((b, i) => {
      b.disabled = true;
      if (st.currentShuffled[i].isCorrect) b.classList.add("correct");
    });

    const isCorrect = st.currentShuffled[choiceIdx].isCorrect;
    if (!isCorrect) btnEl.classList.add("wrong");
    this.handleAnswerResult(isCorrect, q.explain);
  }

  renderPunctuationQuestion(q, area) {
    const st = this.state;
    let sentenceHtml = "";
    q.segments.forEach((seg, i) => {
      sentenceHtml += escapeHtml(seg);
      if (i < q.answers.length) {
        const val = st.punctSlots[i] || "□";
        const activeCls = i === st.activeSlotIdx ? "active-slot" : "";
        sentenceHtml += `<button type="button" class="punct-slot ${activeCls}" data-slot-idx="${i}">${escapeHtml(val)}</button>`;
      }
    });

    area.innerHTML = `
      <span class="question-source">${escapeHtml(q.source)}</span>
      <div style="font-weight:700;margin-bottom:10px;">請點擊空格「□」，再選擇正確的標點符號填入：</div>
      <div class="punct-sentence">${sentenceHtml}</div>
      <div class="punct-palette">
        ${q.palette.map((mark, idx) => `<button type="button" class="punct-chip" data-mark-idx="${idx}">${escapeHtml(mark)}</button>`).join("")}
      </div>
      <button type="button" class="btn-primary" id="submitPunctBtn">核對標點答案 ✓</button>
    `;

    area.querySelectorAll(".punct-slot").forEach(btn => {
      btn.addEventListener("click", () => {
        if (st.answered) return;
        st.activeSlotIdx = Number(btn.dataset.slotIdx);
        this.renderPunctuationQuestion(q, area);
      });
    });

    area.querySelectorAll(".punct-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        if (st.answered) return;
        const mark = q.palette[Number(btn.dataset.markIdx)];
        st.punctSlots[st.activeSlotIdx] = mark;
        const nextEmpty = st.punctSlots.findIndex((v, i) => i > st.activeSlotIdx && !v);
        if (nextEmpty !== -1) st.activeSlotIdx = nextEmpty;
        else if (st.activeSlotIdx < q.answers.length - 1) st.activeSlotIdx++;
        this.renderPunctuationQuestion(q, area);
      });
    });

    const submitBtn = document.getElementById("submitPunctBtn");
    if (submitBtn) {
      submitBtn.addEventListener("click", () => this.submitPunctuation());
    }
  }

  submitPunctuation() {
    const st = this.state;
    if (!st || st.answered) return;
    const q = st.questions[st.idx];
    if (st.punctSlots.some(v => !v)) {
      this.deps.showToast("尚有空格未填入標點符號！");
      return;
    }

    st.answered = true;
    const slots = document.querySelectorAll("#questionArea .punct-slot");
    let allRight = true;
    q.answers.forEach((ans, i) => {
      if (st.punctSlots[i] === ans) {
        slots[i].classList.add("slot-ok");
      } else {
        slots[i].classList.add("slot-bad");
        slots[i].textContent = `${st.punctSlots[i]}→${ans}`;
        allRight = false;
      }
    });

    const submitBtn = document.getElementById("submitPunctBtn");
    if (submitBtn) submitBtn.disabled = true;

    this.handleAnswerResult(allRight, q.explain);
  }

  handleAnswerResult(isCorrect, explain) {
    const st = this.state;
    const profile = this.deps.getProfile();
    const shopCatalog = this.deps.getShopCatalog();
    const lv = getLevelInfo(profile.xp);
    const pet = shopCatalog.pets.find(p => p.id === profile.equippedPet);
    const petEvo = getPetEvolution(pet, lv.level);
    const wp = shopCatalog.weapons.find(w => w.id === profile.equippedWeapon);
    const outfit = (shopCatalog.outfits || []).find(o => o.id === profile.equippedOutfit);

    if (isCorrect) {
      st.combo++;
      st.correctCount++;
      if (st.combo > st.roundBestCombo) st.roundBestCombo = st.combo;
      if (st.combo > profile.bestCombo) profile.bestCombo = st.combo;

      let gainCoin = 8 + (st.combo >= 2 ? 3 : 0);
      if (petEvo && petEvo.bonusCoin) gainCoin += petEvo.bonusCoin;
      if (wp && wp.bonusCoin) gainCoin += wp.bonusCoin;
      if (wp && wp.bonusComboCoin && st.combo >= 2) gainCoin += wp.bonusComboCoin;
      if (outfit && outfit.bonusCoin) gainCoin += outfit.bonusCoin;
      if (outfit && outfit.bonusComboCoin && st.combo >= 2) gainCoin += outfit.bonusComboCoin;

      const gainXp = 15 + (st.combo * 2);
      st.earnedCoins += gainCoin;
      st.earnedXp += gainXp;

      playTone("good");
      if (this.deps.onCelebrate) this.deps.onCelebrate("correct");
      document.getElementById("feedbackTitle").textContent =
        `🎉 答對了！獲得 +${gainCoin} 賜豪幣、+${gainXp} XP`;
    } else {
      st.combo = 0;
      playTone("bad");
      document.getElementById("feedbackTitle").textContent =
        "💡 差一點點！看看解析再接再厲：";
    }

    document.getElementById("stageCombo").textContent = `🔥 連擊 x${st.combo}`;
    document.getElementById("stageEarned").textContent = `💰 +${st.earnedCoins}`;
    document.getElementById("feedbackExplain").textContent = explain;
    document.getElementById("nextQuestionBtn").textContent =
      st.idx >= st.questions.length - 1 ? "完成並存入「賜豪存摺」 📒" : "下一題 →";
    document.getElementById("feedbackBox").classList.add("show");
  }

  nextQuestion() {
    const st = this.state;
    if (!st) return;
    if (st.idx < st.questions.length - 1) {
      st.idx++;
      this.renderQuestion();
    } else {
      this.finishRound();
    }
  }

  async finishRound() {
    const st = this.state;
    if (!st) return;

    const profile = this.deps.getProfile();
    const shopCatalog = this.deps.getShopCatalog();
    const prevLevel = getLevelInfo(profile.xp).level;
    const pet = shopCatalog.pets.find(p => p.id === profile.equippedPet);
    const prevEvo = getPetEvolution(pet, prevLevel);
    const wp = shopCatalog.weapons.find(w => w.id === profile.equippedWeapon);
    const outfit = (shopCatalog.outfits || []).find(o => o.id === profile.equippedOutfit);

    let bonusXp = 0;
    if (prevEvo && prevEvo.bonusXp) bonusXp += prevEvo.bonusXp;
    if (wp && wp.bonusXp) bonusXp += wp.bonusXp;
    if (outfit && outfit.bonusXp) bonusXp += outfit.bonusXp;

    const totalXp = st.earnedXp + bonusXp;
    profile.xp += totalXp;
    profile.coins += st.earnedCoins;

    const newLevel = getLevelInfo(profile.xp).level;
    const leveledUp = newLevel > prevLevel;
    const newEvo = getPetEvolution(pet, newLevel);
    const evolved = Boolean(pet && prevEvo && newEvo && newEvo.stage > prevEvo.stage);

    profile.ledger.push({
      desc: `${st.label}（答對 ${st.correctCount}/${st.questions.length} 題）`,
      delta: st.earnedCoins,
      time: getHkTimeString()
    });

    recordRoundProgress(profile, st.modeId, st.correctCount);
    saveProfile(profile);
    if (isCloudSyncConfigured()) {
      cloudSaveStudentProfile(profile).catch(() => {});
    }

    if (evolved) {
      playTone("evolve");
      if (this.deps.onCelebrate) this.deps.onCelebrate("levelup");
      this.deps.showToast(`✨ 恭喜！你的神獸進化為「${newEvo.title}」（${newEvo.badge}）！`);
    } else if (leveledUp) {
      playTone("evolve");
      if (this.deps.onCelebrate) this.deps.onCelebrate("levelup");
      this.deps.showToast(`🌟 恭喜升級至 Lv.${newLevel}！`);
    } else {
      playTone("buy");
      if (this.deps.onCelebrate) this.deps.onCelebrate("correct");
    }

    // 雲端同步（如已接駁 Google Sheets，背景提交不阻斷畫面）
    const adapter = this.deps.getLeaderboardAdapter();
    let syncNote = "";
    if (adapter && adapter.isCloud) {
      const res = await adapter.submitResult({
        studentId: profile.id,
        xpDelta: totalXp,
        bestCombo: profile.bestCombo
      });
      syncNote = res.ok
        ? `<div style="font-size:0.82rem;color:var(--accent-emerald);margin-bottom:12px;">☁️ 已同步至 4A 雲端龍虎榜</div>`
        : `<div style="font-size:0.82rem;color:var(--text-muted);margin-bottom:12px;">📒 本機存摺已保存（雲端稍後再同步）</div>`;
    }

    const evoBanner = evolved
      ? `
        <div style="background:linear-gradient(90deg,#FEF3C7,#FCE7F3);border:2px solid #F59E0B;border-radius:14px;padding:10px 14px;margin-bottom:14px;font-weight:800;color:#7C2D12;">
          🌟 神獸進化解鎖！「${escapeHtml(prevEvo.title)}」進化為「${escapeHtml(newEvo.title)}」—— ${escapeHtml(newEvo.buffText)}
        </div>
      `
      : "";

    const area = document.getElementById("questionArea");
    document.getElementById("feedbackBox").classList.remove("show");
    area.innerHTML = `
      <div style="text-align:center;padding:18px 8px;">
        <div style="font-size:2.6rem;margin-bottom:6px;">${evolved ? "🌟" : "🎊"}</div>
        <h2 style="margin:0 0 8px;">試煉完成！</h2>
        ${evoBanner}
        <p style="color:var(--text-muted);margin:0 0 14px;">
          你完成了 <strong>${escapeHtml(st.label)}</strong>，共答對 <strong>${st.correctCount} / ${st.questions.length}</strong> 題！
        </p>
        <div style="display:flex;justify-content:center;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
          <span class="coin-pill">💰 存入 +${st.earnedCoins} 賜豪幣</span>
          <span class="hud-pill">✨ 獲得 +${totalXp} XP</span>
        </div>
        ${syncNote}
        <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
          <button type="button" class="btn-primary" id="replayModeBtn">再玩一局（隨機出題）</button>
          <button type="button" class="btn-secondary" id="backLobbyBtn">返回大廳</button>
        </div>
      </div>
    `;

    document.getElementById("replayModeBtn").addEventListener("click", () => this.startGame(st.modeId));
    document.getElementById("backLobbyBtn").addEventListener("click", () => this.exitGame());

    this.deps.onRenderAll();
  }
}
