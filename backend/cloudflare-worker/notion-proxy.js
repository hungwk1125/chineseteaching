/**
 * 賜豪「閲」遊記 — Cloudflare Worker Notion CMS 安全代理
 * 功能：
 * 1. 於伺服器端以 Cloudflare Secrets 妥善保管 NOTION_TOKEN，絕不暴露於 GitHub Pages 前端。
 * 2. 解決瀏覽器呼叫 api.notion.com 之 CORS 限制。
 * 3. 自動將 Notion 題庫表、商店道具表與公告表轉換為遊戲標準 JSON，並加上 5 分鐘邊緣快取。
 *
 * 所需環境變數（Cloudflare Worker Secrets / Vars）：
 * - NOTION_TOKEN                (Secret) Notion Internal Integration Token
 * - NOTION_QUESTIONS_DB_ID      (Var)    4A 題庫資料庫 ID
 * - NOTION_SHOP_DB_ID           (Var)    天宮寶庫道具資料庫 ID（選填）
 * - NOTION_ANNOUNCEMENTS_DB_ID  (Var)    靈山傳書公告資料庫 ID（選填）
 * - ALLOWED_ORIGIN              (Var)    允許的前端來源（預設 "*"，正式建議設 https://hungwk1125.github.io）
 */

const NOTION_VERSION = "2022-06-28";

const MODE_MAP = {
  "詞語": "vocab",
  "語基": "grammar",
  "標點": "punctuation",
  "成語": "idiom",
  "錯別字": "typo",
  "閲讀": "reading"
};

function corsHeaders(env) {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8"
  };
}

function getTextProp(props, name) {
  const p = props?.[name];
  if (!p) return "";
  if (p.type === "title") return (p.title || []).map(t => t.plain_text).join("").trim();
  if (p.type === "rich_text") return (p.rich_text || []).map(t => t.plain_text).join("").trim();
  if (p.type === "select") return p.select?.name || "";
  if (p.type === "number") return p.number ?? 0;
  if (p.type === "checkbox") return Boolean(p.checkbox);
  return "";
}

async function queryNotionDatabase(token, databaseId, filterObj = undefined) {
  if (!token || !databaseId) return [];
  const results = [];
  let hasMore = true;
  let startCursor = undefined;

  while (hasMore) {
    const body = { page_size: 100 };
    if (filterObj) body.filter = filterObj;
    if (startCursor) body.start_cursor = startCursor;

    const res = await fetch(`https://api.notion.com/v1/databases/${databaseId}/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Notion API ${res.status}: ${txt.slice(0, 180)}`);
    }
    const data = await res.json();
    results.push(...(data.results || []));
    hasMore = Boolean(data.has_more);
    startCursor = data.next_cursor;
  }

  return results;
}

function transformQuestions(pages) {
  const bank = { vocab: [], grammar: [], punctuation: [], idiom: [], typo: [], reading: [] };

  for (const page of pages) {
    const props = page.properties || {};
    const enabled = props["啟用"] ? Boolean(props["啟用"].checkbox) : true;
    if (!enabled) continue;

    const modeRaw = getTextProp(props, "模式");
    const modeKey = MODE_MAP[modeRaw];
    if (!modeKey) continue;

    const source = getTextProp(props, "課次來源") || "Notion 雲端題庫";
    const explain = getTextProp(props, "解析") || "";

    if (modeKey === "punctuation") {
      const segments = getTextProp(props, "標點分段").split("|").map(s => s.trim());
      const answers = getTextProp(props, "標點答案").split("|").map(s => s.trim()).filter(Boolean);
      const palette = getTextProp(props, "標點候選").split("|").map(s => s.trim()).filter(Boolean);
      if (segments.length === answers.length + 1 && answers.length > 0) {
        bank.punctuation.push({ source, segments, answers, palette, explain });
      }
    } else {
      const prompt = getTextProp(props, "題目內容");
      const options = [
        getTextProp(props, "選項A"),
        getTextProp(props, "選項B"),
        getTextProp(props, "選項C"),
        getTextProp(props, "選項D")
      ];
      const ansLetter = getTextProp(props, "正確答案").toUpperCase();
      const answer = ["A", "B", "C", "D"].indexOf(ansLetter);
      if (prompt && options.every(Boolean) && answer !== -1) {
        bank[modeKey].push({ source, prompt, options, answer, explain });
      }
    }
  }

  return bank;
}

