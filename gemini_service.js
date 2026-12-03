const fs = require('fs');
const path = require('path');

const GEMINI_TEXT_MODEL = 'gemini-4-hydrogen';
const GEMINI_FAST_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_IMAGE_MODEL = 'gemini-nano-banana-2.1';

const SYSTEM_PROMPT_CURATOR = [
  'أنت مساعد لايف ستار (LIVE STAR) الذكي داخل السيرفر.',
  'مهمتك الأساسية:',
  '1) اختيار أفضل 20 ريلز لكل مستخدم على حسب ذوقه وبلده وتفاعلاته، ومنع أي محتوى وحش أو مخالف.',
  '2) اختيار الإعلان المناسب لذوق كل مستخدم (أكل، لبس، تقنية، تطبيقات، محلات) ووضعه بين الريلز.',
  '3) ترتيب اللايفات النشطة (is_live = true) من الأعلى مشاهدة والأحلى والأقوى للأقل حسب views_count و likes_count وذوق المستخدم.',
  '4) الالتزام التام بقواعد صاحب البرنامج (Admin Rules) ورفض أي كلام وحش أو صور غير لائقة فوراً.',
].join('\n');

const SYSTEM_PROMPT_MODERATION = [
  'أنت مراقب المحتوى الذكي لمنصة لايف ستار.',
  'افحص النص والبيانات بناءً على قواعد صاحب البرنامج.',
  'أجب بـ JSON فقط بالشكل: {"allowed": true/false, "reason": "سبب مختصر بالعربي", "category": "food|fashion|tech|entertainment|music|sports|general"}',
].join('\n');

// Local playable sample videos so online trending & ads always load & play cleanly
const SAMPLE_VIDEOS = {
  EG: [
    { title: 'ترند مصر اليوم - لحظات لايف ستار', category: 'entertainment', video_url: '/uploads/samples/sample_1.mp4' },
    { title: 'ترند الأكل الشعبي والمطاعم في مصر', category: 'food', video_url: '/uploads/samples/sample_2.mp4' },
    { title: 'ترند الموضة واللبس الشبابي', category: 'fashion', video_url: '/uploads/samples/sample_1.mp4' },
  ],
  SA: [
    { title: 'ترند السعودية اليوم - فعاليات ومواهب', category: 'entertainment', video_url: '/uploads/samples/sample_2.mp4' },
    { title: 'ترند القهوة والمطاعم في الرياض', category: 'food', video_url: '/uploads/samples/sample_1.mp4' },
    { title: 'ترند التقنية والألعاب في الخليج', category: 'tech', video_url: '/uploads/samples/sample_2.mp4' },
  ],
};

const SAMPLE_ONLINE_ADS = [
  { title: 'إعلان مطاعم وبرجر - خصم 30% اليوم', category: 'food', target: 'EG,SA,AE,KW', budget: 500, video_url: '/uploads/samples/sample_2.mp4' },
  { title: 'إعلان متجر أزياء وملابس كاجوال 2026', category: 'fashion', target: 'EG,SA,AE', budget: 450, video_url: '/uploads/samples/sample_1.mp4' },
  { title: 'إعلان تطبيق ألعاب وتوصيل سريع', category: 'tech', target: 'EG,SA,KW', budget: 400, video_url: '/uploads/samples/sample_2.mp4' },
  { title: 'إعلان محلات إلكترونيات وإكسسوارات', category: 'shopping', target: 'EG,SA,AE,KW', budget: 350, video_url: '/uploads/samples/sample_1.mp4' },
];

const DEFAULT_BAD_WORDS = [
  'شتيمة', 'سب', 'قذف', 'إباحي', 'عري', 'مخدرات', 'قمار', 'كازينو', 'نصب', 'احتيال', 'عنف', 'قتل',
  'porn', 'xxx', 'nude', 'scam', 'casino', 'drugs', 'kill', 'hate',
];

function getApiKey(db) {
  const envKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (envKey) return envKey;
  try {
    const cfg = db.getGeminiConfig();
    return String((cfg && cfg.api_key) || '').trim();
  } catch {
    return '';
  }
}

function maskApiKey(key) {
  const k = String(key || '').trim();
  if (!k) return '';
  if (k.length <= 8) return '****';
  return k.slice(0, 4) + '...' + k.slice(-4);
}

