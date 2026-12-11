/**
 * 賜豪文學院 — 選擇題選項洗牌規則（鎖定總結性選項於 D 位）
 * 凡選項文字包含「沒有使用上述手法」、「沒有上述答案」、「以上皆非」、「以上皆是」等總結性字眼，
 * 必須鎖定於最末位（4 選 1 時固定為 D 選項），僅隨機打亂其餘選項（A、B、C）。
 */

export const LOCKED_LAST_OPTION_PATTERNS = [
  "沒有使用上述手法",
  "沒有上述答案",
  "沒有使用上述",
  "以上皆非",
  "以上皆是",
  "沒有使用説明手法",
  "沒有使用襯托",
  "兩者都沒有"
];

/**
 * 判斷單一選項是否屬於必須鎖定在最末位（D 選項）的總結性選項
 */
export function isLockedLastOption(optionText) {
  const normalized = String(optionText ?? "").trim();
  return LOCKED_LAST_OPTION_PATTERNS.some(pattern => normalized.includes(pattern));
}

/**
 * Fisher-Yates 隨機洗牌（純函式，不修改原陣列）
 */
export function shuffleArray(arr, rng = Math.random) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * 對選擇題選項進行洗牌：
 * - 非總結性選項隨機打亂並置於前方（A、B、C）
 * - 總結性選項固定鎖定於最末位（D 選項）
 * - 正確答案旗標（isCorrect）隨對應選項同步保留
 */
export function shuffleMcqOptions(options, answerIndex, rng = Math.random) {
  const indexed = (options || []).map((text, idx) => ({
    text,
    isCorrect: idx === answerIndex,
    originalIndex: idx
  }));

  const movable = [];
  const locked = [];

  for (const item of indexed) {
    if (isLockedLastOption(item.text)) {
      locked.push(item);
    } else {
      movable.push(item);
    }
  }

  return [...shuffleArray(movable, rng), ...locked];
}
