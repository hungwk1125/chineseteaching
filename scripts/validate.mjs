/**
 * 賜豪文學院 — 自動化品質與香港規範字形驗證腳本
 * 執行方式：node scripts/validate.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isLockedLastOption, shuffleMcqOptions } from "../js/mcq-shuffle.js";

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

const TEXT_EXTENSIONS = new Set([".html", ".css", ".js", ".mjs", ".json", ".gs", ".md"]);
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
  const full = path.join(ROOT, relPath);
  const raw = fs.readFileSync(full, "utf8");
  return JSON.parse(raw);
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

/* 1. 全專案香港規範字形掃描 */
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
    pass(`香港規範字形掃描通過（共檢查 ${files.length} 個檔案，0 處違規）`);
  }
}

/* 2. 題庫結構與答案索引驗證 */
function checkQuestionBanks() {
  const modes = readJson("data/modes.json");
  if (!Array.isArray(modes) || modes.length < 6) {
    fail("data/modes.json 應包含至少 4 個核心模式與 2 個預留擴充模式");
    return;
  }
  pass(`modes.json 載入正常（共 ${modes.length} 個模式定義）`);

  const counts = {};
  const allPunctMarksUsed = new Set();
  const idiomTexts = [];

  for (const mode of modes) {
    const relFile = mode.dataFile;
    const data = readJson(relFile);
    if (!Array.isArray(data)) {
      fail(`${relFile} 必須為 JSON 陣列`);
      continue;
    }
    counts[mode.id] = data.length;

    if (mode.type === "punctuation") {
      if (data.length < 12) fail(`punctuation.json 題數不足（目前 ${data.length}，應 >= 12）`);
      data.forEach((q, i) => {
        if (!q.source || !q.explain) fail(`punctuation[${i}] 缺少 source/explain`);
        if (!Array.isArray(q.segments) || !Array.isArray(q.answers) || !Array.isArray(q.palette)) {
          fail(`punctuation[${i}] segments/answers/palette 必須為陣列`);
          return;
        }
        if (q.segments.length !== q.answers.length + 1) {
          fail(`punctuation[${i}] segments 長度(${q.segments.length}) !== answers 長度+1(${q.answers.length + 1})`);
        }
        q.answers.forEach(ans => {
          allPunctMarksUsed.add(ans);
          if (!q.palette.includes(ans)) {
            fail(`punctuation[${i}] 答案「${ans}」未出現於 palette 之中`);
          }
        });
      });
    } else {
      if (mode.id === "vocab" && data.length < 24) fail(`vocab.json 題數不足（目前 ${data.length}，應 >= 24）`);
      if (mode.id === "grammar" && data.length < 16) fail(`grammar.json 題數不足（目前 ${data.length}，應 >= 16）`);
      if (mode.id === "idiom" && data.length < 12) fail(`idiom.json 題數不足（目前 ${data.length}，應 >= 12）`);

      data.forEach((q, i) => {
        if (!q.source || !q.prompt || !q.explain) {
          fail(`${mode.id}[${i}] 缺少必要欄位 (source/prompt/explain)`);
        }
        if (!Array.isArray(q.options) || q.options.length < 2) {
          fail(`${mode.id}[${i}] options 必須至少有 2 個選項`);
        } else if (typeof q.answer !== "number" || q.answer < 0 || q.answer >= q.options.length) {
          fail(`${mode.id}[${i}] answer 索引(${q.answer}) 超出 options 範圍`);
        }
        if (mode.id === "idiom" && Array.isArray(q.options)) {
          idiomTexts.push(`${q.prompt} ${q.options.join(" ")} ${q.explain}`);
        }
      });
    }
  }

  // 驗證小四 13 種標點符號全覆蓋（配對標點兩端亦須出現）
  const requiredMarks = [
    "，", "。", "！", "？", "、", "：", "；", "──",
    "（", "）", "……", "《", "》", "「", "」", "『", "』"
  ];
  const missingMarks = requiredMarks.filter(m => !allPunctMarksUsed.has(m));
  if (missingMarks.length) {
    fail(`punctuation.json 缺少小四必考標點答案：${missingMarks.join(" ")}`);
  } else {
    pass("小四 13 種標點符號（含雙引號、單引號、破折號、省略號、括號、書名號）100% 覆蓋");
  }

  // 驗證第二學期 12 個成語全覆蓋
  const requiredIdioms = [
    "禮尚往來", "煮豆燃箕", "負荊請罪", "五體投地",
    "盛情難卻", "同舟共濟", "望梅止渴", "破釜沉舟",
    "掩耳盜鈴", "埋頭苦幹", "身體力行", "大公無私"
  ];
  const idiomCorpus = idiomTexts.join("\n");
  const missingIdioms = requiredIdioms.filter(id => !idiomCorpus.includes(id));
  if (missingIdioms.length) {
    fail(`idiom.json 缺少成語覆蓋：${missingIdioms.join("、")}`);
  } else {
    pass("第二學期 12 個指定成語 100% 覆蓋");
  }

  pass(
    `題庫結構與索引驗證通過（詞語 ${counts.vocab}、語基 ${counts.grammar}、標點 ${counts.punctuation}、成語 ${counts.idiom}、錯別字 ${counts.typo}、閲讀 ${counts.reading}）`
  );
}

