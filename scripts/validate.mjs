/**
 * 賜豪「閲」遊記 V2 — 自動化品質、香港規範五字形、GLB 模型與 Excel 驗證腳本
 * 執行方式：node scripts/validate.mjs
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { isLockedLastOption, shuffleMcqOptions } from "../js/mcq-shuffle.js";
import {
  autoFixParsedBank,
  buildTemplateWorkbook,
  parseAndValidateExcelBank
} from "../js/excel-bank.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

// 以 Unicode 轉義編寫禁字表，確保本驗證腳本自身零誤報
const FORBIDDEN_MAP = [
  { char: "\u88e1", expected: "裏" },
  { char: "\u7fa4", expected: "羣" },
  { char: "\u5cf0", expected: "峯" },
  { char: "\u8aaa", expected: "説" },
  { char: "\u95b1", expected: "閲" }
];

const TEXT_EXTENSIONS = new Set([".html", ".css", ".js", ".mjs", ".json", ".gs", ".md", ".toml"]);
const IGNORE_DIRS = new Set(["node_modules", ".git", "vendor", ".e2e-screenshots"]);

const errors = [];
const checks = [];

function fail(msg) {
  errors.push(msg);
}

function pass(msg) {
  checks.push(msg);
}

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), "utf8"));
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

/* 1. 全專案香港規範五字形掃描 */
function checkForbiddenCharacters() {
  const files = walkFiles(ROOT);
  let hitCount = 0;
  for (const file of files) {
    const rel = path.relative(ROOT, file).replaceAll("\\", "/");
    const content = fs.readFileSync(file, "utf8");
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      for (const rule of FORBIDDEN_MAP) {
        if (line.includes(rule.char)) {
          hitCount++;
          fail(`[禁字] ${rel}:${idx + 1} 含有非香港規範字形（應改為「${rule.expected}」）`);
        }
      }
    });
  }
  if (hitCount === 0) {
    pass(`香港規範五字形掃描通過（共檢查 ${files.length} 個檔案，0 處違規）`);
  }
}

/* 2. 題庫結構、13 種標點與 12 個成語覆蓋檢查 */
function checkQuestionBanks() {
  const modes = readJson("data/modes.json");
  if (!Array.isArray(modes) || modes.length < 6) {
    fail("data/modes.json 應包含至少 6 個模式定義");
    return;
  }
  pass(`modes.json 載入正常（共 ${modes.length} 個模式定義）`);

  const counts = {};
  const allPunctMarksUsed = new Set();
  const idiomTexts = [];

  for (const m of modes) {
    const list = readJson(m.dataFile);
    counts[m.id] = list.length;
    if (m.core && list.length < 10) {
      fail(`核心模式 ${m.id} 題數不足 10 題`);
    }
    if (m.type === "punctuation") {
      list.forEach((q, idx) => {
        if (q.segments.length !== q.answers.length + 1) {
          fail(`punctuation[${idx}] segments 與 answers 長度不符`);
        }
        q.answers.forEach(a => allPunctMarksUsed.add(a));
      });
    } else {
      list.forEach((q, idx) => {
        if (!q.prompt || !Array.isArray(q.options) || q.options.length < 2) {
          fail(`${m.id}[${idx}] 缺少題幹或選項`);
        }
        if (typeof q.answer !== "number" || q.answer < 0 || q.answer >= q.options.length) {
          fail(`${m.id}[${idx}] 答案索引無效`);
        }
        if (m.id === "idiom") {
          idiomTexts.push(q.options[q.answer] || "");
        }
      });
    }
  }

  const requiredPunct = ["，", "。", "、", "？", "！", "：", "；", "「", "」", "『", "』", "──", "……", "（", "）", "《", "》"];
  const missingPunct = requiredPunct.filter(p => !allPunctMarksUsed.has(p));
  if (missingPunct.length) {
    fail(`標點題庫缺少符號：${missingPunct.join(" ")}`);
  } else {
    pass("小四 13 種標點符號（含單雙引號、破折號、省略號、括號、書名號）100% 覆蓋");
  }

  const requiredIdioms = [
    "破釜沉舟", "同舟共濟", "掩耳盜鈴", "負荊請罪", "身體力行", "禮尚往來",
    "煮豆燃箕", "五體投地", "盛情難卻", "望梅止渴", "埋頭苦幹", "大公無私"
  ];
  const missingIdioms = requiredIdioms.filter(id => !idiomTexts.some(t => t.includes(id)));
  if (missingIdioms.length) {
    fail(`成語題庫未涵蓋：${missingIdioms.join("、")}`);
  } else {
    pass("第二學期 12 個指定成語 100% 覆蓋");
  }

  pass(`題庫驗證通過（詞語 ${counts.vocab}、語基 ${counts.grammar}、標點 ${counts.punctuation}、成語 ${counts.idiom}）`);
}