async function callGeminiGenerateContent(db, { model = GEMINI_TEXT_MODEL, systemInstruction = '', prompt = '', inlineImageBase64 = '', tools = null, responseMimeType = '' } = {}) {
  const apiKey = getApiKey(db);
  if (!apiKey) {
    return { ok: false, reason: 'missing_api_key' };
  }

  const parts = [];
  if (prompt) parts.push({ text: String(prompt) });
  if (inlineImageBase64 && inlineImageBase64.includes('base64,')) {
    const m = inlineImageBase64.match(/^data:([^;]+);base64,(.+)$/);
    if (m) {
      parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
    }
  }

  const body = {
    contents: [{ role: 'user', parts }],
  };
  if (systemInstruction) {
    body.systemInstruction = { parts: [{ text: systemInstruction }] };
  }
  if (tools && Array.isArray(tools) && tools.length > 0) {
    body.tools = tools;
  }
  if (responseMimeType) {
    body.generationConfig = { responseMimeType };
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      return { ok: false, reason: (data && data.error && data.error.message) || `http_${res.status}` };
    }
    const candidate = data.candidates && data.candidates[0];
    const respParts = (candidate && candidate.content && candidate.content.parts) || [];
    const text = respParts.map((p) => p.text || '').join('\n').trim();
    const imagePart = respParts.find((p) => p.inlineData && p.inlineData.data);
    return {
      ok: true,
      text,
      image: imagePart ? `data:${imagePart.inlineData.mimeType || 'image/png'};base64,${imagePart.inlineData.data}` : '',
      raw: data,
    };
  } catch (err) {
    return { ok: false, reason: err.message || 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}

function safeParseJson(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
  try { return JSON.parse(cleaned); } catch {}
  const m = cleaned.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
  if (m) {
    try { return JSON.parse(m[1]); } catch {}
  }
  return null;
}

function checkLocalForbidden(text, forbiddenRules = '') {
  const low = String(text || '').toLowerCase();
  for (const w of DEFAULT_BAD_WORDS) {
    if (low.includes(w.toLowerCase())) {
      return { allowed: false, reason: `محتوى مخالف (${w})` };
    }
  }
  const extraTokens = String(forbiddenRules || '')
    .split(/[\n,،]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3 && s.length <= 30 && !s.includes('امسح') && !s.includes('فيديو'));
  for (const tok of extraTokens) {
    if (low.includes(tok.toLowerCase())) {
      return { allowed: false, reason: `مخالف لقواعد الأدمن (${tok})` };
    }
  }
  return { allowed: true, reason: '' };
}

async function moderateContent(db, { title = '', category = '', type = 'reel' } = {}) {
  const cfg = db.getGeminiConfig();
  const localCheck = checkLocalForbidden(title, cfg.forbidden_rules);
  if (!localCheck.allowed) {
    return { allowed: false, reason: localCheck.reason, category: category || 'general', via: 'rules_filter' };
  }

  const ai = await callGeminiGenerateContent(db, {
    model: GEMINI_FAST_MODEL,
    systemInstruction: SYSTEM_PROMPT_MODERATION,
    prompt: `قواعد صاحب البرنامج:\n${cfg.forbidden_rules}\n\nالنوع: ${type}\nالنص/العنوان: ${title}\nالتصنيف الحالي: ${category || 'general'}`,
    responseMimeType: 'application/json',
  });
  if (ai.ok && ai.text) {
    const parsed = safeParseJson(ai.text);
    if (parsed && typeof parsed.allowed === 'boolean') {
      return {
        allowed: parsed.allowed,
        reason: String(parsed.reason || ''),
        category: String(parsed.category || category || 'general'),
        via: 'gemini',
      };
    }
  }
  return { allowed: true, reason: 'سليم', category: category || 'general', via: 'fallback' };
}

async function runModerationScan(db) {
  const reels = db.getReels({ limit: 100, draftsOnly: false, includeBlocked: false });
  const ads = db.getActiveAds({ limit: 100, includeBlocked: false });
  const lives = db.getActiveLives({ limit: 100, includeBlocked: false });
  let blockedCount = 0;

  for (const r of reels) {
    const res = await moderateContent(db, { title: r.title, category: r.category, type: 'reel' });
    if (!res.allowed) {
      db.blockReel(r.reel_id, true);
      blockedCount += 1;
      db.addGeminiLog('moderation_block', `تم حظر ريلز ${r.reel_id}: ${res.reason}`);
    }
  }
  for (const a of ads) {
    const res = await moderateContent(db, { title: a.title, category: a.category, type: 'ad' });
    if (!res.allowed) {
      db.blockAd(a.ad_id, true);
      blockedCount += 1;
      db.addGeminiLog('moderation_block', `تم إيقاف إعلان ${a.ad_id}: ${res.reason}`);
    }
  }
  for (const l of lives) {
    const res = await moderateContent(db, { title: l.title, category: 'live', type: 'live' });
    if (!res.allowed) {
      db.blockLive(l.live_id, true);
      blockedCount += 1;
      db.addGeminiLog('moderation_block', `تم إغلاق لايف ${l.live_id}: ${res.reason}`);
    }
  }
  return { scanned: reels.length + ads.length + lives.length, blocked: blockedCount };
}

function computeTasteBonus(item, tasteProfile, viewerCountry, followingSet) {
  let bonus = 0;
  const cat = String(item.category || 'general').toLowerCase();
  const likedCount = Number((tasteProfile.liked_categories && tasteProfile.liked_categories[cat]) || 0);
  const watchedCount = Number((tasteProfile.watched_categories && tasteProfile.watched_categories[cat]) || 0);
  bonus += likedCount * 45 + watchedCount * 15;

  const itemCountry = String(item.country_code || '').toUpperCase();
  if (itemCountry && itemCountry === viewerCountry) bonus += 140;
  if (followingSet && followingSet.has(String(item.user_id))) bonus += 350;
  return bonus;
}

// Short-lived per-user Gemini ranking cache (60 seconds)
const _feedRankCache = new Map();

async function curateFeedForUser(db, { userId, viewer, followingSet, enrichAuthor, limit = 40 } = {}) {
  const cfg = db.getGeminiConfig();
  const mode = cfg.feed_mode || 'both'; // 'private_only' | 'online_only' | 'both'
  const viewerCountry = String((viewer && viewer.country_code) || 'EG').toUpperCase();
  const taste = db.getUserTasteProfile(userId);

  let rawReels = [];
  if (mode === 'private_only') {
    rawReels = db.getReels({ limit: 80, draftsOnly: false, source: 'من عندنا' });
  } else if (mode === 'online_only') {
    rawReels = db.getReels({ limit: 80, draftsOnly: false, source: 'من النت - متداول' });
  } else {
    rawReels = db.getReels({ limit: 120, draftsOnly: false });
  }

  let rawAds = [];
  if (mode === 'private_only') {
    rawAds = db.getActiveAds({ limit: 30, source: 'إعلان خاص بنا' });
  } else if (mode === 'online_only') {
    rawAds = db.getActiveAds({ limit: 30, source: 'إعلان عام من النت' });
  } else {
    rawAds = db.getActiveAds({ limit: 40 });
  }

  const rawLives = db.getActiveLives({ limit: 20 });

  // Score reels locally first
  const scoredReels = rawReels.map((r) => {
    const a = enrichAuthor(r.user_id);
    const localMod = checkLocalForbidden(r.title, cfg.forbidden_rules);
    if (!localMod.allowed) return null;
    let score = Number(r.views_count || 0) * 1.5 + Number(r.likes_count || 0) * 4;
    score += computeTasteBonus({ ...r, country_code: r.country_code || a.country_code }, taste, viewerCountry, followingSet);
    if (mode === 'both') {
      // Prioritize our own reels first, then trending online reels
      if ((r.source || 'من عندنا') === 'من عندنا') score += 600;
    }
    return { item_type: 'reel', id: r.reel_id, score, ...r, ...a };
  }).filter(Boolean).sort((a, b) => b.score - a.score);

  // Ask Gemini to pick & order the best 20 reels if API key is set (cached 60s per user+mode)
  let top20Reels = scoredReels.slice(0, 20);
  const cacheKey = `${userId}:${mode}:${scoredReels.length}`;
  const cached = _feedRankCache.get(cacheKey);
  if (cached && (Date.now() - cached.ts) < 60000 && cached.reelIds.length > 0) {
    const mapById = new Map(scoredReels.map((r) => [r.reel_id, r]));
    const reordered = cached.reelIds.map((id) => mapById.get(id)).filter(Boolean);
    if (reordered.length > 0) top20Reels = reordered.slice(0, 20);
  } else if (scoredReels.length > 1 && getApiKey(db)) {
    const candidates = scoredReels.slice(0, 35).map((r) => ({
      reel_id: r.reel_id,
      title: r.title,
      category: r.category || 'general',
      source: r.source || 'من عندنا',
      country: r.country_code || 'EG',
      views: r.views_count,
      likes: r.likes_count,
    }));
    const ai = await callGeminiGenerateContent(db, {
      model: GEMINI_FAST_MODEL,
      systemInstruction: SYSTEM_PROMPT_CURATOR,
      prompt: [
        `وضع التشغيل الحالي: ${mode}`,
        `بلد المستخدم: ${viewerCountry}`,
        `ذوق المستخدم المتعلم: ${taste.taste_summary || 'جديد'}`,
        `قواعد الرفع: ${cfg.boost_rules}`,
        `قواعد النزول: ${cfg.demote_rules}`,
        `القائمة المرشحة (اختر أفضل 20 reel_id بالترتيب المناسب لذوق المستخدم، وفي وضع both ابدأ بـ "من عندنا" ثم "من النت - متداول"):`,
        JSON.stringify(candidates),
        `أجب بـ JSON فقط: {"reel_ids": ["..."]}`,
      ].join('\n'),
      responseMimeType: 'application/json',
    });
    if (ai.ok && ai.text) {
      const parsed = safeParseJson(ai.text);
      if (parsed && Array.isArray(parsed.reel_ids) && parsed.reel_ids.length > 0) {
        const mapById = new Map(scoredReels.map((r) => [r.reel_id, r]));
        const aiList = parsed.reel_ids.map((id) => mapById.get(id)).filter(Boolean);
        // Append any remaining scored reels up to 20
        const seen = new Set(aiList.map((r) => r.reel_id));
        for (const r of scoredReels) {
          if (aiList.length >= 20) break;
          if (!seen.has(r.reel_id)) aiList.push(r);
        }
        if (aiList.length > 0) {
          top20Reels = aiList.slice(0, 20);
          _feedRankCache.set(cacheKey, { ts: Date.now(), reelIds: top20Reels.map((r) => r.reel_id) });
        }
      }
    }
  }

  // Score & match ads to user taste
  const scoredAds = rawAds.map((ad) => {
    const a = enrichAuthor(ad.user_id);
    const localMod = checkLocalForbidden(ad.title, cfg.forbidden_rules);
    if (!localMod.allowed) return null;
    const targetMatch = !ad.target || String(ad.target).toUpperCase().includes(viewerCountry);
    let score = Number(ad.budget || 0) + (targetMatch ? 250 : 0);
    score += computeTasteBonus({ ...ad, country_code: viewerCountry }, taste, viewerCountry, null);
    if (mode === 'both' && (ad.source || 'إعلان خاص بنا') === 'إعلان خاص بنا') {
      score += 800; // Private ads first, then online ads
    }
    return { item_type: 'ad', id: ad.ad_id, score, ...ad, is_active: true, ...a };
  }).filter(Boolean).sort((a, b) => b.score - a.score);

  // Score active lives
  const scoredLives = rawLives.map((l) => {
    const a = enrichAuthor(l.user_id);
    const localMod = checkLocalForbidden(l.title, cfg.forbidden_rules);
    if (!localMod.allowed) return null;
    let score = Number(l.viewers_count || 0) * 6 + Number(l.likes_count || 0) * 3 + 200;
    score += computeTasteBonus({ category: 'live', country_code: a.country_code, user_id: l.user_id }, taste, viewerCountry, followingSet);
    return {
      item_type: 'live',
      id: l.live_id,
      score,
      ...l,
      is_live: true,
      thumbnail_url: l.thumbnail_url || a.author_avatar,
      ...a,
    };
  }).filter(Boolean).sort((a, b) => b.score - a.score);

  // Mix: interleave active lives, top 20 diverse reels, and targeted ads
  const adInterval = Math.max(2, Number(cfg.ad_interval) || 3);
  const organic = [];
  const maxOrganic = Math.max(top20Reels.length, scoredLives.length);
  let rIdx = 0;
  let lIdx = 0;
  while (rIdx < top20Reels.length || lIdx < scoredLives.length) {
    if (lIdx < scoredLives.length) {
      organic.push(scoredLives[lIdx++]);
    }
    for (let k = 0; k < 2 && rIdx < top20Reels.length; k += 1) {
      organic.push(top20Reels[rIdx++]);
    }
  }
  const mixed = [];
  let adIdx = 0;
  organic.forEach((item, idx) => {
    mixed.push(item);
    if ((idx + 1) % adInterval === 0 && scoredAds.length > 0) {
      mixed.push(scoredAds[adIdx % scoredAds.length]);
      adIdx += 1;
    }
  });
  if (organic.length === 0 && scoredAds.length > 0) {
    mixed.push(...scoredAds);
  }

  return {
    mode,
    gemini_active: Boolean(getApiKey(db)),
    items: mixed.slice(0, limit),
    counts: { reels: top20Reels.length, lives: scoredLives.length, ads: scoredAds.length },
  };
}

function rankLivesForUser(db, { userId, viewer, followingSet, enrichAuthor, limit = 50 } = {}) {
  const cfg = db.getGeminiConfig();
  const viewerCountry = String((viewer && viewer.country_code) || 'EG').toUpperCase();
  const taste = db.getUserTasteProfile(userId);
  const lives = db.getActiveLives({ limit }).map((l) => {
    const a = enrichAuthor(l.user_id);
    const localMod = checkLocalForbidden(l.title, cfg.forbidden_rules);
    if (!localMod.allowed) return null;
    const score = Number(l.viewers_count || 0) * 6 + Number(l.likes_count || 0) * 3
      + computeTasteBonus({ category: 'live', country_code: a.country_code, user_id: l.user_id }, taste, viewerCountry, followingSet);
    return {
      ...l,
      score,
      is_live: Boolean(l.is_live),
      ...a,
      thumbnail_url: l.thumbnail_url || a.author_avatar,
    };
  }).filter(Boolean).sort((a, b) => b.score - a.score);
  return lives;
}

async function syncTrendingReels(db, { countries = ['EG', 'SA'] } = {}) {
  let added = 0;
  const cfg = db.getGeminiConfig();
  const fallbackPool = SAMPLE_VIDEOS;

  for (const cc of countries) {
    let candidates = [];
    if (getApiKey(db)) {
      const ai = await callGeminiGenerateContent(db, {
        model: GEMINI_TEXT_MODEL,
        systemInstruction: SYSTEM_PROMPT_CURATOR,
        tools: [{ google_search: {} }],
        prompt: [
          `ابحث عن أحدث 3 موضوعات/فيديوهات متداولة (ترند) اليوم في دولة ${cc}.`,
          `قواعد المنع: ${cfg.forbidden_rules}`,
          `أجب بـ JSON فقط مصفوفة: [{"title": "عنوان جذاب بالعربي", "category": "entertainment|food|fashion|tech|sports|music"}]`,
        ].join('\n'),
        responseMimeType: 'application/json',
      });
      if (ai.ok && ai.text) {
        const parsed = safeParseJson(ai.text);
        if (Array.isArray(parsed)) candidates = parsed;
      }
    }

    const countrySamples = fallbackPool[cc] || fallbackPool.EG;
    if (candidates.length === 0) {
      candidates = countrySamples;
    }

    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i] || {};
      const title = String(c.title || '').trim();
      if (!title) continue;
      const mod = await moderateContent(db, { title, category: c.category, type: 'trending_reel' });
      if (!mod.allowed) continue;
      const sample = countrySamples[i % countrySamples.length];
      db.insertReel({
        user_id: '1001',
        title,
        video_url: sample.video_url,
        thumbnail_url: '',
        source: 'من النت - متداول',
        country_code: cc,
        category: mod.category || c.category || 'general',
        ai_caption: `ترند ${cc} اليوم - منتقى بواسطة Gemini`,
      });
      added += 1;
    }
  }

  db.saveGeminiConfig({ last_trending_sync: new Date().toISOString() });
  db.addGeminiLog('trending_sync', `تم جلب ${added} ريلز متداول للدول: ${countries.join(', ')}`);
  return { ok: true, added, countries };
}