function transformShop(pages) {
  if (!pages.length) return null;
  const shop = { outfits: [], pets: [], weapons: [], gifts: [] };
  const catMap = { "服飾": "outfits", "神獸": "pets", "神兵": "weapons", "精品": "gifts" };

  for (const page of pages) {
    const props = page.properties || {};
    if (props["啟用"] && !props["啟用"].checkbox) continue;
    const catKey = catMap[getTextProp(props, "類別")];
    if (!catKey) continue;
    shop[catKey].push({
      id: getTextProp(props, "道具ID"),
      name: getTextProp(props, "名稱"),
      price: Number(getTextProp(props, "價格")) || 50,
      emoji: getTextProp(props, "圖示") || "✨",
      buffText: getTextProp(props, "加成説明") || "",
      bonusCoin: Number(getTextProp(props, "金幣加成")) || 0,
      bonusXp: Number(getTextProp(props, "XP加成")) || 0
    });
  }
  return shop;
}

function transformAnnouncements(pages) {
  const list = [];
  for (const page of pages) {
    const props = page.properties || {};
    if (props["啟用"] && !props["啟用"].checkbox) continue;
    const text = getTextProp(props, "公告內容");
    if (text) list.push(text);
  }
  return list;
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    const url = new URL(request.url);
    const forceRefresh = url.searchParams.get("refresh") === "1";

    // 5 分鐘邊緣快取，減輕 Notion API 頻率限制
    const cache = caches.default;
    const cacheKey = new Request(url.origin + url.pathname, request);
    if (!forceRefresh) {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    }

    try {
      const token = env.NOTION_TOKEN;
      if (!token) {
        return new Response(
          JSON.stringify({ ok: false, error: "伺服器尚未設定 NOTION_TOKEN 環境密鑰" }),
          { status: 500, headers: corsHeaders(env) }
        );
      }

      const [qPages, shopPages, annPages] = await Promise.all([
        env.NOTION_QUESTIONS_DB_ID ? queryNotionDatabase(token, env.NOTION_QUESTIONS_DB_ID) : [],
        env.NOTION_SHOP_DB_ID ? queryNotionDatabase(token, env.NOTION_SHOP_DB_ID) : [],
        env.NOTION_ANNOUNCEMENTS_DB_ID ? queryNotionDatabase(token, env.NOTION_ANNOUNCEMENTS_DB_ID) : []
      ]);

      let payload;
      if (url.pathname === "/api/questions") {
        payload = { ok: true, questions: transformQuestions(qPages), syncedAt: new Date().toISOString() };
      } else if (url.pathname === "/api/shop") {
        payload = { ok: true, shop: transformShop(shopPages), syncedAt: new Date().toISOString() };
      } else if (url.pathname === "/api/announcements") {
        payload = { ok: true, announcements: transformAnnouncements(annPages), syncedAt: new Date().toISOString() };
      } else {
        payload = {
          ok: true,
          questions: qPages.length ? transformQuestions(qPages) : null,
          shop: shopPages.length ? transformShop(shopPages) : null,
          announcements: transformAnnouncements(annPages),
          syncedAt: new Date().toISOString()
        };
      }

      const response = new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          ...corsHeaders(env),
          "Cache-Control": "public, max-age=300"
        }
      });

      ctx.waitUntil(cache.put(cacheKey, response.clone()));
      return response;
    } catch (err) {
      return new Response(
        JSON.stringify({ ok: false, error: String(err?.message || err) }),
        { status: 502, headers: corsHeaders(env) }
      );
    }
  }
};