/* 3. 選擇題鎖定 D 選項單元測試 */
function checkMcqLockDRule() {
  const grammar = readJson("data/questions/grammar.json");
  const realLocked = grammar.filter(q => q.options.some(o => isLockedLastOption(o)));
  let runs = 0;
  for (const q of realLocked) {
    for (let i = 0; i < 200; i++) {
      runs++;
      const shuffled = shuffleMcqOptions(q.options, q.answer);
      const last = shuffled[shuffled.length - 1];
      if (!isLockedLastOption(last.text)) {
        fail("選擇題鎖定 D 選項洗牌測試出現總結選項未在 D 位");
        return;
      }
      if (shuffled.filter(x => x.isCorrect).length !== 1) {
        fail("選擇題洗牌後正確答案數量異常");
        return;
      }
    }
  }
  pass(`選擇題鎖定 D 選項單元測試通過（${realLocked.length} 題 × 200 次 = ${runs} 次洗牌 0 違規）`);
}

/* 4. Vendor 套件與 3D 骨骼 GLB 模型結構檢查 */
function checkVendorAndModels() {
  const vendorFiles = [
    "vendor/three.module.min.js",
    "vendor/three-addons/loaders/GLTFLoader.js",
    "vendor/three-addons/utils/BufferGeometryUtils.js",
    "vendor/three-vrm.module.min.js",
    "vendor/xlsx.full.min.js"
  ];
  for (const rel of vendorFiles) {
    const p = path.join(ROOT, rel);
    if (!fs.existsSync(p) || fs.statSync(p).size < 1000) {
      fail(`缺少本機套件：${rel}`);
    }
  }
  pass("本機 Three.js + GLTFLoader + @pixiv/three-vrm + SheetJS 套件完整存在");

  const glbFiles = [
    "assets/models/hero-boy.glb",
    "assets/models/hero-girl.glb",
    "assets/models/pet-dragon.glb",
    "assets/models/pet-fox.glb",
    "assets/models/weapons/wp_basic.glb",
    "assets/models/weapons/wp_jade_brush.glb",
    "assets/models/weapons/wp_star_pen.glb",
    "assets/models/weapons/wp_dragon_ruler.glb"
  ];
  for (const rel of glbFiles) {
    const p = path.join(ROOT, rel);
    if (!fs.existsSync(p)) {
      fail(`缺少 3D 骨骼模型檔：${rel}`);
      continue;
    }
    const header = fs.readFileSync(p).subarray(0, 4).toString("ascii");
    if (header !== "glTF") {
      fail(`無效的 GLB 標頭：${rel}`);
    }
  }
  pass(`8 個 3D 骨骼 .glb 模型檔標頭驗證通過（含男女雙角色、雙神獸與四件神兵）`);

  const artFiles = [
    "assets/images/bg-celestial-academy.jpg",
    "assets/images/avatar-boy.jpg",
    "assets/images/avatar-girl.jpg",
    "assets/images/pet-dragon.jpg",
    "assets/images/pet-fox.jpg"
  ];
  for (const rel of artFiles) {
    if (!fs.existsSync(path.join(ROOT, rel))) {
      fail(`缺少美術圖片：${rel}`);
    }
  }
  pass("仙山天宮背景、男女 Q 版頭像與神獸插畫素材完整存在");

  const uniformSprites = [
    "boy_summer_front.png", "boy_summer_back.png",
    "boy_pe_front.png", "boy_pe_back.png",
    "boy_winter_front.png", "boy_winter_back.png",
    "boy_sweater_front.png", "boy_sweater_back.png",
    "girl_summer_front.png", "girl_summer_back.png",
    "girl_pe_front.png", "girl_pe_back.png",
    "girl_winter_front.png", "girl_winter_back.png",
    "girl_sweater_front.png", "girl_sweater_back.png"
  ];
  for (const fname of uniformSprites) {
    const p = path.join(ROOT, "assets/avatars", fname);
    if (!fs.existsSync(p)) {
      fail(`缺少保良局校服正背面去背圖：assets/avatars/${fname}`);
      continue;
    }
    const hdr = fs.readFileSync(p).subarray(0, 4);
    if (!(hdr[0] === 0x89 && hdr[1] === 0x50 && hdr[2] === 0x4e && hdr[3] === 0x47)) {
      fail(`無效的 PNG 檔頭：assets/avatars/${fname}`);
    }
  }
  pass(`16 張保良局男女正背面去背校服素材（8 套正背面）驗證通過`);
}