/* 3. 選擇題「鎖定 D 選項」洗牌單元測試 */
function checkMcqLockDRule() {
  const mcqFiles = [
    "data/questions/vocab.json",
    "data/questions/grammar.json",
    "data/questions/idiom.json"
  ];
  let lockedQuestionCount = 0;
  let totalShuffles = 0;

  for (const rel of mcqFiles) {
    const questions = readJson(rel);
    questions.forEach((q, idx) => {
      const lockedOpts = q.options.filter(opt => isLockedLastOption(opt));
      if (lockedOpts.length > 1) {
        fail(`${rel}[${idx}] 同時包含多個總結性鎖定選項：${lockedOpts.join("、")}`);
        return;
      }
      if (lockedOpts.length === 1) {
        lockedQuestionCount++;
        const expectedCorrectText = q.options[q.answer];
        for (let t = 0; t < 200; t++) {
          totalShuffles++;
          const shuffled = shuffleMcqOptions(q.options, q.answer);
          const lastIdx = shuffled.length - 1;
          if (!isLockedLastOption(shuffled[lastIdx].text)) {
            fail(`${rel}[${idx}] 第 ${t + 1} 次洗牌後，總結性選項未鎖定於 D 位（實際 D 為「${shuffled[lastIdx].text}」）`);
            return;
          }
          for (let k = 0; k < lastIdx; k++) {
            if (isLockedLastOption(shuffled[k].text)) {
              fail(`${rel}[${idx}] 洗牌後總結性選項意外出現在位置 ${k}`);
              return;
            }
          }
          const correctItem = shuffled.find(item => item.isCorrect);
          if (!correctItem || correctItem.text !== expectedCorrectText) {
            fail(`${rel}[${idx}] 洗牌後正確答案對應錯亂`);
            return;
          }
        }
      }
    });
  }

  // 額外測試所有規範關鍵字（含「沒有上述答案」、「以上皆非」、「以上皆是」）
  const syntheticCases = [
    { options: ["沒有使用上述手法", "舉例説明", "數字説明", "比較説明"], answer: 0 },
    { options: ["甲", "沒有上述答案", "乙", "丙"], answer: 2 },
    { options: ["甲", "乙", "以上皆非", "丙"], answer: 2 },
    { options: ["以上皆是", "甲", "乙", "丙"], answer: 0 }
  ];
  for (const tc of syntheticCases) {
    const expectedText = tc.options[tc.answer];
    for (let t = 0; t < 150; t++) {
      totalShuffles++;
      const shuffled = shuffleMcqOptions(tc.options, tc.answer);
      if (!isLockedLastOption(shuffled[3].text)) {
        fail(`合成測試洗牌後未鎖定於 D 位：${JSON.stringify(shuffled.map(x => x.text))}`);
        return;
      }
      const correct = shuffled.find(x => x.isCorrect);
      if (!correct || correct.text !== expectedText) {
        fail(`合成測試洗牌後正確答案遺失：${expectedText}`);
        return;
      }
    }
  }

  if (lockedQuestionCount === 0) {
    fail("題庫中未偵測到任何含鎖定 D 選項規則的題目");
  } else {
    pass(`選擇題鎖定 D 選項單元測試通過（涵蓋 ${lockedQuestionCount} 道真實題目＋4 組合成案例，共 ${totalShuffles} 次洗牌 0 次違規）`);
  }
}