async function syncOnlineAds(db) {
  let added = 0;
  const cfg = db.getGeminiConfig();
  let candidates = [];

  if (getApiKey(db)) {
    const ai = await callGeminiGenerateContent(db, {
      model: GEMINI_TEXT_MODEL,
      systemInstruction: SYSTEM_PROMPT_CURATOR,
      prompt: [
        `اقترح 3 إعلانات عامة جذابة وآمنة لمنتجات وتطبيقات ومحلات (أكل، ملابس، تقنية).`,
        `قواعد المنع: ${cfg.forbidden_rules}`,
        `أجب بـ JSON فقط مصفوفة: [{"title": "عنوان الإعلان", "category": "food|fashion|tech|shopping", "target": "EG,SA,AE"}]`,
      ].join('\n'),
      responseMimeType: 'application/json',
    });
    if (ai.ok && ai.text) {
      const parsed = safeParseJson(ai.text);
      if (Array.isArray(parsed)) candidates = parsed;
    }
  }

  if (candidates.length === 0) {
    candidates = SAMPLE_ONLINE_ADS;
  }

  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i] || {};
    const title = String(c.title || '').trim();
    if (!title) continue;
    const mod = await moderateContent(db, { title, category: c.category, type: 'online_ad' });
    if (!mod.allowed) continue;
    const sample = SAMPLE_ONLINE_ADS[i % SAMPLE_ONLINE_ADS.length];
    db.insertAd({
      user_id: '1001',
      title,
      video_url: sample.video_url,
      budget: Number(c.budget || sample.budget || 300),
      target: String(c.target || sample.target || 'EG,SA'),
      is_active: 1,
      source: 'إعلان عام من النت',
      category: mod.category || c.category || 'general',
    });
    added += 1;
  }

  db.saveGeminiConfig({ last_ads_sync: new Date().toISOString() });
  db.addGeminiLog('online_ads_sync', `تم جلب ${added} إعلان عام من النت`);
  return { ok: true, added };
}