/* 5. SheetJS Excel 範本生成與三大驗證單元測試 */
function checkExcelEngine() {
  const xlsxCode = fs.readFileSync(path.join(ROOT, "vendor/xlsx.full.min.js"), "utf8");
  const sandbox = { window: {}, global: {}, console };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(xlsxCode, sandbox);
  const XLSX = sandbox.XLSX || sandbox.window.XLSX;
  if (!XLSX) {
    fail("無法載入 vendor/xlsx.full.min.js");
    return;
  }

  // 測試一鍵產生四分頁範本並回讀驗證通過
  const wb = buildTemplateWorkbook(XLSX);
  const expectedSheets = ["詞語", "語基", "標點", "成語"];
  if (JSON.stringify(wb.SheetNames) !== JSON.stringify(expectedSheets)) {
    fail(`Excel 範本分頁名稱不符：${wb.SheetNames.join(",")}`);
    return;
  }
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  const resOk = parseAndValidateExcelBank(new Uint8Array(buf), XLSX);
  if (!resOk.ok || resOk.counts.total !== 8) {
    fail(`Excel 範本回讀驗證應為 8 條示範題通過，實際：ok=${resOk.ok}, total=${resOk.counts.total}`);
    return;
  }

  // 測試刻意放入「D 選項錯置於 B」與「非香港字形」之錯誤 Excel，確保驗證攔截並可一鍵自動修復
  const badWb = buildTemplateWorkbook(XLSX);
  const gSheet = badWb.Sheets["語基"];
  gSheet["D2"].v = "沒有使用上述手法"; // 故意放 B 位
  gSheet["F2"].v = "舉例\u8aaa明";     // 故意用錯字形
  const badBuf = XLSX.write(badWb, { type: "array", bookType: "xlsx" });
  const resBad = parseAndValidateExcelBank(new Uint8Array(badBuf), XLSX);
  if (resBad.ok || resBad.fixableDCount < 1 || resBad.fixableCharCount < 1) {
    fail("Excel 驗證器未能正確攔截 D 選項錯置或非香港規範五字形");
    return;
  }

  const fixed = autoFixParsedBank(resBad.bank);
  if (!isLockedLastOption(fixed.grammar[0].options[3]) || fixed.grammar[0].options[1].includes("\u8aaa")) {
    fail("Excel 一鍵自動修正未正確對調 D 選項或轉換香港字形");
    return;
  }
  pass("SheetJS Excel 四分頁範本產生、三大規則驗證（必填／鎖定D／五字形）與自動修正單元測試全數通過");
}

/* 6. 確認 Notion CMS 規格、Worker 代理與雲端同步後端存在 */
function checkBackendAndDocs() {
  const reqFiles = [
    "backend/Code.gs",
    "backend/cloudflare-worker/notion-proxy.js",
    "backend/cloudflare-worker/wrangler.toml",
    "docs/NOTION_CMS_SPEC.md",
    "docs/CLOUD_SYNC_DEPLOY.md",
    "assets/models/manifest.json",
    "assets/models/README_MODELS.md"
  ];
  for (const rel of reqFiles) {
    if (!fs.existsSync(path.join(ROOT, rel))) {
      fail(`缺少後端或文件檔案：${rel}`);
    }
  }
  pass("Notion CMS 規格文件、Cloudflare Worker 代理與升級版 Code.gs 完整存在");
}

checkForbiddenCharacters();
checkQuestionBanks();
checkMcqLockDRule();
checkVendorAndModels();
checkExcelEngine();
checkBackendAndDocs();

console.log("\n=== 賜豪「閲」遊記 V2 自動化驗證報告 ===");
for (const c of checks) console.log(`✅ ${c}`);
if (errors.length) {
  console.log("\n❌ 發現以下問題：");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log("\n🎉 所有自動化驗證項目 100% 通過！");
