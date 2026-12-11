/**
 * 賜豪文學院 — 無頭瀏覽器 E2E 流程、鎖定 D 選項實測與 3D 換裝／響應式驗證腳本
 * 零外部套件依賴，使用 Node.js 內建 HTTP 伺服器與 Chrome DevTools Protocol (CDP)
 * 執行方式：node scripts/e2e.mjs [--screenshots-dir <目錄>]
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const ssIdx = args.indexOf("--screenshots-dir");
const SCREENSHOTS_DIR = ssIdx !== -1 && args[ssIdx + 1]
  ? path.resolve(args[ssIdx + 1])
  : path.join(ROOT, ".e2e-screenshots");
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || "/").split("?")[0];
      const filePath = path.join(ROOT, cleanUrl === "/" ? "index.html" : cleanUrl);
      if (!filePath.startsWith(ROOT)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function findBrowserBinary() {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("找不到本機 Chrome 或 Edge 瀏覽器");
}

function wait(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function launchBrowserAndConnect() {
  const bin = findBrowserBinary();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chihao-e2e-"));
  const debugPort = 9222 + Math.floor(Math.random() * 400);

  // 啟用 SwiftShader 軟體 WebGL，確保無頭環境也能完整渲染 Three.js 3D 畫面
  const proc = spawn(bin, [
    "--headless=new",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--disable-extensions",
    "--window-size=1280,800",
    "about:blank"
  ], { stdio: "ignore" });

  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find(t => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // 等待瀏覽器啟動
    }
    await wait(250);
  }
  if (!wsUrl) {
    proc.kill();
    throw new Error("無法連線至無頭瀏覽器 CDP 介面");
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const consoleErrors = [];
  const pageExceptions = [];

  ws.addEventListener("message", ev => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === "Runtime.consoleAPICalled") {
      if (msg.params.type === "error") {
        consoleErrors.push(msg.params.args.map(a => a.value ?? a.description ?? "").join(" "));
      }
    } else if (msg.method === "Runtime.exceptionThrown") {
      const details = msg.params.exceptionDetails;
      pageExceptions.push(details.exception?.description || details.text || "Unknown JS Exception");
    }
  });

  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const res = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result ? res.result.value : undefined;
  }

  await send("Page.enable");
  await send("Runtime.enable");
  await send("DOM.enable");

  return {
    proc,
    ws,
    userDataDir,
    send,
    evaluate,
    consoleErrors,
    pageExceptions,
    async close() {
      try { ws.close(); } catch {}
      try { proc.kill(); } catch {}
      await wait(300);
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    }
  };
}

function assert(cond, message) {
  if (!cond) throw new Error(`斷言失敗：${message}`);
}

async function setViewport(cdp, width, height) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 1024
  });
  await wait(260);
}

async function captureScreenshot(cdp, filename) {
  const { data } = await cdp.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: false
  });
  const outPath = path.join(SCREENSHOTS_DIR, filename);
  fs.writeFileSync(outPath, Buffer.from(data, "base64"));
  return outPath;
}

async function getCanvasSnapshot(cdp) {
  return cdp.evaluate(`(() => {
    const c = document.querySelector('#avatar3dMount canvas');
    return c ? c.toDataURL('image/png') : '';
  })()`);
}

async function run() {
  const vocabBank = JSON.parse(fs.readFileSync(path.join(ROOT, "data/questions/vocab.json"), "utf8"));
  const grammarBank = JSON.parse(fs.readFileSync(path.join(ROOT, "data/questions/grammar.json"), "utf8"));
  const punctBank = JSON.parse(fs.readFileSync(path.join(ROOT, "data/questions/punctuation.json"), "utf8"));
  const idiomBank = JSON.parse(fs.readFileSync(path.join(ROOT, "data/questions/idiom.json"), "utf8"));

  const mcqLookup = new Map();
  for (const q of [...vocabBank, ...grammarBank, ...idiomBank]) {
    mcqLookup.set(q.prompt, q.options[q.answer]);
  }
  const punctLookup = new Map();
  for (const q of punctBank) {
    punctLookup.set(q.segments[0] + "|" + q.segments[q.segments.length - 1], q.answers);
  }

  const { server, url } = await startStaticServer();
  const cdp = await launchBrowserAndConnect();
  const log = [];

  try {
    await setViewport(cdp, 1280, 800);
    await cdp.send("Page.navigate", { url });
    await wait(1100);

    // 確認 Three.js 3D 舞台啟動成功且無降級錯誤
    const init3d = await cdp.evaluate(`window.__chihaoAvatar3D ? window.__chihaoAvatar3D.getState() : null`);
    assert(init3d && init3d.isWebGL === true, `3D WebGL 畫布應正常啟動，實際狀態：${JSON.stringify(init3d)}`);
    assert(init3d.meshCount >= 20, `3D Q 版角色網格數應 >= 20，實際為 ${init3d.meshCount}`);
    log.push(`✅ Three.js Q 版 3D 舞台啟動成功（WebGL 啟用、初始網格 ${init3d.meshCount} 個）`);

    // 測試 360° 水平觸控旋轉互動
    const rotBefore = init3d.rotationY;
    await cdp.evaluate(`(() => {
      const c = document.querySelector('#avatar3dMount canvas');
      const r = c.getBoundingClientRect();
      const y = r.top + r.height / 2;
      c.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: r.left + 80, clientY: y, bubbles: true }));
      c.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: r.left + 150, clientY: y, bubbles: true }));
      c.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: r.left + 210, clientY: y, bubbles: true }));
      c.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: r.left + 210, clientY: y, bubbles: true }));
    })()`);
    await wait(300);
    const rotAfter = await cdp.evaluate(`window.__chihaoAvatar3D.getState().rotationY`);
    assert(Math.abs(rotAfter - rotBefore) > 0.3, `3D 畫布水平拖曳後應旋轉，旋轉前 ${rotBefore}，旋轉後 ${rotAfter}`);
    await cdp.evaluate(`document.getElementById('avatarResetBtn').click()`);
    await wait(200);
    log.push(`✅ 3D 畫布水平滑動 360° 旋轉與重置視角驗證通過（${rotBefore} → ${rotAfter} rad）`);

    // 1. 切換學號至 4A08
    await cdp.evaluate(`(() => {
      const sel = document.getElementById('studentSelect');
      sel.value = '4A08';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await wait(120);
    await cdp.evaluate(`document.getElementById('switchConfirmBtn').click()`);
    await wait(150);

    // 2. 重複抽題 10 次實機檢查：含「沒有使用上述手法」的語基題必須永遠鎖定於 D 選項
    let observedTargetD = 0;
    let drawAttempts = 0;
    while (observedTargetD < 10 && drawAttempts < 40) {
      drawAttempts++;
      await cdp.evaluate(`document.querySelector('button[data-start-mode="grammar"]').click()`);
      await wait(80);
      for (let qStep = 0; qStep < 6; qStep++) {
        const opts = await cdp.evaluate(`
          Array.from(document.querySelectorAll('#questionArea .option-btn')).map(b => ({
            key: b.querySelector('.option-key').textContent.trim(),
            text: b.querySelector('span:last-child').textContent.trim()
          }))
        `);
        const hitIdx = opts.findIndex(o => o.text.includes("沒有使用上述手法"));
        if (hitIdx !== -1) {
          assert(
            hitIdx === 3 && opts[hitIdx].key === "D",
            `第 ${observedTargetD + 1} 次抽到「沒有使用上述手法」卻出現在 ${opts[hitIdx].key}（索引 ${hitIdx}）！`
          );
          observedTargetD++;
        }
        // 也順便檢查任何總結性鎖定詞彙皆不得出現在 A/B/C
        for (let i = 0; i < opts.length - 1; i++) {
          assert(
            !opts[i].text.includes("沒有使用上述手法") && !opts[i].text.includes("沒有上述答案") && !opts[i].text.includes("以上皆非") && !opts[i].text.includes("以上皆是"),
            `總結性選項錯誤出現在 ${opts[i].key}：${opts[i].text}`
          );
        }
        if (observedTargetD >= 10) break;
        // 點擊任一選項進入下一題
        await cdp.evaluate(`document.querySelector('#questionArea .option-btn').click()`);
        await wait(30);
        const nextBtn = await cdp.evaluate(`Boolean(document.getElementById('nextQuestionBtn'))`);
        if (nextBtn) {
          await cdp.evaluate(`document.getElementById('nextQuestionBtn').click()`);
          await wait(30);
        }
        if (await cdp.evaluate(`Boolean(document.getElementById('backLobbyBtn'))`)) {
          await cdp.evaluate(`document.getElementById('backLobbyBtn').click()`);
          await wait(40);
          break;
        }
      }
      if (await cdp.evaluate(`document.getElementById('gameStage').style.display !== 'none'`)) {
        await cdp.evaluate(`document.getElementById('exitGameBtn').click()`);
        await wait(40);
      }
    }
    assert(observedTargetD >= 10, `應抽驗至少 10 次含「沒有使用上述手法」之題目，實際 ${observedTargetD}`);
    log.push(`✅ 實機瀏覽器重複抽驗 ${observedTargetD} 次含「沒有使用上述手法」題目：100% 鎖定於 D 選項`);

    // 3. 重設 4A08 後完成四大模式各 1 局，累積真實金幣與經驗值以供換裝測試
    await cdp.evaluate(`document.getElementById('teacherBtn').click()`);
    await wait(80);
    await cdp.evaluate(`document.getElementById('resetStudentBtn').click()`);
    await wait(120);

    for (const modeId of ["vocab", "grammar", "punctuation", "idiom"]) {
      await cdp.evaluate(`document.querySelector('button[data-start-mode="${modeId}"]').click()`);
      await wait(100);
      for (let step = 0; step < 10; step++) {
        if (await cdp.evaluate(`Boolean(document.getElementById('backLobbyBtn'))`)) break;
        if (modeId === "punctuation") {
          const punctMeta = await cdp.evaluate(`(() => {
            const box = document.querySelector('.punct-sentence');
            const texts = box.innerHTML.split(/<button[^>]*>.*?<\\/button>/);
            const firstSeg = texts[0].replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"');
            const lastSeg = texts[texts.length - 1].replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"');
            return { key: firstSeg + '|' + lastSeg };
          })()`);
          const answers = punctLookup.get(punctMeta.key);
          for (const mark of answers) {
            await cdp.evaluate(`
              Array.from(document.querySelectorAll('.punct-chip'))
                .find(b => b.textContent === ${JSON.stringify(mark)})
                .click();
            `);
          }
          await cdp.evaluate(`document.getElementById('submitPunctBtn').click()`);
        } else {
          const promptText = await cdp.evaluate(`document.querySelector('.question-prompt').textContent`);
          const correctText = mcqLookup.get(promptText);
          await cdp.evaluate(`(() => {
            const btns = Array.from(document.querySelectorAll('.option-btn'));
            const target = btns.find(b => b.querySelector('span:last-child').textContent === ${JSON.stringify(correctText)});
            if (target) target.click();
          })()`);
        }
        await wait(50);
        await cdp.evaluate(`document.getElementById('nextQuestionBtn').click()`);
        await wait(80);
      }
      await cdp.evaluate(`document.getElementById('backLobbyBtn').click()`);
      await wait(100);
    }

    // 領取已完成任務獎勵，確保足夠購買服飾＋神兵＋神獸
    for (const qId of ["daily_grammar_punct", "daily_two_rounds", "weekly_all_modes"]) {
      await cdp.evaluate(`(() => {
        const b = document.querySelector('button[data-claim-quest="${qId}"]');
        if (b) b.click();
      })()`);
      await wait(60);
    }
    log.push("✅ 4A08 完成四大模式通關並領取每日／每週任務獎勵，準備進入 iPad 3D 即時換裝測試");

    // 4. 切換至 iPad 直屏視口 (768x1024) 進行 3D 換裝視覺與功能驗證
    await setViewport(cdp, 768, 1024);
    await cdp.evaluate(`window.__chihaoAvatar3D.resetView()`);
    await wait(350);
    const snapBase = await getCanvasSnapshot(cdp);
    assert(snapBase.length > 2000, "初始 3D 畫布影像不應為空");
    await captureScreenshot(cdp, "e2e_v2_ipad_arena_base.png");

    // 進入寶物閣
    await cdp.evaluate(`document.querySelector('.nav-tab[data-tab="shop"]').click()`);
    await wait(350);

    // 4a. 切換「服飾」：購買並裝備「翰林學士禮服」(outfit_scholar_robe)
    await cdp.evaluate(`document.querySelector('.shop-tab[data-shop="outfits"]').click()`);
    await wait(150);
    await cdp.evaluate(`document.querySelector('button[data-action="buy"][data-id="outfit_scholar_robe"]').click()`);
    await wait(950); // 等待慶祝跳躍完成以便截圖看清全身造型
    const stOutfit = await cdp.evaluate(`window.__chihaoAvatar3D.getState()`);
    const snapOutfit = await getCanvasSnapshot(cdp);
    assert(stOutfit.outfitId === "outfit_scholar_robe", `服飾應切換為 outfit_scholar_robe，實際為 ${stOutfit.outfitId}`);
    assert(snapOutfit !== snapBase, "更換學院服飾後，3D 畫布畫面應即時更新");
    await captureScreenshot(cdp, "e2e_v2_ipad_shop_outfit.png");

    // 4b. 切換「武器」：購買並裝備「青玉文心筆」(wp_jade_brush)
    await cdp.evaluate(`document.querySelector('.shop-tab[data-shop="weapons"]').click()`);
    await wait(150);
    await cdp.evaluate(`document.querySelector('button[data-action="buy"][data-id="wp_jade_brush"]').click()`);
    await wait(950);
    const stWeapon = await cdp.evaluate(`window.__chihaoAvatar3D.getState()`);
    const snapWeapon = await getCanvasSnapshot(cdp);
    assert(stWeapon.weaponId === "wp_jade_brush", `武器應切換為 wp_jade_brush，實際為 ${stWeapon.weaponId}`);
    assert(snapWeapon !== snapOutfit, "更換右手文具神兵後，3D 畫布畫面應即時更新");
    await captureScreenshot(cdp, "e2e_v2_ipad_shop_weapon.png");

    // 4c. 切換「神獸」：購買並裝備「書靈小龍」(pet_dragon，Lv.5 進化文昌聖龍)
    await cdp.evaluate(`document.querySelector('.shop-tab[data-shop="pets"]').click()`);
    await wait(150);
    await cdp.evaluate(`document.querySelector('button[data-action="buy"][data-id="pet_dragon"]').click()`);
    await wait(950);
    const stPetDragon = await cdp.evaluate(`window.__chihaoAvatar3D.getState()`);
    const snapPetDragon = await getCanvasSnapshot(cdp);
    assert(stPetDragon.petId === "pet_dragon", `神獸應切換為 pet_dragon，實際為 ${stPetDragon.petId}`);
    assert(snapPetDragon !== snapWeapon, "領養並裝備 3D 神獸後，3D 畫布畫面應即時更新");
    await captureScreenshot(cdp, "e2e_v2_ipad_shop_pet.png");

    log.push(
      `✅ iPad 3D 即時換裝驗證通過（服飾：${stOutfit.outfitId} → 武器：${stWeapon.weaponId} → 神獸：${stPetDragon.petId} Stage ${stPetDragon.petStage}，每次畫布像素皆即時更新）`
    );

    // 5. 返回試煉大廳驗證 iPad (768x1024)、iPad 橫屏 (1024x768) 與桌面 (1280x800) 排版與觸控熱區
    await cdp.evaluate(`document.querySelector('.nav-tab[data-tab="arena"]').click()`);
    await wait(350);

    const viewports = [
      { name: "iPad 直屏 (768x1024)", w: 768, h: 1024, file: "e2e_v2_ipad_arena_dressed.png" },
      { name: "iPad 橫屏 (1024x768)", w: 1024, h: 768, file: "e2e_v2_ipad_landscape_1024x768.png" },
      { name: "桌面視口 (1280x800)", w: 1280, h: 800, file: "e2e_v2_desktop_1280x800.png" }
    ];

    for (const vp of viewports) {
      await setViewport(cdp, vp.w, vp.h);
      const metrics = await cdp.evaluate(`(() => {
        const scrollW = document.documentElement.scrollWidth;
        const innerW = window.innerWidth;
        const interactive = Array.from(document.querySelectorAll('button, select')).filter(el => {
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const tooSmall = interactive
          .map(el => {
            const r = el.getBoundingClientRect();
            return { text: (el.textContent || el.id || el.tagName).trim().slice(0, 20), w: Math.round(r.width), h: Math.round(r.height) };
          })
          .filter(item => item.w < 44 || item.h < 44);
        const canvasRect = document.querySelector('#avatar3dMount canvas')?.getBoundingClientRect();
        return {
          scrollW,
          innerW,
          interactiveCount: interactive.length,
          tooSmall,
          canvasW: canvasRect ? Math.round(canvasRect.width) : 0,
          canvasH: canvasRect ? Math.round(canvasRect.height) : 0
        };
      })()`);

      assert(
        metrics.scrollW <= metrics.innerW,
        `${vp.name} 出現橫向捲軸（scrollWidth=${metrics.scrollW} > innerWidth=${metrics.innerW}）`
      );
      assert(
        metrics.tooSmall.length === 0,
        `${vp.name} 有互動按鈕小於 44×44px：${JSON.stringify(metrics.tooSmall)}`
      );
      assert(metrics.canvasW >= 200 && metrics.canvasH >= 200, `${vp.name} 3D 畫布尺寸異常：${metrics.canvasW}x${metrics.canvasH}`);

      const saved = await captureScreenshot(cdp, vp.file);
      log.push(
        `✅ ${vp.name} 排版驗證通過（無橫向捲軸 ${metrics.scrollW}/${metrics.innerW}px，3D 畫布 ${metrics.canvasW}×${metrics.canvasH}px，${metrics.interactiveCount} 個按鈕全數 >= 44×44px，截圖：${saved}）`
      );
    }

    assert(cdp.consoleErrors.length === 0, `偵測到 Console / WebGL 錯誤：${cdp.consoleErrors.join(" | ")}`);
    assert(cdp.pageExceptions.length === 0, `偵測到未捕捉 JS 例外：${cdp.pageExceptions.join(" | ")}`);
    log.push("✅ 全程 0 個 Console / WebGL 報錯、0 個未捕捉 JS 例外");

    console.log("=== 賜豪文學院 第二階段 E2E、鎖定 D 選項與 3D 換裝實機驗證報告 ===");
    for (const line of log) console.log(line);
    console.log("\n🎉 所有驗證項目 100% 通過！");
  } finally {
    await cdp.close();
    server.close();
  }
}

run().catch(err => {
  console.error("\n❌ E2E 驗證失敗：", err.message);
  process.exit(1);
});