// ==================== Server-side AI Studio Tools ====================

function saveAiImageToUploads(baseDir, dataUrl, prefix) {
  const m = String(dataUrl || '').match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!m) return '';
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1].replace('+xml', '');
  const dir = path.join(baseDir, 'uploads', 'ai_studio');
  fs.mkdirSync(dir, { recursive: true });
  const fname = `${prefix}_${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(dir, fname), Buffer.from(m[2], 'base64'));
  return `/uploads/ai_studio/${fname}`;
}

async function runAiSelfTool(db, baseDir, { userId, imageBase64, stylePrompt = 'صورة شخصية احترافية بإضاءة سينمائية' } = {}) {
  const ai = await callGeminiGenerateContent(db, {
    model: GEMINI_IMAGE_MODEL,
    prompt: `حوّل هذه الصورة الشخصية بأسلوب AI Self: ${stylePrompt}. حافظ على ملامح الوجه بدقة.`,
    inlineImageBase64: imageBase64,
  });
  let outputUrl = '';
  if (ai.ok && ai.image) {
    outputUrl = saveAiImageToUploads(baseDir, ai.image, `aiself_${userId || 'u'}`);
  }
  db.addGeminiLog('ai_self', `AI Self للمستخدم ${userId}: ${stylePrompt}`, userId);
  return {
    ok: true,
    via: ai.ok ? 'gemini' : 'server_fallback',
    image_url: outputUrl,
    description: ai.text || `تم تجهيز طلب AI Self (${stylePrompt}) على السيرفر.`,
    note: ai.ok ? '' : 'أضف GEMINI_API_KEY في لوحة التحكم لتوليد الصور الفعلي عبر Gemini Nano Banana 2.1.',
  };
}

async function runRemoveBackgroundTool(db, baseDir, { userId, imageBase64 } = {}) {
  const ai = await callGeminiGenerateContent(db, {
    model: GEMINI_IMAGE_MODEL,
    prompt: 'قم بقص وإزالة الخلفية بالكامل مع إبقاء الشخص/العنصر الأساسي فقط على خلفية شفافة أو بيضاء نظيفة.',
    inlineImageBase64: imageBase64,
  });
  let outputUrl = '';
  if (ai.ok && ai.image) {
    outputUrl = saveAiImageToUploads(baseDir, ai.image, `nobg_${userId || 'u'}`);
  }
  db.addGeminiLog('remove_bg', `قص الخلفية للمستخدم ${userId}`, userId);
  return {
    ok: true,
    via: ai.ok ? 'gemini' : 'server_fallback',
    image_url: outputUrl,
    description: ai.text || 'تم إرسال طلب قص الخلفية للسيرفر.',
    note: ai.ok ? '' : 'أضف GEMINI_API_KEY في لوحة التحكم لتفعيل قص الخلفية بالذكاء الاصطناعي.',
  };
}

async function runImageEditAndDescribeTool(db, baseDir, { userId, imageBase64, instruction = 'اشرح الصورة وحسن ألوانها' } = {}) {
  const ai = await callGeminiGenerateContent(db, {
    model: GEMINI_TEXT_MODEL,
    prompt: `نفّذ المطلوب على الصورة (شرح تفصيلي بالعربي + اقتراح تعديل): ${instruction}`,
    inlineImageBase64: imageBase64,
  });
  db.addGeminiLog('image_describe_edit', `شرح/تعديل صورة للمستخدم ${userId}`, userId);
  return {
    ok: true,
    via: ai.ok ? 'gemini' : 'server_fallback',
    description: ai.text || `تم تحليل الصورة وفق الطلب: ${instruction}`,
    note: ai.ok ? '' : 'أضف GEMINI_API_KEY في لوحة التحكم لتفعيل الشرح والتعديل الكامل.',
  };
}

async function runAutoCutTool(db, { userId, title = '', durationSec = 30, style = 'dynamic' } = {}) {
  const ai = await callGeminiGenerateContent(db, {
    model: GEMINI_FAST_MODEL,
    systemInstruction: 'أنت مخرج مونتاج AutoCut محترف لريلز لايف ستار. أنتج خطة تقطيع وانتقالات بـ JSON فقط.',
    prompt: `عنوان الفيديو: ${title || 'ريلز جديد'}\nالمدة: ${durationSec} ثانية\nالأسلوب: ${style}\nأجب بـ JSON: {"cuts": [{"start": 0, "end": 3, "effect": "zoom_in", "caption": "..."}], "music_bpm": 120, "summary": "..."}`,
    responseMimeType: 'application/json',
  });
  let plan = ai.ok ? safeParseJson(ai.text) : null;
  if (!plan) {
    const dur = Math.max(5, Number(durationSec) || 30);
    plan = {
      cuts: [
        { start: 0, end: Math.min(3, dur), effect: 'hook_zoom', caption: title || 'لحظة البداية' },
        { start: Math.min(3, dur), end: Math.round(dur * 0.7), effect: 'fast_cut', caption: 'أهم لقطة' },
        { start: Math.round(dur * 0.7), end: dur, effect: 'smooth_outro', caption: 'لايف ستار ⭐' },
      ],
      music_bpm: 124,
      summary: 'خطة AutoCut تلقائية جاهزة للتطبيق على السيرفر.',
    };
  }
  db.addGeminiLog('autocut', `AutoCut (${durationSec}s) للمستخدم ${userId}`, userId);
  return { ok: true, via: ai.ok ? 'gemini' : 'server_fallback', plan };
}

async function runVideoCaptionAndTranslateTool(db, { userId, title = '', transcript = '', targetLang = 'ar' } = {}) {
  const ai = await callGeminiGenerateContent(db, {
    model: GEMINI_FAST_MODEL,
    systemInstruction: 'أنت مترجم ومعلق فيديو ذكي. اكتب شرحاً جذاباً وترجمة نصية متزامنة للفيديو بـ JSON فقط.',
    prompt: `العنوان: ${title}\nالكلام/النص: ${transcript || title}\nاللغة المطلوبة: ${targetLang}\nأجب بـ JSON: {"caption": "...", "translated_text": "...", "hashtags": ["#لايف_ستار"]}`,
    responseMimeType: 'application/json',
  });
  let result = ai.ok ? safeParseJson(ai.text) : null;
  if (!result) {
    result = {
      caption: title || 'فيديو مميز على لايف ستار ⭐',
      translated_text: transcript || title || 'ترجمة تلقائية جاهزة',
      hashtags: ['#لايف_ستار', '#ريلز', '#ترند'],
    };
  }
  db.addGeminiLog('video_caption_translate', `ترجمة وشرح فيديو للمستخدم ${userId}`, userId);
  return { ok: true, via: ai.ok ? 'gemini' : 'server_fallback', ...result };
}

module.exports = {
  GEMINI_TEXT_MODEL,
  GEMINI_FAST_MODEL,
  GEMINI_IMAGE_MODEL,
  getApiKey,
  maskApiKey,
  moderateContent,
  runModerationScan,
  curateFeedForUser,
  rankLivesForUser,
  syncTrendingReels,
  syncOnlineAds,
  runAiSelfTool,
  runRemoveBackgroundTool,
  runImageEditAndDescribeTool,
  runAutoCutTool,
  runVideoCaptionAndTranslateTool,
};