/* 4. 商店、任務與 Three.js 模組驗證 */
function checkShopAndQuests() {
  const shop = readJson("data/shop.json");
  if (!Array.isArray(shop.outfits) || shop.outfits.length < 4) {
    fail("data/shop.json outfits 學院服飾數量不足（應 >= 4）");
  }
  if (!Array.isArray(shop.pets) || shop.pets.length < 2) {
    fail("data/shop.json pets 數量不足");
  } else {
    shop.pets.forEach(pet => {
      if (!Array.isArray(pet.evolutions) || pet.evolutions.length < 3) {
        fail(`神獸 ${pet.id} 應包含 3 階段進化設定（Lv.1 / Lv.3 / Lv.5）`);
      }
    });
    pass(
      `shop.json 驗證通過（服飾 ${(shop.outfits || []).length} 款、神獸 ${shop.pets.length} 隻含三階進化、文房寶器 ${shop.weapons.length} 件、精品 ${shop.gifts.length} 件）`
    );
  }

  const quests = readJson("data/quests.json");
  if (!Array.isArray(quests) || quests.length < 4) {
    fail("data/quests.json 應至少包含 2 個每日任務及 2 個每週挑戰");
  } else {
    pass(`quests.json 驗證通過（共 ${quests.length} 個每日／每週任務）`);
  }

  const threePath = path.join(ROOT, "vendor/three.module.min.js");
  if (!fs.existsSync(threePath) || fs.statSync(threePath).size < 200000) {
    fail("缺少本機 Three.js ES 模組：vendor/three.module.min.js");
  } else {
    pass(`本機 Three.js 模組驗證通過（${Math.round(fs.statSync(threePath).size / 1024)} KB）`);
  }
}

/* 4. 原圖資源完整性檢查 */
function checkImageAssets() {
  const requiredImages = [
    "assets/images/hero-avatar.jpg",
    "assets/images/pet-dragon.jpg",
    "assets/images/pet-fox.jpg"
  ];
  for (const rel of requiredImages) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) {
      fail(`缺少圖片資源：${rel}`);
      continue;
    }
    const buf = fs.readFileSync(full);
    if (buf.length < 10000) {
      fail(`圖片檔案過小，可能損毀：${rel} (${buf.length} bytes)`);
      continue;
    }
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
    if (!isJpeg) {
      fail(`圖片非標準 JPEG SOI/EOI 標頭：${rel}`);
    }
  }
  pass("3 張日系原圖資源（hero-avatar.jpg、pet-dragon.jpg、pet-fox.jpg）完整提取驗證通過");
}

/* 5. HTML 學生介面安全檢查（禁止自由文字輸入框） */
function checkHtmlSafety() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  // 移除教師模態窗與備份模態窗後，學生主畫面與 PIN 視窗不得出現任何 <input> 或 <textarea>
  const withoutTeacherAndBackup = html
    .replace(/<div class="modal-backdrop" id="teacherModal"[\s\S]*?<\/div>\s*<!-- MODAL 2/, "<!-- MODAL 2")
    .replace(/<div class="modal-backdrop" id="backupModal"[\s\S]*?<\/div>\s*<!-- MODAL 3/, "<!-- MODAL 3");

  if (/<input\b/i.test(withoutTeacherAndBackup) || /<textarea\b/i.test(withoutTeacherAndBackup)) {
    fail("index.html 學生介面偵測到未授權的 <input> 或 <textarea> 元素！");
  } else {
    pass("學生主畫面與 PIN 鍵盤安全檢查通過（零自由文字輸入框）");
  }
}

checkForbiddenCharacters();
checkQuestionBanks();
checkMcqLockDRule();
checkShopAndQuests();
checkImageAssets();
checkHtmlSafety();

console.log("=== 賜豪文學院 自動化驗證報告 ===");
for (const c of checks) {
  console.log(`✅ ${c}`);
}
if (errors.length) {
  console.error("\n❌ 發現以下錯誤：");
  for (const e of errors) {
    console.error(`  - ${e}`);
  }
  process.exit(1);
} else {
  console.log("\n🎉 所有自動化驗證項目 100% 通過！");
}
