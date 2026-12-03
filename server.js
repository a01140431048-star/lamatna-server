const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const PORT = process.env.PORT || 3000;
const BASE_DIR = __dirname;
const DATA_FILE = path.join(BASE_DIR, 'data.json');
const db = require('./db');
const geminiService = require('./gemini_service');
const roomSys = require('./room_system_api');
const createRoomsDb = require('./rooms_db');
const createUsersDb = require('./users_db');
const userStorage = require('./user_storage');
const { createOwnerApiHandler } = require('./owner_api');
let _ownerApiHandler = null;
const parseDbRow = (row) => {
  if (!row || !row.data) return null;
  try { return JSON.parse(row.data); } catch { return null; }
};
const roomsDb = createRoomsDb(db.db, parseDbRow);
const usersDb = createUsersDb(db.db, parseDbRow);
for (const dirName of ['users', 'rooms', 'bank']) {
  fs.mkdirSync(path.join(BASE_DIR, dirName), { recursive: true });
}
db.seedFromDataJsonIfEmpty(DATA_FILE);
console.log('[DB] Opened db.js, rooms_db.js, users_db.js (database.db)');
const FALLBACK_ASSETS_DIR = 'H:\\الرئيسيه';
const FAMILY_UPLOADS_DIR = path.join(BASE_DIR, 'uploads', 'families');
const USER_UPLOADS_DIR = path.join(BASE_DIR, 'uploads', 'users');
const ROOM_UPLOADS_DIR = path.join(BASE_DIR, 'uploads', 'rooms');

const PEAK_TIERS = [
  { level: 1, exp: 4 },
  { level: 2, exp: 16000 },
  { level: 3, exp: 64000 },
  { level: 4, exp: 304000 },
  { level: 5, exp: 1408000 },
  { level: 6, exp: 6544000 },
  { level: 7, exp: 18472000 },
  { level: 8, exp: 55996000 },
  { level: 9, exp: 167698000 },
  { level: 10, exp: 321280000 },
  { level: 11, exp: 503240000 },
  { level: 12, exp: 722224000 },
  { level: 13, exp: 1021072000 },
  { level: 14, exp: 2079008000 },
  { level: 15, exp: 4079008000 },
  { level: 16, exp: 8742264000 },
];

function calculatePeakLevel(exp) {
  const numExp = Math.max(0, Number(exp) || 0);
  let lvl = 1;
  for (let i = PEAK_TIERS.length - 1; i >= 0; i--) {
    if (numExp >= PEAK_TIERS[i].exp) {
      lvl = PEAK_TIERS[i].level;
      break;
    }
  }
  return lvl;
}

function getUserPeakLevel(u) {
  if (!u || typeof u !== 'object') return 0;
  return Math.max(0, Math.min(16, Number(u.peak_level ?? u.vip_level ?? u.vip ?? 0) || 0));
}

function applyPeakProgress(user, addedExp) {
  const add = Math.max(0, Math.floor(Number(addedExp) || 0));
  const oldLevel = getUserPeakLevel(user);
  const currentExp = Math.max(Number(user.peak_exp ?? user.vip_exp ?? 0) || 0, PEAK_TIERS[oldLevel - 1]?.exp || 0);
  const newExp = currentExp + add;
  const calcLevel = calculatePeakLevel(newExp);
  const newLevel = Math.max(oldLevel, calcLevel);

  user.peak_exp = newExp;
  user.vip_exp = newExp;
  user.peak_level = newLevel;
  user.vip_level = newLevel;
  user.vip = newLevel;
  user.vip_points = Math.max(0, Number(user.vip_points || 0)) + Math.floor(add / 200);
  user.version = Number(user.version || 0) + 1;
  user.updated_at = new Date().toISOString();

  return { upgraded: newLevel > oldLevel, oldLevel, newLevel, peak_exp: newExp };
}

function withAvatarVersion(url, ver) {
  const raw = String(url || '').trim();
  if (!raw) return 'icons/default_avatar.jpg';
  if (raw.startsWith('data:')) return raw;
  const clean = raw.replace(/([?&])v=\d+(&|$)/, (_, sep, tail) => (tail ? sep : '')).replace(/[?&]$/, '');
  const sep = clean.includes('?') ? '&' : '?';
  return `${clean}${sep}v=${ver || Date.now()}`;
}

function saveUserAvatarFile(userId, avatarInput) {
  return userStorage.saveUserProfileImage(userId, avatarInput, 'profile_pic');
}

function saveRoomCoverFile(roomId, imageInput) {
  const raw = String(imageInput || '').trim();
  if (!raw) return 'icons/rooms.png';
  const match = raw.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
  if (!match) return withAvatarVersion(raw, Date.now());
  try {
    fs.mkdirSync(ROOM_UPLOADS_DIR, { recursive: true });
    const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    const ts = Date.now();
    const fname = `room_${roomId}_${ts}.${ext}`;
    fs.writeFileSync(path.join(ROOM_UPLOADS_DIR, fname), Buffer.from(match[2], 'base64'));
    return `/uploads/rooms/${fname}?v=${ts}`;
  } catch (e) {
    return 'icons/rooms.png';
  }
}

function saveFamilyAvatarFile(familyId, avatarInput) {
  const raw = String(avatarInput || '').trim();
  if (!raw) return 'icons/default_avatar.jpg';
  const match = raw.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
  if (!match) return raw;
  try {
    fs.mkdirSync(FAMILY_UPLOADS_DIR, { recursive: true });
    const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    const fname = `family_${familyId}_${Date.now()}.${ext}`;
    const outPath = path.join(FAMILY_UPLOADS_DIR, fname);
    fs.writeFileSync(outPath, Buffer.from(match[2], 'base64'));
    return `/uploads/families/${fname}`;
  } catch (e) {
    return 'icons/default_avatar.jpg';
  }
}
const AGORA_APP_ID = process.env.AGORA_APP_ID || 'b8281a67ffc64fbc817aa3766e21bef4';
const AGORA_APP_CERTIFICATE = process.env.AGORA_APP_CERTIFICATE || '9d9460e82e9f44e3954ede1ddc4478c1';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123456';
const ADMIN_TOKEN = crypto.createHash('sha256').update('voice_chat_admin_' + ADMIN_PASSWORD).digest('hex');

const REALTIME_CLIENTS = new Set();
const REALTIME_EVENT_LOG = [];
let REALTIME_SEQ = 0;

function emitRealtimeEvent(eventName, payload = {}) {
  REALTIME_SEQ += 1;
  const evt = {
    id: REALTIME_SEQ,
    event: eventName,
    data: payload,
    ts: new Date().toISOString(),
  };
  REALTIME_EVENT_LOG.push(evt);
  if (REALTIME_EVENT_LOG.length > 200) REALTIME_EVENT_LOG.shift();
  const msg = `id: ${evt.id}\nevent: ${eventName}\ndata: ${JSON.stringify(evt)}\n\n`;
  for (const client of REALTIME_CLIENTS) {
    try {
      client.write(msg);
    } catch (e) {
      REALTIME_CLIENTS.delete(client);
    }
  }
}

function isUserBannedNow(u) {
  if (!u) return { banned: false };
  if (u.permanent_ban) return { banned: true, reason: 'تم حظر حسابك نهائياً (حظر دائم) من الإدارة', until: null };
  if (u.phone_ban) return { banned: true, reason: 'تم حظر جهازك/حسابك من الإدارة', until: null };
  if (u.temp_ban_until && String(u.temp_ban_until) > new Date().toISOString()) {
    return { banned: true, reason: `أنت محظور مؤقتاً حتى ${String(u.temp_ban_until).slice(0, 19).replace('T', ' ')}`, until: u.temp_ban_until };
  }
  return { banned: false };
}

function isAdminAuthorized(req) {
  const hdrPass = String(req.headers['x-admin-password'] || '').trim();
  const hdrTok = String(req.headers['x-admin-token'] || '').trim();
  return hdrPass === ADMIN_PASSWORD || hdrTok === ADMIN_TOKEN;
}

const COUNTRIES_CATALOG = [
  // الدول العربية
  { id: 1, code: 'EG', country_code: 'EG', name: 'مصر', country_name: 'مصر', flag: '🇪🇬' },
  { id: 2, code: 'SA', country_code: 'SA', name: 'السعودية', country_name: 'السعودية', flag: '🇸🇦' },
  { id: 3, code: 'IQ', country_code: 'IQ', name: 'العراق', country_name: 'العراق', flag: '🇮🇶' },
  { id: 4, code: 'AE', country_code: 'AE', name: 'الإمارات', country_name: 'الإمارات', flag: '🇦🇪' },
  { id: 5, code: 'KW', country_code: 'KW', name: 'الكويت', country_name: 'الكويت', flag: '🇰🇼' },
  { id: 6, code: 'BH', country_code: 'BH', name: 'البحرين', country_name: 'البحرين', flag: '🇧🇭' },
  { id: 7, code: 'QA', country_code: 'QA', name: 'قطر', country_name: 'قطر', flag: '🇶🇦' },
  { id: 8, code: 'OM', country_code: 'OM', name: 'عمان', country_name: 'عمان', flag: '🇴🇲' },
  { id: 9, code: 'JO', country_code: 'JO', name: 'الأردن', country_name: 'الأردن', flag: '🇯🇴' },
  { id: 10, code: 'LB', country_code: 'LB', name: 'لبنان', country_name: 'لبنان', flag: '🇱🇧' },
  { id: 11, code: 'SY', country_code: 'SY', name: 'سوريا', country_name: 'سوريا', flag: '🇸🇾' },
  { id: 12, code: 'YE', country_code: 'YE', name: 'اليمن', country_name: 'اليمن', flag: '🇾🇪' },
  { id: 13, code: 'MA', country_code: 'MA', name: 'المغرب', country_name: 'المغرب', flag: '🇲🇦' },
  { id: 14, code: 'DZ', country_code: 'DZ', name: 'الجزائر', country_name: 'الجزائر', flag: '🇩🇿' },
  { id: 15, code: 'TN', country_code: 'TN', name: 'تونس', country_name: 'تونس', flag: '🇹🇳' },
  { id: 16, code: 'SD', country_code: 'SD', name: 'السودان', country_name: 'السودان', flag: '🇸🇩' },
  { id: 17, code: 'LY', country_code: 'LY', name: 'ليبيا', country_name: 'ليبيا', flag: '🇱🇾' },
  { id: 18, code: 'PS', country_code: 'PS', name: 'فلسطين', country_name: 'فلسطين', flag: '🇵🇸' },
  { id: 19, code: 'MR', country_code: 'MR', name: 'موريتانيا', country_name: 'موريتانيا', flag: '🇲🇷' },
  { id: 20, code: 'SO', country_code: 'SO', name: 'الصومال', country_name: 'الصومال', flag: '🇸🇴' },
  { id: 21, code: 'DJ', country_code: 'DJ', name: 'جيبوتي', country_name: 'جيبوتي', flag: '🇩🇯' },
  { id: 22, code: 'KM', country_code: 'KM', name: 'جزر القمر', country_name: 'جزر القمر', flag: '🇰🇲' },
  // الدول الأوروبية
  { id: 23, code: 'GB', country_code: 'GB', name: 'بريطانيا', country_name: 'بريطانيا', flag: '🇬🇧' },
  { id: 24, code: 'FR', country_code: 'FR', name: 'فرنسا', country_name: 'فرنسا', flag: '🇫🇷' },
  { id: 25, code: 'DE', country_code: 'DE', name: 'ألمانيا', country_name: 'ألمانيا', flag: '🇩🇪' },
  { id: 26, code: 'IT', country_code: 'IT', name: 'إيطاليا', country_name: 'إيطاليا', flag: '🇮🇹' },
  { id: 27, code: 'ES', country_code: 'ES', name: 'إسبانيا', country_name: 'إسبانيا', flag: '🇪🇸' },
  { id: 28, code: 'PT', country_code: 'PT', name: 'البرتغال', country_name: 'البرتغال', flag: '🇵🇹' },
  { id: 29, code: 'NL', country_code: 'NL', name: 'هولندا', country_name: 'هولندا', flag: '🇳🇱' },
  { id: 30, code: 'BE', country_code: 'BE', name: 'بلجيكا', country_name: 'بلجيكا', flag: '🇧🇪' },
  { id: 31, code: 'CH', country_code: 'CH', name: 'سويسرا', country_name: 'سويسرا', flag: '🇨🇭' },
  { id: 32, code: 'AT', country_code: 'AT', name: 'النمسا', country_name: 'النمسا', flag: '🇦🇹' },
  { id: 33, code: 'SE', country_code: 'SE', name: 'السويد', country_name: 'السويد', flag: '🇸🇪' },
  { id: 34, code: 'NO', country_code: 'NO', name: 'النرويج', country_name: 'النرويج', flag: '🇳🇴' },
  { id: 35, code: 'DK', country_code: 'DK', name: 'الدنمارك', country_name: 'الدنمارك', flag: '🇩🇰' },
  { id: 36, code: 'FI', country_code: 'FI', name: 'فنلندا', country_name: 'فنلندا', flag: '🇫🇮' },
  { id: 37, code: 'IE', country_code: 'IE', name: 'أيرلندا', country_name: 'أيرلندا', flag: '🇮🇪' },
  { id: 38, code: 'PL', country_code: 'PL', name: 'بولندا', country_name: 'بولندا', flag: '🇵🇱' },
  { id: 39, code: 'GR', country_code: 'GR', name: 'اليونان', country_name: 'اليونان', flag: '🇬🇷' },
  { id: 40, code: 'CZ', country_code: 'CZ', name: 'التشيك', country_name: 'التشيك', flag: '🇨🇿' },
  { id: 41, code: 'HU', country_code: 'HU', name: 'المجر', country_name: 'المجر', flag: '🇭🇺' },
  { id: 42, code: 'RO', country_code: 'RO', name: 'رومانيا', country_name: 'رومانيا', flag: '🇷🇴' },
  { id: 43, code: 'BG', country_code: 'BG', name: 'بلغاريا', country_name: 'بلغاريا', flag: '🇧🇬' },
  { id: 44, code: 'HR', country_code: 'HR', name: 'كرواتيا', country_name: 'كرواتيا', flag: '🇭🇷' },
  { id: 45, code: 'RS', country_code: 'RS', name: 'صربيا', country_name: 'صربيا', flag: '🇷🇸' },
  { id: 46, code: 'UA', country_code: 'UA', name: 'أوكرانيا', country_name: 'أوكرانيا', flag: '🇺🇦' },
  { id: 47, code: 'RU', country_code: 'RU', name: 'روسيا', country_name: 'روسيا', flag: '🇷🇺' },
  { id: 48, code: 'TR', country_code: 'TR', name: 'تركيا', country_name: 'تركيا', flag: '🇹🇷' },
  { id: 49, code: 'SK', country_code: 'SK', name: 'سلوفاكيا', country_name: 'سلوفاكيا', flag: '🇸🇰' },
  { id: 50, code: 'SI', country_code: 'SI', name: 'سلوفينيا', country_name: 'سلوفينيا', flag: '🇸🇮' },
  { id: 51, code: 'BA', country_code: 'BA', name: 'البوسنة والهرسك', country_name: 'البوسنة والهرسك', flag: '🇧🇦' },
  { id: 52, code: 'AL', country_code: 'AL', name: 'ألبانيا', country_name: 'ألبانيا', flag: '🇦🇱' },
  { id: 53, code: 'MK', country_code: 'MK', name: 'مقدونيا الشمالية', country_name: 'مقدونيا الشمالية', flag: '🇲🇰' },
  { id: 54, code: 'ME', country_code: 'ME', name: 'الجبل الأسود', country_name: 'الجبل الأسود', flag: '🇲🇪' },
  { id: 55, code: 'CY', country_code: 'CY', name: 'قبرص', country_name: 'قبرص', flag: '🇨🇾' },
  { id: 56, code: 'MT', country_code: 'MT', name: 'مالطا', country_name: 'مالطا', flag: '🇲🇹' },
  { id: 57, code: 'LU', country_code: 'LU', name: 'لوكسمبورغ', country_name: 'لوكسمبورغ', flag: '🇱🇺' },
  { id: 58, code: 'IS', country_code: 'IS', name: 'أيسلندا', country_name: 'أيسلندا', flag: '🇮🇸' },
  { id: 59, code: 'EE', country_code: 'EE', name: 'إستونيا', country_name: 'إستونيا', flag: '🇪🇪' },
  { id: 60, code: 'LV', country_code: 'LV', name: 'لاتفيا', country_name: 'لاتفيا', flag: '🇱🇻' },
  { id: 61, code: 'LT', country_code: 'LT', name: 'ليتوانيا', country_name: 'ليتوانيا', flag: '🇱🇹' },
  { id: 62, code: 'BY', country_code: 'BY', name: 'بيلاروسيا', country_name: 'بيلاروسيا', flag: '🇧🇾' },
  { id: 63, code: 'MD', country_code: 'MD', name: 'مولدوفا', country_name: 'مولدوفا', flag: '🇲🇩' },
];

function resolveCountry(codeOrIdOrName, countriesList = COUNTRIES_CATALOG) {
  const raw = String(codeOrIdOrName ?? '').trim();
  if (!raw) return null;
  const upper = raw.toUpperCase();
  return countriesList.find(
    (c) =>
      String(c.id) === raw ||
      String(c.code || c.country_code).toUpperCase() === upper ||
      c.country_name === raw ||
      c.name === raw
  ) || null;
}

function packUint16(v) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(Number(v) & 0xffff, 0);
  return b;
}
function packUint32(v) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(Number(v) >>> 0, 0);
  return b;
}
function packString(val) {
  const buf = Buffer.isBuffer(val) ? val : Buffer.from(String(val), 'utf8');
  return Buffer.concat([packUint16(buf.length), buf]);
}
function packMapUint32(obj) {
  const keys = Object.keys(obj).map(Number).sort((a, b) => a - b);
  const parts = [packUint16(keys.length)];
  for (const k of keys) {
    parts.push(packUint16(k), packUint32(obj[k]));
  }
  return Buffer.concat(parts);
}
function buildAgoraRtcToken(appId, appCert, channelName, uid, expireSeconds = 86400) {
  const issueTs = Math.floor(Date.now() / 1000);
  const salt = crypto.randomInt(1, 99999999);
  const uidStr = (uid === 0 || uid === '0' || uid === '' || uid == null) ? '' : String(uid);
  const privileges = { 1: expireSeconds, 2: expireSeconds, 3: expireSeconds, 4: expireSeconds };
  const serviceRtc = Buffer.concat([
    packUint16(1),
    packMapUint32(privileges),
    packString(channelName),
    packString(uidStr),
  ]);
  const content = Buffer.concat([
    packString(appId),
    packUint32(issueTs),
    packUint32(expireSeconds),
    packUint32(salt),
    packUint16(1),
    serviceRtc,
  ]);
  const certBuf = Buffer.from(appCert, 'utf8');
  let signing = crypto.createHmac('sha256', certBuf).update(packUint32(issueTs)).digest();
  signing = crypto.createHmac('sha256', signing).update(packUint32(salt)).digest();
  const signature = crypto.createHmac('sha256', signing).update(content).digest();
  const packed = Buffer.concat([packString(signature), content]);
  return '007' + zlib.deflateSync(packed).toString('base64');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

const DEFAULT_GAMES = [
  { id: 'ludo', name: 'لعبة لودو (Ludo)', enabled: true },
  { id: 'dice', name: 'لعبة النرد (Dice)', enabled: true },
  { id: 'truth_or_dare', name: 'صراحة أم تحدي', enabled: false },
];

const DEFAULT_SEATING_RULES = [
  {
    rule_id: 1,
    rule_key: 'rule_single_seat_per_user_strictly',
    rule_title: 'شرط مقعد واحد فقط لكل مستخدم في الغرفة (شامل صاحب الحساب والمسؤولين)',
    rule_text: 'لكل مستخدم مقعد صوتي واحد فقط في الغرفة بشكل قاطع، وعند انتقال المستخدم إلى مقعد آخر يتم إخلاء مقعده السابق تلقائياً.',
    condition_code: 'STRICT_SINGLE_SEAT_PER_USER_RULE',
    target_scope: 'all_users_including_owner_and_admins',
    is_enforced: 1,
    sort_order: 1,
  },
  {
    rule_id: 2,
    rule_key: 'rule_mic_leave_transitions_to_audience',
    rule_title: 'شرط انتقال تارك المقعد للجمهور بدون مايك وضوابط عودته أو خروجه',
    rule_text: 'عند ترك المقعد الصوتي ينتقل المستخدم تلقائياً إلى قائمة الجمهور بدون مايك.',
    condition_code: 'TRANSITION_TO_AUDIENCE_ON_MIC_LEAVE',
    target_scope: 'room_owner_and_all_seated_users',
    is_enforced: 1,
    sort_order: 2,
  },
];

function readData() {
  let raw = {};
  try {
    if (fs.existsSync(DATA_FILE)) {
      raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    }
  } catch (err) {
    console.error('Error reading data.json:', err.message);
  }

  const countries = Array.isArray(raw.countries) && raw.countries.length > 0
    ? raw.countries.slice()
    : COUNTRIES_CATALOG.map((c) => ({ ...c }));
  const existingCodes = new Set(countries.map((c) => String(c.code || c.country_code || '').toUpperCase()));
  let nextCountryId = countries.reduce((m, c) => Math.max(m, Number(c.id || 0)), 0);
  for (const cat of COUNTRIES_CATALOG) {
    const code = String(cat.code).toUpperCase();
    if (!existingCodes.has(code)) {
      nextCountryId += 1;
      countries.push({ ...cat, id: nextCountryId });
      existingCodes.add(code);
    }
  }

  const dbRooms = db.getRooms();
  const rooms = (dbRooms.length > 0 ? dbRooms : (Array.isArray(raw.rooms) ? raw.rooms : [])).map((r) => {
    const c = resolveCountry(r.country_id ?? r.country_code ?? r.country_name, countries) || countries[0];
    return {
      ...r,
      id: String(r.id || r.room_id),
      room_id: String(r.room_id || r.id),
      country_id: c.id,
      country_code: c.code,
      country_name: c.name,
      country_flag: c.flag,
    };
  });

  const dbUsers = db.getUsers();
  const users = (dbUsers.length > 0 ? dbUsers : (Array.isArray(raw.users) ? raw.users : [])).map((u) => {
    const c = resolveCountry(u.country_id ?? u.country_code ?? u.country_name, countries) || countries[0];
    return {
      ...u,
      id: String(u.id || u.user_id),
      country_id: c.id,
      country_code: c.code,
      country_name: c.name,
      country_flag: c.flag,
    };
  });

  const dbFamilies = db.getFamilies();
  const families = (dbFamilies.length > 0 ? dbFamilies : (Array.isArray(raw.families) ? raw.families : [])).map((f) => {
    const c = resolveCountry(f.country_id ?? f.country_code ?? f.country_name, countries) || countries[0];
    return {
      ...f,
      country_id: c.id,
      country_code: c.code,
      country_name: c.name,
      country_flag: c.flag,
    };
  });

  return {
    countries,
    gifts: Array.isArray(raw.gifts) ? raw.gifts : [],
    frames: Array.isArray(raw.frames) ? raw.frames : [],
    mics: Array.isArray(raw.mics) ? raw.mics : [],
    cameras: Array.isArray(raw.cameras) ? raw.cameras : [],
    users,
    games: Array.isArray(raw.games) ? raw.games : [],
    room_seating_rules: Array.isArray(raw.room_seating_rules) && raw.room_seating_rules.length > 0
      ? raw.room_seating_rules
      : DEFAULT_SEATING_RULES,
    rooms,
    room_mic_seats: Array.isArray(raw.room_mic_seats) ? raw.room_mic_seats : [],
    room_chat: Array.isArray(raw.room_chat) ? raw.room_chat : [],
    room_moderation_logs: Array.isArray(raw.room_moderation_logs) ? raw.room_moderation_logs : [],
    room_members: Array.isArray(raw.room_members) ? raw.room_members : [],
    room_bans: Array.isArray(raw.room_bans) ? raw.room_bans : [],
    room_kicks: Array.isArray(raw.room_kicks) ? raw.room_kicks : [],
    room_mutes: Array.isArray(raw.room_mutes) ? raw.room_mutes : [],
    checkins: Array.isArray(raw.checkins) ? raw.checkins : [],
    private_rooms: Array.isArray(raw.private_rooms) ? raw.private_rooms : [],
    room_settings: Array.isArray(raw.room_settings) ? raw.room_settings : [],
    followed_rooms: Array.isArray(raw.followed_rooms) ? raw.followed_rooms : [],
    recent_room_visits: Array.isArray(raw.recent_room_visits) ? raw.recent_room_visits : [],
    families,
    family_members: Array.isArray(raw.family_members) ? raw.family_members : [],
    family_messages: Array.isArray(raw.family_messages) ? raw.family_messages : [],
    family_banned_members: Array.isArray(raw.family_banned_members) ? raw.family_banned_members : [],
    user_reports: Array.isArray(raw.user_reports) ? raw.user_reports : [],
    user_blocks: Array.isArray(raw.user_blocks) ? raw.user_blocks : [],
    room_roles: Array.isArray(raw.room_roles) ? raw.room_roles : [],
    gift_transactions: Array.isArray(raw.gift_transactions) ? raw.gift_transactions : [],
    room_pk_challenges: Array.isArray(raw.room_pk_challenges) ? raw.room_pk_challenges : [],
  };
}

function writeData(data) {
  db.syncCollectionsToDb(data);
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(body);
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const MAX_SIZE = 25 * 1024 * 1024;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_SIZE) {
        reject(new Error('حجم البيانات كبير جداً'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('تنسيق JSON غير صالح'));
      }
    });

    req.on('error', reject);
  });
}

function saveUploadedImage(base64Data, originalName, targetSubdir) {
  const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/.exec(base64Data || '');
  if (!match) return null;

  let ext = match[1].toLowerCase();
  if (ext === 'jpeg') ext = 'jpg';
  if (ext === 'svg+xml') ext = 'svg';

  const safeBase = (originalName || 'item')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 30) || 'item';

  const fileName = `${safeBase}_${Date.now()}.${ext}`;
  const targetDir = path.join(BASE_DIR, targetSubdir);

  if (fs.existsSync(targetDir)) {
    const fullPath = path.join(targetDir, fileName);
    fs.writeFileSync(fullPath, Buffer.from(match[2], 'base64'));
    return `${targetSubdir.replace(/\\/g, '/')}/${fileName}`;
  }

  return base64Data;
}

function saveEmojiImage(base64Data, preferredName) {
  const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/.exec(base64Data || '');
  if (!match) return null;
  let ext = match[1].toLowerCase();
  if (ext === 'jpeg') ext = 'jpg';
  if (ext === 'svg+xml') ext = 'svg';
  const safeBase = String(preferredName || 'gift')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || `gift_${Date.now()}`;
  const emojisDir = path.join(BASE_DIR, 'emojis');
  fs.mkdirSync(emojisDir, { recursive: true });
  let fileName = `${safeBase}.${ext}`;
  if (fs.existsSync(path.join(emojisDir, fileName))) {
    fileName = `${safeBase}_${Date.now()}.${ext}`;
  }
  fs.writeFileSync(path.join(emojisDir, fileName), Buffer.from(match[2], 'base64'));
  return fileName;
}

function saveGiftMediaFile(base64Data, preferredName, targetSubdir, defaultExt) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(base64Data || '');
  if (!match) return null;
  const mime = String(match[1] || '').toLowerCase();
  let ext = defaultExt || 'bin';
  if (mime.includes('mp4')) ext = 'mp4';
  else if (mime.includes('png')) ext = 'png';
  else if (preferredName && preferredName.includes('.')) {
    ext = preferredName.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || ext;
  }
  const safeBase = String(preferredName || 'gift')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || `gift_${Date.now()}`;
  const targetDir = path.join(BASE_DIR, targetSubdir);
  fs.mkdirSync(targetDir, { recursive: true });
  let fileName = `${safeBase}.${ext}`;
  if (fs.existsSync(path.join(targetDir, fileName))) {
    fileName = `${safeBase}_${Date.now()}.${ext}`;
  }
  fs.writeFileSync(path.join(targetDir, fileName), Buffer.from(match[2], 'base64'));
  return fileName;
}

function resolveGiftMediaUrl(fileName) {
  const fn = String(fileName || '').trim();
  if (!fn) return '';
  const low = fn.toLowerCase();
  if (low.endsWith('.svga')) return `/gifts/svga/${fn}`;
  if (low.endsWith('.mp4')) return `/gifts/mp4_alpha/${fn}`;
  return `/gifts/png/${fn}`;
}

function normalizeGiftRoomType(raw) {
  const s = String(raw || 'all').trim().toLowerCase();
  if (!s || s === 'all') return 'all';
  const mapped = s.split(',').map((p) => {
    const t = p.trim();
    if (t === 'normal_only') return 'normal';
    if (t === 'star_only') return 'star';
    return t;
  }).filter((t) => ['normal', 'agency', 'star', 'all'].includes(t));
  if (!mapped.length || mapped.includes('all')) return 'all';
  return Array.from(new Set(mapped)).join(',');
}

function handleCatalogRequest(req, res, pathname, collectionKey, uploadSubdir) {
  const prefix = `/api/${collectionKey}`;
  const id = pathname.length > prefix.length ? decodeURIComponent(pathname.slice(prefix.length + 1)) : null;

  if (req.method === 'GET' && !id) {
    const reqUrl = new URL(req.url, `http://localhost:${PORT}`);
    const reqRoomType = String(reqUrl.searchParams.get('room_type') || '').trim().toLowerCase();
    const qimmaParam = reqUrl.searchParams.get('qimma');
    const qimmaVal = qimmaParam !== null && qimmaParam !== '' ? Number(qimmaParam) : null;

    const data = readData();
    let list = (data[collectionKey] || []).filter((x) => !x.hidden);

    if (collectionKey === 'gifts') {
      list = list.map((g) => {
        const fn = g.file_name || path.basename(g.file || g.image || '');
        const mediaUrl = resolveGiftMediaUrl(fn);
        const rt = normalizeGiftRoomType(g.room_type);
        const pNorm = Number(g.price_normal ?? g.price ?? 0);
        const pAgency = Number(g.price_agency ?? pNorm);
        const pStar = Number(g.price_star ?? pNorm);
        const effectivePrice = reqRoomType === 'agency' ? pAgency : (reqRoomType === 'star' ? pStar : pNorm);
        const ext = path.extname(fn).toLowerCase().replace('.', '') || 'png';
        return {
          ...g,
          file_name: fn,
          ext,
          file: mediaUrl,
          image: mediaUrl,
          room_type: rt,
          price_normal: pNorm,
          price_agency: pAgency,
          price_star: pStar,
          price: effectivePrice,
          qimma_from: Number(g.qimma_from ?? 1),
          qimma_to: Number(g.qimma_to ?? 15),
        };
      }).filter((g) => {
        // 1) تحقق وجود الملف الفعلي في gifts/png أو gifts/svga أو gifts/mp4_alpha
        const diskPath = path.join(BASE_DIR, String(g.file || '').replace(/^\/+/, ''));
        if (!g.file_name || !fs.existsSync(diskPath)) return false;
        // 2) شرط نوع الغرفة
        if (reqRoomType && g.room_type !== 'all') {
          const allowed = g.room_type.split(',').map((s) => s.trim());
          if (!allowed.includes(reqRoomType)) return false;
        }
        // 3) شرط القمة
        if (qimmaVal !== null && Number.isFinite(qimmaVal)) {
          if (qimmaVal < g.qimma_from || qimmaVal > g.qimma_to) return false;
        }
        return true;
      });
    }

    return sendJson(res, 200, { ok: true, count: list.length, items: list, [collectionKey]: list });
  }

  if (req.method === 'POST' && !id) {
    return parseBody(req).then((body) => {
      const name = String(body.name || '').trim();
      const price = Number(body.price);
      if (!name) return sendJson(res, 400, { error: 'يرجى إدخال الاسم' });
      if (!Number.isFinite(price) || price < 0) return sendJson(res, 400, { error: 'يرجى إدخال سعر صحيح' });

      let filePath = String(body.file || '').trim();
      if (body.imageBase64) {
        const saved = saveUploadedImage(body.imageBase64, body.imageName || name, uploadSubdir);
        if (saved) filePath = saved;
      }

      const data = readData();
      const item = {
        id: `${collectionKey.slice(0, -1)}_${crypto.randomBytes(4).toString('hex')}`,
        name,
        price,
        file: filePath,
      };
      data[collectionKey].push(item);
      writeData(data);
      return sendJson(res, 201, { item, data });
    }).catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (req.method === 'PUT' && id) {
    return parseBody(req).then((body) => {
      const data = readData();
      const item = data[collectionKey].find((x) => x.id === id);
      if (!item) return sendJson(res, 404, { error: 'العنصر غير موجود' });

      if (body.price !== undefined) {
        const price = Number(body.price);
        if (!Number.isFinite(price) || price < 0) return sendJson(res, 400, { error: 'السعر غير صحيح' });
        item.price = price;
      }
      if (body.name !== undefined && String(body.name).trim()) {
        item.name = String(body.name).trim();
      }

      writeData(data);
      return sendJson(res, 200, { item, data });
    }).catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (req.method === 'DELETE' && id) {
    const data = readData();
    const index = data[collectionKey].findIndex((x) => x.id === id);
    if (index === -1) return sendJson(res, 404, { error: 'العنصر غير موجود' });

    data[collectionKey].splice(index, 1);
    writeData(data);
    return sendJson(res, 200, { ok: true, data });
  }

  return sendJson(res, 405, { error: 'العملية غير مدعومة' });
}

/* ============================================================================
   أوامر الغرف والمايكات (البرمجة بدون بيانات تجريبية)
   ============================================================================ */

function getRoomId(reqUrl, body = {}, pathname = '') {
  const fromPath = pathname.match(/\/api\/room\/([^/]+)\//);
  if (fromPath && !['settings', 'moderation', 'mic', 'roles', 'gift', 'pk', 'member'].includes(fromPath[1])) {
    return decodeURIComponent(fromPath[1]);
  }
  const qId = reqUrl.searchParams.get('room_id');
  if (qId) return String(qId);
  if (body && body.room_id !== undefined && body.room_id !== null) return String(body.room_id);
  return '';
}

function logModeration(data, roomId, operatorId, targetUserId, actionType, reason = '') {
  data.room_moderation_logs.push({
    log_id: data.room_moderation_logs.length + 1,
    room_id: String(roomId),
    operator_id: String(operatorId || '1001'),
    target_user_id: String(targetUserId || ''),
    action_type: actionType,
    reason: String(reason || ''),
    created_at: new Date().toISOString(),
  });
}

function clearUserMicSeat(data, roomId, userId) {
  const rid = String(roomId);
  const uid = String(userId);
  data.room_mic_seats.forEach((seat) => {
    if (String(seat.room_id) === rid && String(seat.user_id) === uid) {
      seat.user_id = null;
      seat.name = null;
      seat.user_name = null;
      seat.avatar = null;
      seat.is_online = 0;
    }
  });
}

function touchMemberActivity(data, roomId, userId) {
  const rid = String(roomId);
  const uid = String(userId);
  if (!rid || !uid) return;
  const nowMs = Date.now();
  db.touchRoomMemberActivity(rid, uid);
  const member = data.room_members.find((m) => String(m.room_id) === rid && String(m.user_id) === uid);
  if (member) member.last_activity = nowMs;
}

function syncUserAvatarEverywhere(data, userId, avatarUrl, userName = null) {
  const uid = String(userId);
  const av = avatarUrl ? String(avatarUrl) : null;
  const uname = userName ? String(userName).trim() : null;
  const touchedRooms = new Set();
  data.room_members.forEach((m) => {
    if (String(m.user_id) === uid) {
      if (av) m.avatar = av;
      if (uname) { m.name = uname; m.user_name = uname; }
      touchedRooms.add(String(m.room_id));
    }
  });
  data.room_mic_seats.forEach((s) => {
    if (String(s.user_id) === uid) {
      if (av) s.avatar = av;
      if (uname) s.user_name = uname;
      touchedRooms.add(String(s.room_id));
    }
  });
  if (av) db.updateRoomMemberAvatar(uid, av);
  for (const rid of touchedRooms) {
    emitRealtimeEvent('room_members_updated', { room_id: rid, online_count: db.getRoomMembersCount(rid) });
  }
}

function removeUserFromRoomAndMic(data, roomId, userId) {
  const rid = String(roomId);
  const uid = String(userId);
  data.room_members = data.room_members.filter((m) => !(String(m.room_id) === rid && String(m.user_id) === uid));
  clearUserMicSeat(data, rid, uid);
  const room = data.rooms.find((r) => String(r.room_id) === rid);
  if (room) {
    room.online_count = data.room_members.filter((m) => String(m.room_id) === rid).length;
  }
}

function ensureRoomSeats(data, roomId, micCount) {
  const rid = String(roomId);
  const count = Math.max(1, Number(micCount) || 8);
  for (let i = 1; i <= count; i += 1) {
    const exists = data.room_mic_seats.find((s) => String(s.room_id) === rid && Number(s.seat_index) === i);
    if (!exists) {
      data.room_mic_seats.push({
        room_id: rid,
        seat_index: i,
        user_id: null,
        name: null,
        avatar: null,
        is_muted: 0,
        is_locked: 0,
        is_online: 0,
      });
    }
  }
}

function isBanned(data, roomId, userId) {
  return data.room_bans.find((b) => String(b.room_id) === String(roomId) && String(b.user_id) === String(userId));
}

function isKicked(data, roomId, userId) {
  const now = Date.now();
  return data.room_kicks.find(
    (k) => String(k.room_id) === String(roomId)
      && String(k.user_id) === String(userId)
      && (!k.expires_at || new Date(k.expires_at).getTime() > now)
  );
}

function isMuted(data, roomId, userId) {
  return data.room_mutes.find(
    (m) => String(m.room_id) === String(roomId) && String(m.user_id) === String(userId) && m.is_muted
  );
}

function handleRoomRoutes(req, res, reqUrl, pathname) {
  // قواعد الجلوس
  if ((pathname === '/api/room/seating-rules' || pathname === '/api/room/seating_rules') && req.method === 'GET') {
    const data = readData();
    const rules = data.room_seating_rules
      .filter((r) => Number(r.is_enforced) === 1)
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    return sendJson(res, 200, { ok: true, rules });
  }

  // التحقق من غرفة المستخدم الخاصة + إرجاع العدد والأعضاء من جدول room_members في database.db
  if ((pathname === '/api/rooms/my-room' || pathname === '/api/room/my-room') && req.method === 'GET') {
    const uid = String(reqUrl.searchParams.get('uid') || reqUrl.searchParams.get('user_id') || '1001').trim();
    const qRid = String(reqUrl.searchParams.get('room_id') || '').trim();
    const data = readData();
    const room = qRid
      ? (data.rooms.find((r) => String(r.room_id) === qRid) || null)
      : (data.rooms.find((r) => String(r.owner_id) === uid) || null);
    if (room) {
      const liveOnline = db.getRoomMembersCount(room.room_id);
      const dbMembers = db.getRoomMembers(room.room_id).map((m) => {
        const u = data.users.find((x) => String(x.id) === String(m.user_id) || String(x.user_id) === String(m.user_id));
        const clean = (v) => (v && !/^\?+(\s+\?+)*$/.test(String(v).trim())) ? String(v).trim() : '';
        const name = clean(u && u.name) || clean(m.userName) || `مستخدم ${m.user_id}`;
        const avatar = (u && u.avatar) || m.avatar || 'icons/default_avatar.jpg';
        return {
          room_id: m.room_id,
          user_id: m.user_id,
          userName: name,
          user_name: name,
          userAvatar: avatar,
          avatar,
          role: m.role,
          seat_index: Number(m.seat_index || 0),
          joined_at: m.joined_at,
        };
      });
      return sendJson(res, 200, {
        ok: true,
        has_room: true,
        online_count: liveOnline,
        members: dbMembers,
        room: { ...room, online_count: liveOnline },
      });
    }
    return sendJson(res, 200, { ok: true, has_room: false, online_count: 0, members: [], room: null });
  }

  // البحث الديناميكي عن الغرف بالاسم أو الكود من قاعدة البيانات
  if ((pathname === '/api/rooms/search' || pathname === '/api/room/search') && req.method === 'GET') {
    const qParam = String(reqUrl.searchParams.get('q') || '').trim();
    const countryParam = String(reqUrl.searchParams.get('country') || '').trim().toUpperCase();
    const limitParam = Math.max(1, Math.min(100, Number(reqUrl.searchParams.get('limit') || 30) || 30));

    let countries = COUNTRIES_CATALOG;
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        if (Array.isArray(raw.countries) && raw.countries.length > 0) countries = raw.countries;
      }
    } catch {}

    let rooms = db.searchRooms(qParam, { country: countryParam, limit: limitParam }).map((r) => {
      const c = resolveCountry(r.country_id ?? r.country_code ?? r.country_name, countries) || countries[0];
      const liveCount = db.getRoomMembersCount(r.room_id || r.id);
      return {
        ...r,
        id: String(r.id || r.room_id),
        room_id: String(r.room_id || r.id),
        online_count: Math.max(Number(r.online_count || 0), Number(liveCount || 0)),
        country_id: c.id,
        country_code: c.code,
        country_name: c.name,
        country_flag: c.flag,
      };
    });

    return sendJson(res, 200, { ok: true, query: qParam, count: rooms.length, rooms });
  }

  // قائمة الغرف (مع فلتر الدولة والبحث)
  if ((pathname === '/api/rooms' || pathname === '/api/rooms/list') && req.method === 'GET') {
    const data = readData();
    const countryParam = String(reqUrl.searchParams.get('country') || '').trim().toUpperCase();
    const qParam = String(reqUrl.searchParams.get('q') || '').trim().toLowerCase();
    let rooms = [...data.rooms];
    if (countryParam && countryParam !== 'ALL') {
      rooms = rooms.filter((r) => String(r.country_code || '').toUpperCase() === countryParam);
    }
    if (qParam) {
      rooms = rooms.filter((r) =>
        String(r.title || r.room_name || '').toLowerCase().includes(qParam) ||
        String(r.room_number || r.room_id || '').toLowerCase().includes(qParam) ||
        String(r.country_name || '').toLowerCase().includes(qParam) ||
        String(r.country_code || '').toLowerCase().includes(qParam)
      );
    }
    rooms.sort((a, b) => Number(b.room_number || b.room_id || 0) - Number(a.room_number || a.room_id || 0));
    return sendJson(res, 200, { ok: true, count: rooms.length, rooms });
  }

  // التحقق من وجود غرفة برقمها
  if ((pathname === '/api/rooms/check' || pathname === '/api/room/check') && req.method === 'GET') {
    const rawRid = String(reqUrl.searchParams.get('room_id') || '').trim();
    if (!rawRid || !/^\d+$/.test(rawRid)) {
      return sendJson(res, 404, { ok: false, exists: false, error: 'الغرفة غير موجودة' });
    }
    const data = readData();
    const room = data.rooms.find((r) => String(r.room_id) === rawRid || String(r.room_number) === rawRid);
    if (!room) {
      return sendJson(res, 404, { ok: false, exists: false, error: 'الغرفة غير موجودة' });
    }
    const ownerUser = (room.owner_id && (db.getUserById(room.owner_id) || data.users.find((u) => String(u.id) === String(room.owner_id) || String(u.user_id) === String(room.owner_id)))) || null;
    const ownerAvatar = (ownerUser && ownerUser.avatar) || room.owner_avatar || 'icons/default_avatar.jpg';
    const ownerName = (ownerUser && ownerUser.name) || room.owner_name || '';
    return sendJson(res, 200, { ok: true, exists: true, room: { ...room, owner_avatar: ownerAvatar, owner_name: ownerName } });
  }

  // جلب جميع أعضاء الغرفة (المالك + المسؤولين + الأعضاء) من قاعدة البيانات والسيرفر (متاح للجميع)
  if (pathname === '/api/room/members' && req.method === 'GET') {
    const rid = getRoomId(reqUrl, {}, pathname);
    if (!rid) return sendJson(res, 400, { ok: false, error: 'room_id مطلوب' });
    const data = readData();
    const room = data.rooms.find((r) => String(r.room_id) === rid);
    const ownerId = room ? String(room.owner_id || '') : '';
    const iconMap = {
      owner: '👑',
      super_admin: '🌟',
      admin: '🛡️',
      invite_manager: '🎤',
      member: '👤',
      guest: '👤'
    };
    const labelMap = {
      owner: 'صاحب الغرفة',
      super_admin: 'مشرف فائق',
      admin: 'مشرف',
      invite_manager: 'مدير دعوات',
      member: 'مستخدم عادي',
      guest: 'زائر'
    };
    const rankMap = { owner: 0, super_admin: 1, admin: 2, invite_manager: 3, member: 4, guest: 5 };

    const byUid = new Map();
    if (ownerId) {
      byUid.set(ownerId, { id: 0, room_id: rid, user_id: ownerId, role: 'owner', added_by: ownerId, joined_at: (room && room.created_at) || '' });
    }
    for (const rEntry of data.room_roles.filter((x) => String(x.room_id) === rid)) {
      const uid = String(rEntry.user_id || '');
      if (!uid || rEntry.role === 'guest') continue;
      if (uid === ownerId) continue;
      byUid.set(uid, { id: 0, room_id: rid, user_id: uid, role: rEntry.role, added_by: ownerId, joined_at: rEntry.updated_at || rEntry.assigned_at || '' });
    }
    for (const dbRole of db.getRoomRoles(rid)) {
      const uid = String(dbRole.user_id || '');
      if (!uid || dbRole.role === 'guest') continue;
      if (uid === ownerId) continue;
      byUid.set(uid, { id: 0, room_id: rid, user_id: uid, role: dbRole.role, added_by: ownerId, joined_at: dbRole.updated_at || '' });
    }
    for (const m of db.getAllRoomMembers(rid)) {
      const uid = String(m.user_id || '');
      if (!uid) continue;
      const prev = byUid.get(uid);
      const effectiveRole = (ownerId && uid === ownerId) ? 'owner' : (prev ? prev.role : m.role);
      if (!['owner', 'super_admin', 'admin', 'invite_manager', 'member'].includes(effectiveRole)) continue;
      byUid.set(uid, {
        id: m.id || (prev && prev.id) || 0,
        room_id: rid,
        user_id: uid,
        userName: m.userName || '',
        avatar: m.avatar || '',
        role: effectiveRole,
        added_by: m.added_by || (prev && prev.added_by) || '',
        joined_at: m.joined_at || (prev && prev.joined_at) || ''
      });
    }

    const activeOnly = reqUrl.searchParams.get('active_only') === '1' || reqUrl.searchParams.get('active') === '1';
    const onlineSet = new Set(db.getRoomMembers(rid).map((x) => String(x.user_id || '')));

    let members = Array.from(byUid.values())
      .map((m) => {
        const uObj = db.getUserById(m.user_id) || data.users.find((u) => String(u.id) === String(m.user_id) || String(u.user_id) === String(m.user_id));
        const rName = m.userName || (uObj && uObj.name) || `عضو ${m.user_id}`;
        const rAvatar = m.avatar || (uObj && uObj.avatar) || 'icons/default_avatar.jpg';
        return {
          id: m.id,
          room_id: rid,
          user_id: m.user_id,
          name: rName,
          userName: rName,
          avatar: rAvatar,
          role: m.role,
          role_icon: iconMap[m.role] || '👤',
          role_label: labelMap[m.role] || 'مستخدم عادي',
          is_online: onlineSet.has(String(m.user_id)),
          added_by: m.added_by || '',
          joined_at: m.joined_at || ''
        };
      })
      .sort((a, b) => (rankMap[a.role] ?? 9) - (rankMap[b.role] ?? 9));

    if (activeOnly) {
      members = members.filter((m) => m.is_online && ['owner', 'super_admin', 'admin', 'invite_manager', 'member'].includes(m.role));
    }

    return sendJson(res, 200, { ok: true, room_id: rid, active_only: activeOnly, count: members.length, members });
  }

  // جلب دعوات المايك المعلقة لمستخدم معين من قاعدة البيانات
  if (pathname === '/api/room/mic/invites/pending' && req.method === 'GET') {
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    const ridParam = String(reqUrl.searchParams.get('room_id') || '').trim();
    if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
    const invites = db.getPendingSeatInvitationsForUser(uid, ridParam || null);
    return sendJson(res, 200, { ok: true, count: invites.length, invites });
  }

  // جلب دعوات المناصب الإدارية (الرسائل) لمستخدم معين من قاعدة البيانات
  if (pathname === '/api/room/role-invites/pending' && req.method === 'GET') {
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    const includeAll = reqUrl.searchParams.get('all') === '1' || reqUrl.searchParams.get('all') === 'true';
    if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
    const invites = db.getRoleInvitationsForUser(uid, includeAll);
    return sendJson(res, 200, { ok: true, count: invites.length, invites });
  }

  // الصلاحيات والأدوار في الغرفة (مالك / مسؤول / مشرف / مستخدم)
  if (pathname === '/api/room/roles' && req.method === 'GET') {
    const rid = getRoomId(reqUrl, {}, pathname);
    const uid = String(reqUrl.searchParams.get('uid') || reqUrl.searchParams.get('user_id') || '1001').trim();
    const data = readData();
    const room = data.rooms.find((r) => String(r.room_id) === rid);
    const dbRoles = db.getRoomRoles(rid);
    const mergedMap = new Map();
    for (const x of data.room_roles.filter((r) => String(r.room_id) === rid)) {
      mergedMap.set(String(x.user_id), x);
    }
    for (const x of dbRoles) {
      mergedMap.set(String(x.user_id), x);
    }
    const roles = Array.from(mergedMap.values());
    let myRole = 'guest';
    if (room && String(room.owner_id) === uid) myRole = 'owner';
    else {
      const found = mergedMap.get(uid);
      if (found) myRole = found.role;
    }
    const permissionsMap = {
      owner: { can_manage_settings: true, can_assign_roles: true, can_kick_ban: true, can_manage_mics: true, can_invite_to_mic: true, can_take_mic: true, can_take_any_mic: true, can_start_pk: true, can_send_gift: true },
      super_admin: { can_manage_settings: true, can_assign_roles: false, can_kick_ban: true, can_manage_mics: true, can_invite_to_mic: true, can_take_mic: true, can_take_any_mic: false, can_start_pk: true, can_send_gift: true },
      admin: { can_manage_settings: false, can_assign_roles: false, can_kick_ban: true, can_manage_mics: true, can_invite_to_mic: true, can_take_mic: true, can_take_any_mic: false, can_start_pk: false, can_send_gift: true },
      moderator: { can_manage_settings: false, can_assign_roles: false, can_kick_ban: true, can_manage_mics: true, can_invite_to_mic: true, can_take_mic: true, can_take_any_mic: false, can_start_pk: false, can_send_gift: true },
      invite_manager: { can_manage_settings: false, can_assign_roles: false, can_kick_ban: false, can_manage_mics: true, can_invite_to_mic: true, can_take_mic: true, can_take_any_mic: false, can_start_pk: false, can_send_gift: true },
      member: { can_manage_settings: false, can_assign_roles: false, can_kick_ban: false, can_manage_mics: false, can_invite_to_mic: false, can_take_mic: true, can_take_any_mic: false, can_start_pk: false, can_send_gift: true },
      guest: { can_manage_settings: false, can_assign_roles: false, can_kick_ban: false, can_manage_mics: false, can_invite_to_mic: false, can_take_mic: false, can_take_any_mic: false, can_start_pk: false, can_send_gift: true },
    };
    const roleLabelsMap = {
      owner: '👑 صاحب الغرفة',
      super_admin: '🌟 مشرف فائق',
      admin: '🛡️ مشرف',
      moderator: '🛡️ مشرف',
      invite_manager: '🎤 مدير الدعوات',
      member: 'شعار الغرفة',
      guest: 'شعار الغرفة'
    };
    const roleTasksCatalog = {
      owner: [
        'إدارة إعدادات الغرفة بالكامل',
        'تعيين وإلغاء المشرف الفائق والمشرفين ومدير الدعوات',
        'بدء وإدارة تحديات الـ PK',
        'التحكم الكامل بالمايكات (فتح، قفل، دعوة، إنزال، صعود أي مقعد)',
        'طرد وحظر وكتم المستخدمين',
        'إرسال الهدايا وتعديل شعار الغرفة'
      ],
      super_admin: [
        'إدارة إعدادات الغرفة',
        'تعيين وإلغاء مدير الدعوات',
        'بدء وإدارة تحديات الـ PK',
        'التحكم بالمايكات (فتح، قفل، دعوة، إنزال)',
        'طرد وحظر وكتم المستخدمين'
      ],
      admin: [
        'التحكم بالمايكات (فتح، قفل، دعوة، إنزال)',
        'طرد وحظر وكتم المستخدمين',
        'إرسال الهدايا والمشاركة في الغرفة'
      ],
      invite_manager: [
        'دعوة المستخدمين للصعود على المايك',
        'فتح وغلق المايكات',
        'الصعود على المايك وإرسال الهدايا'
      ],
      member: [],
      guest: []
    };
    const uiFlagsMap = {
      owner: { show_more_dots: true, show_tasks_icon: false },
      super_admin: { show_more_dots: true, show_tasks_icon: false },
      admin: { show_more_dots: true, show_tasks_icon: false },
      moderator: { show_more_dots: true, show_tasks_icon: false },
      invite_manager: { show_more_dots: true, show_tasks_icon: false },
      member: { show_more_dots: false, show_tasks_icon: true },
      guest: { show_more_dots: false, show_tasks_icon: true }
    };
    const permissions = permissionsMap[myRole] || { can_take_mic: false, can_send_gift: true };
    const roleLabel = roleLabelsMap[myRole] || 'شعار الغرفة';
    const tasks = roleTasksCatalog[myRole] || [];
    const uiFlags = uiFlagsMap[myRole] || { show_more_dots: false, show_tasks_icon: true };
    return sendJson(res, 200, { ok: true, room_id: rid, user_id: uid, role: myRole, role_label: roleLabel, permissions, tasks, ui_flags: uiFlags, roles });
  }

  // مهام وصلاحيات الغرفة الديناميكية حسب دور كل مستخدم
  if (pathname === '/api/room/tasks' && req.method === 'GET') {
    const rid = getRoomId(reqUrl, {}, pathname);
    const uid = String(reqUrl.searchParams.get('uid') || reqUrl.searchParams.get('user_id') || '1001').trim();
    const previewRoleParam = String(reqUrl.searchParams.get('preview_role') || '').trim();
    const data = readData();
    const room = data.rooms.find((r) => String(r.room_id) === rid);
    const dbRole = db.getRoomUserRole(rid, uid);
    const dataRole = data.room_roles.find((x) => String(x.room_id) === rid && String(x.user_id) === uid);
    const actualRole = (room && String(room.owner_id) === uid)
      ? 'owner'
      : ((dbRole && dbRole.role) || (dataRole && dataRole.role) || 'member');
    const myRole = ['owner', 'super_admin', 'admin', 'invite_manager', 'member', 'guest'].includes(previewRoleParam)
      ? previewRoleParam
      : actualRole;
    const roleLabelsMap = {
      owner: '👑 صاحب الغرفة',
      super_admin: '🌟 مشرف فائق',
      admin: '🛡️ مشرف',
      invite_manager: '🎤 مدير الدعوات',
      member: 'شعار الغرفة',
      guest: 'شعار الغرفة'
    };
    const roleTasksCatalog = {
      owner: [
        'إدارة إعدادات الغرفة بالكامل',
        'تعيين وإلغاء المشرف الفائق والمشرفين ومدير الدعوات',
        'بدء وإدارة تحديات الـ PK',
        'التحكم الكامل بالمايكات (فتح، قفل، دعوة، إنزال، صعود أي مقعد)',
        'طرد وحظر وكتم المستخدمين',
        'إرسال الهدايا وتعديل شعار الغرفة'
      ],
      super_admin: [
        'إدارة إعدادات الغرفة',
        'تعيين وإلغاء مدير الدعوات',
        'بدء وإدارة تحديات الـ PK',
        'التحكم بالمايكات (فتح، قفل، دعوة، إنزال)',
        'طرد وحظر وكتم المستخدمين'
      ],
      admin: [
        'التحكم بالمايكات (فتح، قفل، دعوة، إنزال)',
        'طرد وحظر وكتم المستخدمين',
        'إرسال الهدايا والمشاركة في الغرفة'
      ],
      invite_manager: [
        'دعوة المستخدمين للصعود على المايك',
        'فتح وغلق المايكات',
        'الصعود على المايك وإرسال الهدايا'
      ],
      member: [],
      guest: []
    };
    const mgmtToolsMap = {
      owner: ['settings', 'party', 'background', 'followers', 'party2', 'lock', 'clear', 'autolock', 'tasks', 'stats', 'support'],
      super_admin: ['settings', 'party', 'background', 'followers', 'party2', 'lock', 'clear', 'autolock', 'tasks', 'stats', 'support'],
      admin: ['party', 'clear', 'autolock'],
      invite_manager: [],
      member: [],
      guest: []
    };
    const uiFlagsMap = {
      owner: { show_more_dots: true, show_tasks_icon: false },
      super_admin: { show_more_dots: true, show_tasks_icon: false },
      admin: { show_more_dots: true, show_tasks_icon: false },
      moderator: { show_more_dots: true, show_tasks_icon: false },
      invite_manager: { show_more_dots: true, show_tasks_icon: false },
      member: { show_more_dots: false, show_tasks_icon: true },
      guest: { show_more_dots: false, show_tasks_icon: true }
    };
    const settingsObj = (data.room_settings || []).find((s) => String(s.room_id) === rid) || {};
    const slogan = (room && (room.slogan || room.badge || room.room_badge || room.room_notice || room.description))
      || settingsObj.slogan || settingsObj.badge || settingsObj.room_badge
      || 'مرحباً بكم في غرفتنا، نتمنى لكم وقتاً ممتعاً!';
    return sendJson(res, 200, {
      ok: true,
      room_id: rid,
      user_id: uid,
      role: myRole,
      role_label: roleLabelsMap[myRole] || 'شعار الغرفة',
      tasks: roleTasksCatalog[myRole] || [],
      mgmt_tools: mgmtToolsMap[myRole] || [],
      ui_flags: uiFlagsMap[myRole] || { show_more_dots: false, show_tasks_icon: true },
      slogan
    });
  }

  // شروط صندوق الهدايا وسجل الهدايا في السيرفر
  if ((pathname === '/api/room/gift-box-rules' || pathname === '/api/room/gift_box_rules') && req.method === 'GET') {
    const rid = getRoomId(reqUrl, {}, pathname);
    const data = readData();
    const txs = rid ? data.gift_transactions.filter((t) => String(t.room_id) === rid).slice(-30) : [];
    return sendJson(res, 200, {
      ok: true,
      rules: [
        { key: 'single', label: 'مستخدم محدد', enabled: true },
        { key: 'all-seats', label: 'مقعد كامل (جميع الجالسين على المايكات)', enabled: true },
        { key: 'all-room', label: 'غرفة كاملة (جميع المتواجدين بالغرفة)', enabled: true },
      ],
      transactions: txs,
    });
  }

  // حالة تحدي PK في الغرفة
  if (pathname === '/api/room/pk/status' && req.method === 'GET') {
    const rid = getRoomId(reqUrl, {}, pathname);
    const data = readData();
    const pk = data.room_pk_challenges.find((p) => String(p.room_id) === rid && p.status === 'active') || null;
    return sendJson(res, 200, { ok: true, active: Boolean(pk), pk });
  }

  if (pathname === '/api/room/activity-logs' && req.method === 'GET') {
    const rid = reqUrl.searchParams.get('room_id') || '';
    const uid = reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '';
    const limit = Number(reqUrl.searchParams.get('limit') || 50);
    const logs = db.getRoomActivityLogs({ room_id: rid, user_id: uid, limit });
    return sendJson(res, 200, { ok: true, count: logs.length, logs });
  }

  // المستخدمون المتواجدون حالياً في الغرفة (من جدول room_members في database.db فقط)
  if ((pathname === '/api/room/active-users' || pathname === '/api/room/online-count' || pathname === '/api/room/present-members') && req.method === 'GET') {
    const rid = getRoomId(reqUrl, {}, pathname);
    const data = readData();
    const room = data.rooms.find((r) => String(r.room_id) === rid) || null;
    const dbMembers = db.getRoomMembers(rid);
    const seats = data.room_mic_seats.filter((s) => String(s.room_id) === rid && s.user_id);
    const seatByUid = new Map(seats.map((s) => [String(s.user_id), s]));
    const resolveUserInfo = (uid, fallbackName, fallbackAvatar) => {
      const u = data.users.find((x) => String(x.id) === String(uid) || String(x.user_id) === String(uid));
      const clean = (v) => (v && !/^\?+(\s+\?+)*$/.test(String(v).trim())) ? String(v).trim() : '';
      return {
        name: clean(u && u.name) || clean(fallbackName) || `مستخدم ${uid}`,
        avatar: (u && u.avatar) || fallbackAvatar || 'icons/default_avatar.jpg',
      };
    };
    const on_mic_users = [];
    const audience_users = [];
    for (const m of dbMembers) {
      const uid = String(m.user_id);
      const seat = seatByUid.get(uid);
      const seatIdx = Number((seat && seat.seat_index) || m.seat_index || 0);
      const info = resolveUserInfo(uid, m.userName || (seat && seat.user_name), m.avatar || (seat && seat.avatar));
      const item = {
        user_id: uid,
        userName: info.name,
        user_name: info.name,
        userAvatar: info.avatar,
        avatar: info.avatar,
        seat_index: seatIdx,
        is_muted: Boolean(seat && seat.is_muted),
        is_owner: Boolean(room && String(room.owner_id) === uid),
        on_mic: seatIdx > 0,
      };
      if (seatIdx > 0) on_mic_users.push(item);
      else audience_users.push(item);
    }
    const allPresent = [...on_mic_users, ...audience_users];
    const dbCount = db.getRoomMembersCount(rid);
    const lockedSeats = data.room_mic_seats
      .filter((s) => String(s.room_id) === rid && Number(s.is_locked) === 1)
      .map((s) => Number(s.seat_index));
    return sendJson(res, 200, {
      ok: true,
      room_id: rid,
      owner_id: room ? String(room.owner_id) : '',
      online_count: dbCount,
      count: dbCount,
      db_count: dbCount,
      on_mic_count: on_mic_users.length,
      audience_count: audience_users.length,
      on_mic_users,
      audience_users,
      locked_seats: lockedSeats,
      members: allPresent,
    });
  }

  // إعدادات الغرفة
  if ((pathname === '/api/room/settings' || pathname === '/api/room_info'
    || (pathname.startsWith('/api/room/') && pathname.endsWith('/settings'))) && req.method === 'GET') {
    const rid = getRoomId(reqUrl, {}, pathname);
    const data = readData();
    const room = data.rooms.find((r) => String(r.room_id) === rid) || null;
    const settings = data.room_settings.find((s) => String(s.room_id) === rid) || room;
    const seats = data.room_mic_seats.filter((s) => String(s.room_id) === rid);
    const members = data.room_members.filter((m) => String(m.room_id) === rid);
    const roomCover = (room && (room.cover || room.room_cover)) || (settings && (settings.cover || settings.room_cover)) || 'icons/rooms.png';
    const roomLogo = (room && room.logo) || (settings && settings.logo) || roomCover;
    const roomName = (room && (room.title || room.room_name)) || '';
    const roomType = (room && (room.room_type || room.type)) || (settings && (settings.type || settings.room_type)) || '';
    const roomMics = (room && room.mic_count != null) ? room.mic_count : (settings && settings.mics != null ? settings.mics : (settings && settings.mic_count != null ? settings.mic_count : (seats && seats.length ? seats.length : null)));
    const roomMicAccess = (room && room.mic_access) || (settings && settings.mic_access) || '';
    const roomBackdrop = (room && (room.backdrop_url || room.backdrop)) || (settings && (settings.backdrop || settings.backdrop_url)) || '';
    const roomBadge = (room && (room.badge || room.room_logo_text)) || (settings && (settings.badge || settings.room_logo_text)) || '';
    const roomPerm = (room && (room.join_permissions || room.perm)) || (settings && (settings.perm || settings.join_permissions)) || '';
    const roomRocket = (room && (room.rocket_eligible || room.rocket)) || (settings && (settings.rocket || settings.rocket_eligible)) || '';
    return sendJson(res, 200, {
      ok: true,
      id: room ? String(room.room_id) : rid,
      room_id: room ? String(room.room_id) : rid,
      owner_id: room && room.owner_id ? String(room.owner_id) : '',
      name: roomName,
      type: roomType,
      mics: roomMics,
      mic_access: roomMicAccess,
      backdrop: roomBackdrop,
      badge: roomBadge,
      perm: roomPerm,
      rocket: roomRocket,
      screen_block: !!(settings && settings.screen_block),
      challenge: !!(settings && settings.challenge),
      cover: roomCover,
      room_cover: roomCover,
      logo: roomLogo,
      online_count: room ? (room.online_count || 0) : 0,
      room,
      settings,
      seats,
      members
    });
  }

  // سجل الإشراف (كتم / طرد / حظر / قفل)
  if ((pathname === '/api/room/moderation' || pathname === '/api/room/moderation-logs') && req.method === 'GET') {
    const rid = getRoomId(reqUrl, {}, pathname);
    const data = readData();
    const logs = rid
      ? data.room_moderation_logs.filter((l) => String(l.room_id) === rid)
      : data.room_moderation_logs;
    return sendJson(res, 200, { ok: true, logs });
  }

  // RESTful /api/rooms/:id (GET, PUT, DELETE)
  const mRoomRest = pathname.match(/^\/api\/rooms\/([^/]+)$/);
  if (mRoomRest && !['create', 'list', 'check', 'my-room'].includes(mRoomRest[1])) {
    const targetRoomId = decodeURIComponent(mRoomRest[1]);
    if (req.method === 'GET') {
      const room = db.getRoomById(targetRoomId);
      if (!room) return sendJson(res, 404, { ok: false, error: 'الغرفة غير موجودة' });
      return sendJson(res, 200, { ok: true, id: room.room_id, room });
    }
    if (req.method === 'PUT') {
      return parseBody(req).then((body) => {
        const data = readData();
        const idx = data.rooms.findIndex((r) => String(r.room_id) === targetRoomId || String(r.id) === targetRoomId);
        if (idx === -1) return sendJson(res, 404, { ok: false, error: 'الغرفة غير موجودة' });
        const existing = data.rooms[idx];
        const nextTitle = body.title !== undefined ? String(body.title).trim()
          : (body.room_name !== undefined ? String(body.room_name).trim()
          : (body.name !== undefined ? String(body.name).trim() : (existing.title || existing.room_name)));
        const nextCover = body.cover !== undefined ? String(body.cover).trim()
          : (body.room_cover !== undefined ? String(body.room_cover).trim() : (existing.cover || existing.room_cover));
        const chosenCountry = (body.country_id || body.country_code || body.country_name)
          ? (resolveCountry(body.country_id ?? body.country_code ?? body.country_name, data.countries) || data.countries[0])
          : { id: existing.country_id, code: existing.country_code, name: existing.country_name, flag: existing.country_flag };
        const updated = {
          ...existing,
          ...body,
          id: String(existing.room_id),
          room_id: String(existing.room_id),
          title: nextTitle,
          room_name: nextTitle,
          cover: nextCover,
          room_cover: nextCover,
          country_id: chosenCountry.id,
          country_code: chosenCountry.code,
          country_name: chosenCountry.name,
          country_flag: chosenCountry.flag,
          updated_at: new Date().toISOString(),
        };
        data.rooms[idx] = updated;
        writeData(data);
        emitRealtimeEvent('room_updated', { room: updated });
        return sendJson(res, 200, { ok: true, id: updated.room_id, room: updated });
      }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
    }
    if (req.method === 'DELETE') {
      const data = readData();
      const before = data.rooms.length;
      data.rooms = data.rooms.filter((r) => String(r.room_id) !== targetRoomId && String(r.id) !== targetRoomId);
      if (data.rooms.length === before) return sendJson(res, 404, { ok: false, error: 'الغرفة غير موجودة' });
      data.room_settings = data.room_settings.filter((s) => String(s.room_id) !== targetRoomId);
      data.room_mic_seats = data.room_mic_seats.filter((s) => String(s.room_id) !== targetRoomId);
      writeData(data);
      emitRealtimeEvent('room_deleted', { room_id: targetRoomId });
      return sendJson(res, 200, { ok: true, deleted: true, id: targetRoomId });
    }
  }

  if (req.method !== 'POST') return false;

  return parseBody(req).then((body) => {
    const data = readData();
    const rid = getRoomId(reqUrl, body, pathname);
    const now = new Date().toISOString();

    // إنشاء غرفة برقم تسلسلي تلقائي يبدأ من 1001 ولا يتكرر
    if (pathname === '/api/rooms' || pathname === '/api/rooms/create' || pathname === '/api/room/create' || pathname === '/api/create_room') {
      const ownerId = String(body.owner_id || body.user_id || '1001');
      if (pathname !== '/api/rooms' && !body.force_new) {
        const existingRoom = data.rooms.find((r) => String(r.owner_id) === ownerId);
        if (existingRoom) {
          db.setRoomUserRole(existingRoom.room_id, ownerId, 'owner');
          return sendJson(res, 200, {
            ok: true,
            already_exists: true,
            id: existingRoom.room_id,
            room_id: existingRoom.room_id,
            room_number: existingRoom.room_number,
            owner_id: existingRoom.owner_id,
            title: existingRoom.title || existingRoom.room_name,
            cover: existingRoom.cover || existingRoom.room_cover,
            created_at: existingRoom.created_at,
            redirect_url: `room.html?room_id=${encodeURIComponent(existingRoom.room_id)}&uid=${encodeURIComponent(existingRoom.owner_id)}`,
            room: existingRoom,
          });
        }
      }

      const usedNumbers = new Set(
        data.rooms.flatMap((r) => [Number(r.room_number || 0), Number(r.room_id || 0)]).filter((n) => n >= 1001)
      );
      let nextNumber = 1001;
      for (const n of usedNumbers) {
        if (n >= nextNumber) nextNumber = n + 1;
      }
      while (usedNumbers.has(nextNumber)) {
        nextNumber += 1;
      }

      const roomId = (rid && /^\d+$/.test(rid) && !data.rooms.some((r) => String(r.room_id) === rid))
        ? rid
        : String(nextNumber);
      const password = String(body.lock_password || body.room_password || '').trim();
      const isLocked = Boolean(body.is_locked) || password.length > 0;
      const micCount = Math.max(1, Number(body.mic_count || 8));
      const title = String(body.title || body.room_name || body.name || 'غرفة جديدة').trim();
      const cover = 'icons/rooms.png'; // صورة غلاف ثابتة ومطابقة لجميع الغرف الجديدة
      const ownerUser = data.users.find((u) => String(u.id) === ownerId || String(u.user_id) === ownerId);
      const chosenCountry = resolveCountry(body.country_id ?? body.country_code ?? body.country ?? body.country_name, data.countries)
        || (ownerUser ? resolveCountry(ownerUser.country_id ?? ownerUser.country_code ?? ownerUser.country_name, data.countries) : null)
        || data.countries[0];

      const room = {
        room_id: roomId,
        room_number: nextNumber,
        owner_id: ownerId,
        title,
        room_name: title,
        cover,
        room_cover: cover,
        country_id: chosenCountry.id,
        country_code: chosenCountry.code,
        country_name: chosenCountry.name,
        country_flag: chosenCountry.flag,
        room_notice: String(body.room_notice || ''),
        room_type: String(body.room_type || 'voice'),
        room_level: 'Lv1',
        room_level_num: 1,
        room_points: 0,
        mic_count: micCount,
        mic_access: String(body.mic_access || 'open'), // open | locked
        is_locked: isLocked ? 1 : 0,
        lock_password: password,
        backdrop_enabled: true,
        backdrop_url: '/rooms/backgrounds/default_bg.png',
        room_background: 'default_bg.png',
        backdrop_size: '100% calc(260px + 50mm)',
        backdrop_position: 'center calc(56px + 25mm)',
        pk_active: false,
        is_vip_room: 0,
        online_count: 0,
        created_at: now,
      };

      data.rooms = data.rooms.filter((r) => String(r.room_id) !== roomId);
      data.rooms.push(room);

      // تنظيف أي بيانات قديمة للغرفة الجديدة (رسائل، PK، مقاعد) لتبدأ من الصفر
      data.messages = (data.messages || []).filter((m) => String(m.room_id) !== roomId);
      data.room_pk_challenges = (data.room_pk_challenges || []).filter((p) => String(p.room_id) !== roomId);
      data.room_mic_seats = (data.room_mic_seats || []).filter((s) => String(s.room_id) !== roomId);

      data.room_settings = data.room_settings.filter((s) => String(s.room_id) !== roomId);
      data.room_settings.push({
        room_id: roomId,
        room_name: room.room_name,
        room_type: room.room_type,
        mic_count: micCount,
        mic_access: room.mic_access,
        is_locked: room.is_locked,
        backdrop_enabled: true,
        backdrop_url: '/rooms/backgrounds/default_bg.png',
        room_background: 'default_bg.png',
        backdrop_size: '100% calc(260px + 50mm)',
        backdrop_position: 'center calc(56px + 25mm)',
        pk_active: false,
        online_count: 0,
        updated_at: now,
      });

      if (password) {
        data.private_rooms = data.private_rooms.filter((p) => String(p.room_id) !== roomId);
        data.private_rooms.push({
          room_id: roomId,
          room_name: room.room_name,
          room_password: password,
          is_vip_room: Number(body.is_vip_room || 0),
          max_users: Number(body.max_users || 50),
          created_at: now,
        });
      }

      ensureRoomSeats(data, roomId, micCount);
      const resolvedOwner = db.getUserById(ownerId) || ownerUser;
      if (ownerUser) {
        ownerUser.my_room_id = roomId;
        ownerUser.private_room_id = roomId;
        ownerUser.has_room = true;
      }
      if (resolvedOwner) {
        db.upsertUser({ ...resolvedOwner, my_room_id: roomId, private_room_id: roomId, has_room: true });
      }
      data.room_roles = (data.room_roles || []).filter((x) => !(String(x.room_id) === roomId && String(x.user_id) === ownerId));
      data.room_roles.push({ room_id: roomId, user_id: ownerId, role: 'owner', assigned_at: now });
      db.upsertRoom(room);
      try { roomSys.ensureRoomTasks(roomId, room.created_at); } catch (_) {}
      try { roomSys.ensureRoomDashboard(roomId, room.created_at); } catch (_) {}
      db.setRoomUserRole(roomId, ownerId, 'owner');
      db.joinRoomMember(
        roomId,
        ownerId,
        (resolvedOwner && resolvedOwner.name) || 'صاحب الغرفة',
        (resolvedOwner && resolvedOwner.avatar) || 'icons/default_avatar.jpg',
        'owner',
        0
      );
      writeData(data);
      try {
        const { execFile } = require('child_process');
        const pyExe = 'C:\\Users\\m.ahmed\\AppData\\Local\\Programs\\Python\\Python310\\python.exe';
        const child = execFile(pyExe, [path.join(BASE_DIR, 'rooms_excel_bridge.py'), 'sync_new_room'], { timeout: 15000 }, () => {});
        if (child.stdin) {
          child.stdin.write(JSON.stringify(room));
          child.stdin.end();
        }
      } catch (e) {}
      emitRealtimeEvent('room_created', { room });
      return sendJson(res, 201, {
        ok: true,
        id: room.room_id,
        room_id: room.room_id,
        room_number: room.room_number,
        owner_id: room.owner_id,
        title: room.title,
        cover: room.cover,
        created_at: room.created_at,
        redirect_url: `room.html?room_id=${encodeURIComponent(room.room_id)}&uid=${encodeURIComponent(room.owner_id)}`,
        room,
      });
    }

    // فتح وقفل الغرفة + تعديل إعدادات الغرفة والباسوورد
    if (pathname === '/api/room/settings' || (pathname.startsWith('/api/room/') && pathname.endsWith('/settings'))) {
      const room = data.rooms.find((r) => String(r.room_id) === rid);
      if (!room) return sendJson(res, 404, { ok: false, error: 'الغرفة غير موجودة' });
      const actorUid = String(body.user_id || body.uid || body.admin_id || body.actor_id || '').trim();
      if (!actorUid || String(room.owner_id) !== actorUid) {
        return sendJson(res, 403, { ok: false, error: 'ممنوع التعديل: فقط صاحب الغرفة يملك صلاحية تعديل إعدادات غرفته' });
      }

      if (body.room_name !== undefined) {
        room.room_name = String(body.room_name);
        room.title = String(body.room_name);
      }
      if (body.title !== undefined) {
        room.title = String(body.title);
        room.room_name = String(body.title);
      }
      if (body.is_locked !== undefined) room.is_locked = body.is_locked ? 1 : 0;
      if (body.lock_password !== undefined) room.lock_password = String(body.lock_password);
      if (body.room_type !== undefined) room.room_type = String(body.room_type).trim() || 'صداقات';
      if (body.mic_access !== undefined) room.mic_access = String(body.mic_access);
      if (body.mic_count !== undefined) {
        room.mic_count = Math.max(1, Number(body.mic_count));
        ensureRoomSeats(data, rid, room.mic_count);
      }
      room.version = Number(room.version || 0) + 1;
      room.updated_at = now;

      const settings = data.room_settings.find((s) => String(s.room_id) === rid);
      if (settings) {
        Object.assign(settings, {
          room_name: room.room_name,
          room_type: room.room_type,
          is_locked: room.is_locked,
          mic_access: room.mic_access,
          mic_count: room.mic_count,
          updated_at: now,
        });
      }
      db.upsertRoom(room);

      if (room.is_locked && room.lock_password) {
        let priv = data.private_rooms.find((p) => String(p.room_id) === rid);
        if (!priv) {
          priv = { room_id: rid, room_name: room.room_name, room_password: room.lock_password, created_at: now };
          data.private_rooms.push(priv);
        } else {
          priv.room_password = room.lock_password;
          priv.room_name = room.room_name;
        }
      } else if (body.is_locked === false || body.is_locked === 0) {
        data.private_rooms = data.private_rooms.filter((p) => String(p.room_id) !== rid);
      }

      logModeration(data, rid, body.admin_id || room.owner_id, '', room.is_locked ? 'lock_room' : 'unlock_room');
      writeData(data);
      emitRealtimeEvent('room_updated', {
        room_id: String(rid),
        version: room.version,
        updated_at: room.updated_at,
        title: room.title || room.room_name || '',
        cover: room.cover || room.room_cover || '',
        room_cover: room.room_cover || room.cover || '',
        logo: room.logo || '',
        v: room.version
      });
      return sendJson(res, 200, { ok: true, room });
    }

    // الدخول الديناميكي للغرفة (حفظ مباشر في room_members بقاعدة البيانات database.db)
    if (pathname === '/api/room/join' || pathname === '/api/rooms/join') {
      const uid = String(body.user_id || body.uid || '').trim();
      if (!rid || !uid) return sendJson(res, 400, { ok: false, error: 'room_id و user_id مطلوبان' });

      // قاعدة الأمان: ممنوع دخول غرفة جديدة قبل إغلاق والخروج من الغرفة الحالية
      const activeRoomMem = db.getUserActiveRoom(uid);
      if (activeRoomMem && String(activeRoomMem.room_id) !== rid) {
        try { db.logRoomActivity(uid, rid, 0, 'move_blocked', `blocked_active_in_${activeRoomMem.room_id}`); } catch (e) {}
        return sendJson(res, 403, {
          ok: false,
          error: 'ممنوع الانتقال لغرفة أخرى قبل إغلاق والخروج من غرفتك الحالية',
          active_room_id: String(activeRoomMem.room_id),
          requires_room_close: true,
        });
      }

      const uObj = data.users.find((x) => String(x.user_id || x.id) === uid);
      const uBan = isUserBannedNow(uObj);
      if (uBan.banned) return sendJson(res, 403, { ok: false, error: uBan.reason, banned: true, until: uBan.until });

      if (isBanned(data, rid, uid)) return sendJson(res, 403, { ok: false, error: 'أنت محظور من دخول هذه الغرفة' });
      const kick = isKicked(data, rid, uid);
      if (kick) return sendJson(res, 403, { ok: false, error: 'تم طردك مؤقتاً من الغرفة', expires_at: kick.expires_at });

      const room = data.rooms.find((r) => String(r.room_id) === rid);
      const priv = data.private_rooms.find((p) => String(p.room_id) === rid);
      const requiredPass = (priv && priv.room_password) || (room && room.is_locked ? room.lock_password : '');
      if (requiredPass && String(body.password || '') !== String(requiredPass)) {
        return sendJson(res, 403, { ok: false, error: 'كلمة مرور الغرفة غير صحيحة', requires_password: true });
      }

      const cleanName = (v) => (v && !/^\?+(\s+\?+)*$/.test(String(v).trim())) ? String(v).trim() : '';
      const realName = cleanName(body.userName || body.name) || cleanName(uObj && uObj.name) || `مستخدم ${uid}`;
      const realAvatar = String(body.userAvatar || body.avatar || (uObj && uObj.avatar) || 'icons/default_avatar.jpg').trim();
      const roleEntry = data.room_roles.find((x) => String(x.room_id) === rid && String(x.user_id) === uid);
      const roomRole = (room && String(room.owner_id) === uid) ? 'owner' : (roleEntry ? roleEntry.role : 'guest');
      const role = roomRole === 'guest' ? 'audience' : roomRole;
      const preserveSeat = Boolean(body.preserve_seat);
      const existingSeat = data.room_mic_seats.find((s) => String(s.room_id) === rid && String(s.user_id) === uid);
      const existingMemBefore = data.room_members.find((m) => String(m.room_id) === rid && String(m.user_id) === uid);
      let seatIdx = preserveSeat
        ? Number(body.seat_index || (existingSeat && existingSeat.seat_index) || (existingMemBefore && existingMemBefore.seat_index) || 0)
        : Number(body.seat_index || 0);
      // عند دخول الغرفة (غير الرجوع من الإعدادات): يبدأ الجميع في مستطيل المتواجدين بالغرفة (seat_index = 0)
      if (seatIdx <= 0) {
        const prevDownSeat = data.room_mic_seats.find((s) => String(s.room_id) === rid && String(s.user_id) === uid);
      const prevDownIdx = prevDownSeat ? Number(prevDownSeat.seat_index || 0) : 0;
      clearUserMicSeat(data, rid, uid);
      }
      if (seatIdx > 0) {
        ensureRoomSeats(data, rid, Math.max(seatIdx, Number((room && room.mic_count) || 8)));
        for (const s of data.room_mic_seats) {
          if (String(s.room_id) === rid && String(s.user_id) === uid && Number(s.seat_index) !== seatIdx) {
            s.user_id = null; s.user_name = null; s.avatar = null;
          }
          if (String(s.room_id) === rid && Number(s.seat_index) === seatIdx) {
            s.user_id = uid; s.user_name = realName; s.avatar = realAvatar; s.is_muted = 0;
          }
        }
      }

      const onlineCount = db.joinRoomMember(rid, uid, realName, realAvatar, role, seatIdx);
      if (seatIdx <= 0) {
        try { db.updateRoomMemberSeat(rid, uid, 0, role); } catch (e) {}
      }

      const existingMem = data.room_members.find((m) => String(m.room_id) === rid && String(m.user_id) === uid);
      if (existingMem) {
        existingMem.name = realName;
        existingMem.user_name = realName;
        existingMem.avatar = realAvatar;
        existingMem.role = role;
        existingMem.seat_index = seatIdx;
        existingMem.last_activity = Date.now();
      } else {
        data.room_members.push({
          room_id: rid,
          user_id: uid,
          name: realName,
          user_name: realName,
          avatar: realAvatar,
          role,
          seat_index: seatIdx,
          is_online: 1,
          joined_at: now,
          last_activity: Date.now(),
        });
      }
      data.checkins.push({
        id: data.checkins.length + 1,
        room_id: rid,
        user_id: uid,
        checkin_date: now.slice(0, 10),
        created_at: now,
      });
      if (room) room.online_count = onlineCount;

      writeData(data);
      try {
        db.logRoomActivity(uid, rid, seatIdx, preserveSeat ? 'settings_return' : 'room_enter', preserveSeat ? 'preserved_state' : 'joined_room');
      } catch (e) {}
      const peakLevel = getUserPeakLevel(uObj);
      emitRealtimeEvent('room_members_updated', { room_id: rid, online_count: onlineCount });
      emitRealtimeEvent('room_user_joined', {
        room_id: rid,
        user_id: uid,
        name: realName,
        avatar: realAvatar,
        peak_level: peakLevel,
        vip: peakLevel,
        role,
      });
      return sendJson(res, 200, {
        ok: true,
        msg: 'joined',
        room_id: rid,
        user_id: uid,
        userName: realName,
        userAvatar: realAvatar,
        peak_level: peakLevel,
        vip: peakLevel,
        seat_index: seatIdx,
        online_count: onlineCount,
      });
    }

    // Heartbeat للحفاظ على حضور المستخدم (كل 10 ثواني من الفرونت)
    if (pathname === '/api/room/heartbeat' || pathname === '/api/rooms/heartbeat') {
      const uid = String(body.user_id || body.uid || '').trim();
      if (!rid || !uid) return sendJson(res, 400, { ok: false, error: 'room_id و user_id مطلوبان' });
      const updated = db.heartbeatRoomMember(rid, uid);
      if (!updated) {
        const prevDownSeat = data.room_mic_seats.find((s) => String(s.room_id) === rid && String(s.user_id) === uid);
      const prevDownIdx = prevDownSeat ? Number(prevDownSeat.seat_index || 0) : 0;
      clearUserMicSeat(data, rid, uid);
        const uObj = data.users.find((x) => String(x.user_id || x.id) === uid);
        const realName = String(body.userName || body.name || (uObj && uObj.name) || `مستخدم ${uid}`).trim();
        const realAvatar = String(body.avatar || (uObj && uObj.avatar) || 'icons/default_avatar.jpg').trim();
        db.joinRoomMember(rid, uid, realName, realAvatar, 'audience', 0);
        writeData(data);
        emitRealtimeEvent('room_members_updated', { room_id: rid, online_count: db.getRoomMembersCount(rid) });
      }
      const onlineCount = db.getRoomMembersCount(rid);
      // نقاط الأونلاين: +10 نقط كل ساعة لكل غرفة نشطة
      const nowMs = Date.now();
      global.__roomHourlyPtsTs = global.__roomHourlyPtsTs || {};
      const lastHr = Number(global.__roomHourlyPtsTs[rid] || 0);
      if (!lastHr) {
        global.__roomHourlyPtsTs[rid] = nowMs;
      } else if (nowMs - lastHr >= 3600000) {
        global.__roomHourlyPtsTs[rid] = nowMs;
        addRoomPoints(data, rid, 10);
      }
      return sendJson(res, 200, { ok: true, online_count: onlineCount });
    }

    // تسجيل نشاط العضو في الغرفة (رسالة / حركة مايك / دخول الإعدادات / أي تفاعل)
    if (pathname === '/api/room/activity' || pathname === '/api/rooms/activity') {
      const uid = String(body.user_id || body.uid || '').trim();
      if (!rid || !uid) return sendJson(res, 400, { ok: false, error: 'room_id و user_id مطلوبان' });
      touchMemberActivity(data, rid, uid);
      if (body.action) {
        try { db.logRoomActivity(uid, rid, Number(body.seat_index || 0), String(body.action), String(body.details || '')); } catch (e) {}
      }
      writeData(data);
      return sendJson(res, 200, { ok: true, room_id: rid, user_id: uid, last_activity: Date.now() });
    }

    // الخروج من الغرفة (حذف فوري من room_members في database.db وتحديث العداد)
    if (pathname === '/api/room/leave' || pathname === '/api/rooms/leave') {
      const uid = String(body.user_id || body.uid || '').trim();
      if (!rid || !uid) return sendJson(res, 400, { ok: false, error: 'room_id و user_id مطلوبان' });
      const prevSeatObj = data.room_mic_seats.find((s) => String(s.room_id) === rid && String(s.user_id) === uid);
      const prevSeatIdx = prevSeatObj ? Number(prevSeatObj.seat_index || 0) : 0;
      removeUserFromRoomAndMic(data, rid, uid);
      const onlineCount = db.leaveRoomMember(rid, uid);
      const room = data.rooms.find((r) => String(r.room_id) === rid);
      if (room) room.online_count = onlineCount;
      writeData(data);
      try { db.logRoomActivity(uid, rid, prevSeatIdx, 'room_leave', 'closed_or_left_room'); } catch (e) {}
      emitRealtimeEvent('room_members_updated', { room_id: rid, online_count: onlineCount });
      return sendJson(res, 200, { ok: true, msg: 'left', room_id: rid, user_id: uid, online_count: onlineCount });
    }

    // رفع وتحديث صورة/غلاف الغرفة أو لوجو الغرفة بشكل مستقل تماماً عن صورة البروفايل
    if (pathname.startsWith('/api/room/') && (pathname.endsWith('/cover') || pathname.endsWith('/logo'))) {
      const targetRid = rid || getRoomId(reqUrl, body, pathname);
      const rawImg = body.image || body.cover || body.room_cover || body.logo || '';
      if (!targetRid || !rawImg) {
        return sendJson(res, 400, { ok: false, error: 'room_id والصورة مطلوبان' });
      }
      const savedUrl = saveRoomCoverFile(targetRid, rawImg);
      const isLogo = pathname.endsWith('/logo');
      let room = data.rooms.find((r) => String(r.room_id) === String(targetRid) || String(r.id) === String(targetRid));
      const actorUidCover = String(body.user_id || body.uid || body.admin_id || body.actor_id || '').trim();
      if (room && (!actorUidCover || String(room.owner_id) !== actorUidCover)) {
        return sendJson(res, 403, { ok: false, error: 'ممنوع التعديل: فقط صاحب الغرفة يملك صلاحية تغيير صورة الغرفة' });
      }
      if (room) {
        if (isLogo) {
          room.logo = savedUrl;
          if (!room.cover || room.cover === 'icons/rooms.png') room.cover = savedUrl;
          if (!room.room_cover || room.room_cover === 'icons/rooms.png') room.room_cover = savedUrl;
        } else {
          room.cover = savedUrl;
          room.room_cover = savedUrl;
        }
        room.version = Number(room.version || 0) + 1;
        room.updated_at = now;
      }
      let settings = data.room_settings.find((s) => String(s.room_id) === String(targetRid));
      if (settings) {
        if (isLogo) settings.logo = savedUrl;
        else { settings.cover = savedUrl; settings.room_cover = savedUrl; }
        settings.updated_at = now;
      }
      writeData(data);
      const nextVer = (room && room.version) || 1;
      const nextUpd = (room && room.updated_at) || now;
      emitRealtimeEvent('room_updated', {
        room_id: String(targetRid),
        version: nextVer,
        updated_at: nextUpd,
        cover: (room && room.cover) || savedUrl,
        room_cover: (room && room.room_cover) || savedUrl,
        logo: (room && room.logo) || savedUrl,
        title: (room && (room.title || room.room_name)) || '',
        v: nextVer
      });
      return sendJson(res, 200, {
        ok: true,
        room_id: String(targetRid),
        version: nextVer,
        updated_at: nextUpd,
        url: savedUrl,
        cover: (room && room.cover) || savedUrl,
        logo: (room && room.logo) || savedUrl
      });
    }

    // مزامنة المتواجدين والمقاعد (تطبيق قاعدة مقعد واحد لكل مستخدم)
    if (pathname === '/api/room/sync-present-members') {
      const seats = Array.isArray(body.seats) ? body.seats : [];
      const audience = Array.isArray(body.audience) ? body.audience : [];

      data.room_members = data.room_members.filter((m) => String(m.room_id) !== rid);
      data.room_mic_seats = data.room_mic_seats.filter((s) => String(s.room_id) !== rid);

      const seenUsers = new Set();
      seats.forEach((s) => {
        const uid = String(s.userId || s.id || '');
        if (!uid || seenUsers.has(uid)) return;
        seenUsers.add(uid);
        const seatIndex = Number(s.seat || 1);
        data.room_members.push({
          room_id: rid,
          user_id: uid,
          name: String(s.name || 'عضو'),
          avatar: String(s.avatar || ''),
          role: String(s.role || `مقعد ${seatIndex}`),
          seat_index: seatIndex,
          is_online: 1,
          joined_at: now,
        });
        data.room_mic_seats.push({
          room_id: rid,
          seat_index: seatIndex,
          user_id: uid,
          name: String(s.name || 'عضو'),
          avatar: String(s.avatar || ''),
          is_muted: Number(s.is_muted || 0),
          is_locked: Number(s.is_locked || 0),
          is_online: 1,
        });
      });

      audience.forEach((a) => {
        const uid = String(a.userId || a.id || '');
        if (!uid || seenUsers.has(uid)) return;
        data.room_members.push({
          room_id: rid,
          user_id: uid,
          name: String(a.name || 'حاضر'),
          avatar: String(a.avatar || ''),
          role: 'audience',
          seat_index: 0,
          is_online: 1,
          joined_at: now,
        });
      });

      const room = data.rooms.find((r) => String(r.room_id) === rid);
      if (room) room.online_count = data.room_members.filter((m) => String(m.room_id) === rid).length;

      writeData(data);
      return sendJson(res, 200, { ok: true, seats_count: seats.length, audience_count: audience.length });
    }

    // الصعود على المايك (قواعد الجلوس: مقعد واحد فقط للمستخدم + فحص قفل المايك والكتم + صلاحية المالك الكاملة)
    if (pathname === '/api/room/take-seat') {
      const uid = String(body.user_id || body.uid || '').trim();
      const seatIndex = Number(body.seat_number || body.seat_index || 1);
      const room = data.rooms.find((r) => String(r.room_id) === rid);
      const isOwner = Boolean(room && String(room.owner_id) === uid);
      const dbRole = db.getRoomUserRole(rid, uid);
      const roleEntry = data.room_roles.find((x) => String(x.room_id) === rid && String(x.user_id) === uid);
      const userRole = isOwner ? 'owner' : ((dbRole && dbRole.role) || (roleEntry ? roleEntry.role : 'guest'));
      const isStaff = ['owner', 'super_admin', 'admin', 'moderator', 'invite_manager'].includes(userRole);
      const isRoomMember = userRole === 'member';
      const pendingSeatInvs = db.getPendingSeatInvitationsForUser(uid, rid);
      const hasSeatInvite = pendingSeatInvs.length > 0;
      const invitedBy = body.invited_by ? String(body.invited_by).trim() : (hasSeatInvite ? String(pendingSeatInvs[0].inviter_id || '') : '');

      if (invitedBy) {
        const inviterIsOwner = Boolean(room && String(room.owner_id) === invitedBy);
        const inviterDbRole = db.getRoomUserRole(rid, invitedBy);
        const inviterRoleEntry = data.room_roles.find((x) => String(x.room_id) === rid && String(x.user_id) === invitedBy);
        const inviterRole = inviterIsOwner ? 'owner' : ((inviterDbRole && inviterDbRole.role) || (inviterRoleEntry ? inviterRoleEntry.role : 'guest'));
        if (!['owner', 'super_admin', 'admin', 'moderator', 'invite_manager'].includes(inviterRole)) {
          return sendJson(res, 403, { ok: false, error: 'لا تملك صلاحية دعوة المستخدم إلى المايك' });
        }
      } else if (!isOwner) {
        if (!isStaff && !isRoomMember && !hasSeatInvite) {
          return sendJson(res, 403, { ok: false, error: 'غير عضو بالغرفة: يحق الصعود للمقعد فقط لعضو الغرفة أو المسؤول أو من تم إرسال دعوة له' });
        }
        if (room && room.mic_access === 'locked' && !isStaff) {
          return sendJson(res, 403, { ok: false, error: 'المايكات مقفولة حالياً' });
        }
      }

      ensureRoomSeats(data, rid, Math.max(seatIndex, room ? Number(room.mic_count || 8) : 8));
      const targetSeat = data.room_mic_seats.find(
        (s) => String(s.room_id) === rid && Number(s.seat_index) === seatIndex
      );
      if (!targetSeat) return sendJson(res, 404, { ok: false, error: 'المقعد غير موجود' });
      if (Number(targetSeat.is_locked) === 1 && !isOwner && !isStaff && !invitedBy) return sendJson(res, 403, { ok: false, error: 'هذا المايك مقفول' });
      if (targetSeat.user_id && String(targetSeat.user_id) !== uid) {
        return sendJson(res, 409, { ok: false, error: 'المقعد مشغول بمستخدم آخر' });
      }

      // إخلاء أي مقعد سابق لنفس المستخدم تلقائياً (STRICT_SINGLE_SEAT_PER_USER_RULE)
      const prevMicSeat = data.room_mic_seats.find((s) => String(s.room_id) === rid && String(s.user_id) === uid);
      const prevMicIdx = prevMicSeat ? Number(prevMicSeat.seat_index || 0) : 0;
      const prevDownSeat = data.room_mic_seats.find((s) => String(s.room_id) === rid && String(s.user_id) === uid);
      const prevDownIdx = prevDownSeat ? Number(prevDownSeat.seat_index || 0) : 0;
      clearUserMicSeat(data, rid, uid);

      const uObj = data.users.find((x) => String(x.id) === uid || String(x.user_id) === uid) || db.getUserById(uid);
      const resolvedName = String(body.name || (uObj && uObj.name) || 'عضو').trim();
      const resolvedAvatar = String(body.avatar || (uObj && uObj.avatar) || 'icons/default_avatar.jpg').trim();

      targetSeat.seat_id = targetSeat.seat_id || `${rid}_seat_${seatIndex}`;
      targetSeat.user_id = uid;
      targetSeat.name = resolvedName;
      targetSeat.user_name = resolvedName;
      targetSeat.avatar = resolvedAvatar;
      targetSeat.is_muted = isMuted(data, rid, uid) ? 1 : 0;
      targetSeat.is_online = 1;
      targetSeat.is_occupied = 1;

      let member = data.room_members.find((m) => String(m.room_id) === rid && String(m.user_id) === uid);
      const memberRole = isOwner ? 'owner' : (member ? member.role : 'audience');
      if (member) {
        member.seat_index = seatIndex;
        member.name = resolvedName;
        member.user_name = resolvedName;
        member.avatar = resolvedAvatar;
        member.role = memberRole;
      } else {
        data.room_members.push({
          room_id: rid,
          user_id: uid,
          name: resolvedName,
          user_name: resolvedName,
          avatar: resolvedAvatar,
          role: memberRole,
          seat_index: seatIndex,
          is_online: 1,
          joined_at: now,
          last_activity: Date.now()
        });
      }
      db.joinRoomMember(rid, uid, resolvedName, resolvedAvatar, memberRole, seatIndex);
      db.updateRoomMemberSeat(rid, uid, seatIndex, memberRole);
      touchMemberActivity(data, rid, uid);

      writeData(data);
      try {
        const micAction = (prevMicIdx > 0 && prevMicIdx !== seatIndex) ? 'mic_switch' : 'mic_sit';
        db.logRoomActivity(uid, rid, seatIndex, micAction, prevMicIdx > 0 ? `from_${prevMicIdx}` : (invitedBy ? `invited_by_${invitedBy}` : 'direct'));
      } catch (e) {}
      emitRealtimeEvent('room_members_updated', { room_id: rid, online_count: db.getRoomMembersCount(rid) });
      return sendJson(res, 200, { ok: true, msg: 'seat taken', seat_id: targetSeat.seat_id, user_id: uid, seat: targetSeat });
    }

    // إرسال دعوة مايك لمستخدم محدد وحفظها في قاعدة البيانات وإرسالها عبر البث اللحظي (SSE)
    if (pathname === '/api/room/mic/invite' && req.method === 'POST') {
      const targetUid = String(body.target_user_id || body.user_id || '').trim();
      const inviterUid = String(body.invited_by || body.inviter_id || '').trim();
      let seatIndex = Number(body.seat_index || 0);
      if (!rid || !targetUid || !inviterUid) {
        return sendJson(res, 400, { ok: false, error: 'room_id و target_user_id و invited_by مطلوبة' });
      }
      if (targetUid === inviterUid) {
        return sendJson(res, 400, { ok: false, error: 'لا يمكنك إرسال دعوة مايك لنفسك' });
      }
      const room = data.rooms.find((r) => String(r.room_id) === rid);
      const inviterIsOwner = Boolean(room && String(room.owner_id) === inviterUid);
      const inviterRoleEntry = data.room_roles.find((x) => String(x.room_id) === rid && String(x.user_id) === inviterUid);
      const inviterRole = inviterIsOwner ? 'owner' : (inviterRoleEntry ? inviterRoleEntry.role : 'guest');
      if (!['owner', 'super_admin', 'admin', 'invite_manager'].includes(inviterRole)) {
        return sendJson(res, 403, { ok: false, error: 'لا تملك صلاحية دعوة المستخدمين إلى المايك' });
      }
      ensureRoomSeats(data, rid, room ? Number(room.mic_count || 8) : 8);
      const requestedSeat = data.room_mic_seats.find((s) => String(s.room_id) === rid && Number(s.seat_index) === seatIndex);
      if (!requestedSeat || requestedSeat.user_id || Number(requestedSeat.is_locked) === 1) {
        const freeSeat = data.room_mic_seats.find((s) => String(s.room_id) === rid && !s.user_id && Number(s.is_locked) !== 1);
        if (!freeSeat) return sendJson(res, 409, { ok: false, error: 'لا يوجد مقعد فارغ متاح حالياً' });
        seatIndex = Number(freeSeat.seat_index);
      }
      const inviterUser = db.getUserById(inviterUid) || data.users.find((u) => String(u.id) === inviterUid || String(u.user_id) === inviterUid);
      const targetUser = db.getUserById(targetUid) || data.users.find((u) => String(u.id) === targetUid || String(u.user_id) === targetUid);
      const inviterName = String(body.inviter_name || (inviterUser && inviterUser.name) || 'المسؤول').trim();
      const targetUserName = String(body.target_user_name || (targetUser && targetUser.name) || 'مستخدم').trim();
      const roomName = String((room && (room.title || room.room_name)) || `غرفة ${rid}`).trim();

      const invitation = db.createSeatInvitation({
        room_id: rid,
        room_name: roomName,
        seat_index: seatIndex,
        inviter_id: inviterUid,
        inviter_name: inviterName,
        target_user_id: targetUid,
        target_user_name: targetUserName
      });

      try {
        db.logRoomActivity(targetUid, rid, seatIndex, 'mic_invite_sent', `invited_by_${inviterUid}:${invitation ? invitation.id : ''}`);
      } catch (e) {}

      emitRealtimeEvent('mic_invite', {
        invite_id: invitation ? invitation.id : '',
        room_id: rid,
        room_name: roomName,
        target_user_id: targetUid,
        target_user_name: targetUserName,
        invited_by: inviterUid,
        inviter_name: inviterName,
        seat_index: seatIndex,
        seat_id: `${rid}_seat_${seatIndex}`
      });
      return sendJson(res, 200, { ok: true, invite: invitation, room_id: rid, target_user_id: targetUid, seat_index: seatIndex });
    }

    // رد الشخص المدعو بنفسه على دعوة المايك (قبول الصعود أو الرفض) وحفظ النتيجة في قاعدة البيانات
    if (pathname === '/api/room/mic/invite/respond' && req.method === 'POST') {
      const inviteId = String(body.invite_id || '').trim();
      const uid = String(body.user_id || body.target_user_id || '').trim();
      const action = String(body.action || '').trim().toLowerCase();
      if (!inviteId || !uid || !['accept', 'decline'].includes(action)) {
        return sendJson(res, 400, { ok: false, error: 'invite_id و user_id و action (accept/decline) مطلوبة' });
      }
      const existing = db.getSeatInvitationById(inviteId);
      if (!existing) {
        return sendJson(res, 404, { ok: false, error: 'الدعوة غير موجودة' });
      }
      if (String(existing.target_user_id) !== uid) {
        return sendJson(res, 403, { ok: false, error: 'لا يحق إلا للشخص المدعو نفسه قبول أو رفض الدعوة' });
      }
      if (existing.status !== 'pending') {
        return sendJson(res, 409, { ok: false, error: 'تم الرد على هذه الدعوة مسبقاً', invite: existing });
      }

      const updatedInvite = db.respondToSeatInvitation(inviteId, uid, action);
      const inviteRid = String(existing.room_id);

      if (action === 'decline') {
        try {
          db.logRoomActivity(uid, inviteRid, Number(existing.seat_index || 0), 'mic_invite_declined', `invite_${inviteId}_by_${existing.inviter_id}`);
        } catch (e) {}
        emitRealtimeEvent('mic_invite_responded', {
          invite_id: inviteId,
          room_id: inviteRid,
          target_user_id: uid,
          target_user_name: existing.target_user_name,
          invited_by: existing.inviter_id,
          seat_index: Number(existing.seat_index || 0),
          status: 'declined'
        });
        return sendJson(res, 200, { ok: true, status: 'declined', invite: updatedInvite });
      }

      // action === 'accept': تصعيد الشخص المدعو على المقعد في قاعدة البيانات والسيرفر
      const room = data.rooms.find((r) => String(r.room_id) === inviteRid);
      ensureRoomSeats(data, inviteRid, room ? Number(room.mic_count || 8) : 8);
      let seatIndex = Number(existing.seat_index || 1);
      let targetSeat = data.room_mic_seats.find((s) => String(s.room_id) === inviteRid && Number(s.seat_index) === seatIndex);
      if (!targetSeat || (targetSeat.user_id && String(targetSeat.user_id) !== uid) || Number(targetSeat.is_locked) === 1) {
        const freeSeat = data.room_mic_seats.find((s) => String(s.room_id) === inviteRid && !s.user_id && Number(s.is_locked) !== 1);
        if (!freeSeat) {
          return sendJson(res, 409, { ok: false, error: 'المقعد غير متاح حالياً' });
        }
        targetSeat = freeSeat;
        seatIndex = Number(freeSeat.seat_index);
      }

      const prevMicSeat = data.room_mic_seats.find((s) => String(s.room_id) === inviteRid && String(s.user_id) === uid);
      const prevMicIdx = prevMicSeat ? Number(prevMicSeat.seat_index || 0) : 0;
      clearUserMicSeat(data, inviteRid, uid);

      const userProfile = db.getUserById(uid) || data.users.find((u) => String(u.id) === uid || String(u.user_id) === uid);
      const resolvedName = String((userProfile && userProfile.name) || existing.target_user_name || 'مستخدم').trim();
      const resolvedAvatar = String((userProfile && userProfile.avatar) || 'icons/default_avatar.jpg').trim();

      targetSeat.user_id = uid;
      targetSeat.name = resolvedName;
      targetSeat.user_name = resolvedName;
      targetSeat.avatar = resolvedAvatar;
      targetSeat.is_online = 1;
      targetSeat.is_muted = 0;

      const isOwner = Boolean(room && String(room.owner_id) === uid);
      const existingDbRole = db.getRoomUserRole(inviteRid, uid);
      let member = data.room_members.find((m) => String(m.room_id) === inviteRid && String(m.user_id) === uid);
      const memberRole = isOwner
        ? 'owner'
        : ((existingDbRole && ['owner', 'super_admin', 'admin', 'invite_manager', 'member'].includes(existingDbRole.role))
            ? existingDbRole.role
            : 'guest');
      if (member) {
        member.seat_index = seatIndex;
        member.name = resolvedName;
        member.user_name = resolvedName;
        member.avatar = resolvedAvatar;
        member.role = memberRole;
      } else {
        data.room_members.push({
          room_id: inviteRid,
          user_id: uid,
          name: resolvedName,
          user_name: resolvedName,
          avatar: resolvedAvatar,
          role: memberRole,
          seat_index: seatIndex,
          is_online: 1,
          joined_at: new Date().toISOString(),
          last_activity: Date.now()
        });
      }
      db.joinRoomMember(inviteRid, uid, resolvedName, resolvedAvatar, memberRole, seatIndex);
      db.updateRoomMemberSeat(inviteRid, uid, seatIndex, memberRole);
      touchMemberActivity(data, inviteRid, uid);
      writeData(data);

      try {
        db.logRoomActivity(uid, inviteRid, seatIndex, 'mic_invite_accepted', prevMicIdx > 0 ? `from_${prevMicIdx}_invite_${inviteId}` : `invited_by_${existing.inviter_id}`);
      } catch (e) {}

      emitRealtimeEvent('room_members_updated', { room_id: inviteRid, online_count: db.getRoomMembersCount(inviteRid) });
      emitRealtimeEvent('mic_invite_responded', {
        invite_id: inviteId,
        room_id: inviteRid,
        target_user_id: uid,
        target_user_name: resolvedName,
        invited_by: existing.inviter_id,
        seat_index: seatIndex,
        status: 'accepted'
      });

      return sendJson(res, 200, { ok: true, status: 'accepted', invite: updatedInvite, seat_index: seatIndex, seat: targetSeat });
    }

    // النزول من المايك (الانتقال للجمهور) — يخص المستخدم المحدد فقط مع التحقق من الصلاحية
    if (pathname === '/api/room/down-mic') {
      const uid = String(body.user_id || '').trim();
      const actorUid = String(body.admin_id || body.actor_id || uid).trim();
      if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
      const room = data.rooms.find((r) => String(r.room_id) === rid);
      if (actorUid !== uid) {
        const actorIsOwner = Boolean(room && String(room.owner_id) === actorUid);
        const actorDbRole = db.getRoomUserRole(rid, actorUid);
        const actorRoleEntry = data.room_roles.find((x) => String(x.room_id) === rid && String(x.user_id) === actorUid);
        const actorRole = actorIsOwner ? 'owner' : ((actorDbRole && actorDbRole.role) || (actorRoleEntry ? actorRoleEntry.role : 'guest'));
        if (!['owner', 'super_admin', 'admin', 'moderator'].includes(actorRole)) {
          return sendJson(res, 403, { ok: false, error: 'المستخدم العادي ممنوع من إنزال أي شخص من المايك' });
        }
        if (room && String(room.owner_id) === uid) {
          return sendJson(res, 403, { ok: false, error: 'لا يمكن إنزال صاحب الغرفة من المايك' });
        }
      }
      const prevDownSeat = data.room_mic_seats.find((s) => String(s.room_id) === rid && String(s.user_id) === uid);
      const prevDownIdx = prevDownSeat ? Number(prevDownSeat.seat_index || 0) : 0;
      clearUserMicSeat(data, rid, uid);
      const dbUserRole = db.getRoomUserRole(rid, uid);
      const dataRoleEntry = data.room_roles.find((x) => String(x.room_id) === rid && String(x.user_id) === uid);
      const isRoomOwnerTarget = Boolean(room && String(room.owner_id) === uid);
      const preservedRole = isRoomOwnerTarget
        ? 'owner'
        : ((dbUserRole && ['owner', 'super_admin', 'admin', 'invite_manager', 'member'].includes(dbUserRole.role))
            ? dbUserRole.role
            : ((dataRoleEntry && ['owner', 'super_admin', 'admin', 'invite_manager', 'member'].includes(dataRoleEntry.role))
                ? dataRoleEntry.role
                : 'guest'));

      const member = data.room_members.find((m) => String(m.room_id) === rid && String(m.user_id) === uid);
      if (member) {
        member.seat_index = 0;
        member.role = preservedRole;
      }
      db.updateRoomMemberSeat(rid, uid, 0, preservedRole);
      if (actorUid !== uid && preservedRole === 'guest') {
        try {
          db.db.prepare("UPDATE seat_invitations SET status = 'expired', updated_at = ? WHERE room_id = ? AND target_user_id = ? AND status = 'pending'").run(now, rid, uid);
        } catch (e) {}
      }
      touchMemberActivity(data, rid, body.admin_id || uid);
      logModeration(data, rid, body.admin_id || uid, uid, 'down_mic');
      writeData(data);
      try { db.logRoomActivity(uid, rid, prevDownIdx, 'mic_leave', actorUid !== uid ? `by_${actorUid}` : 'self'); } catch (e) {}
      emitRealtimeEvent('room_seat_left', { room_id: rid, user_id: uid });
      emitRealtimeEvent('room_members_updated', { room_id: rid, online_count: db.getRoomMembersCount(rid) });
      return sendJson(res, 200, { ok: true, msg: 'down mic success', user_id: uid });
    }

    // فتح وقفل المايك (مقعد محدد أو كل المايكات)
    if (pathname === '/api/room/mic/lock' || pathname === '/api/room/mic/unlock') {
      const locking = pathname.endsWith('/lock');
      const seatIndex = body.seat_index !== undefined ? Number(body.seat_index) : null;
      const room = data.rooms.find((r) => String(r.room_id) === rid);
      ensureRoomSeats(data, rid, room ? room.mic_count : 8);

      data.room_mic_seats.forEach((s) => {
        if (String(s.room_id) === rid && (seatIndex === null || Number(s.seat_index) === seatIndex)) {
          s.is_locked = locking ? 1 : 0;
          const isSeatOwner = Boolean(room && s.user_id && String(s.user_id) === String(room.owner_id));
          if (locking && s.user_id && !(seatIndex === null && isSeatOwner)) {
            const kickedUid = String(s.user_id);
            const m = data.room_members.find((x) => String(x.room_id) === rid && String(x.user_id) === kickedUid);
            if (m) { m.seat_index = 0; m.role = 'audience'; }
            db.updateRoomMemberSeat(rid, kickedUid, 0, 'audience');
            s.user_id = null;
            s.name = null;
            s.user_name = null;
            s.avatar = null;
            s.is_online = 0;
          }
        }
      });
      if (seatIndex === null && room) {
        room.mic_access = locking ? 'locked' : 'open';
        room.version = Number(room.version || 0) + 1;
        room.updated_at = now;
      }

      touchMemberActivity(data, rid, body.admin_id || body.user_id || '');
      logModeration(data, rid, body.admin_id, '', locking ? 'lock_mic' : 'unlock_mic', `seat=${seatIndex ?? 'all'}`);
      writeData(data);
      try {
        const micAction = (prevMicIdx > 0 && prevMicIdx !== seatIndex) ? 'mic_switch' : 'mic_sit';
        db.logRoomActivity(uid, rid, seatIndex, micAction, prevMicIdx > 0 ? `from_${prevMicIdx}` : (invitedBy ? `invited_by_${invitedBy}` : 'direct'));
      } catch (e) {}
      emitRealtimeEvent('room_members_updated', { room_id: rid, online_count: db.getRoomMembersCount(rid) });
      return sendJson(res, 200, { ok: true, locked: locking, seat_index: seatIndex });
    }

    // كتم وفك كتم المايك
    if (pathname === '/api/room/mute' || pathname === '/api/room/unmute') {
      const muting = pathname.endsWith('/mute');
      const uid = String(body.user_id || '');
      data.room_mutes = data.room_mutes.filter((m) => !(String(m.room_id) === rid && String(m.user_id) === uid));
      if (muting) {
        data.room_mutes.push({
          room_id: rid,
          user_id: uid,
          admin_id: String(body.admin_id || '1001'),
          reason: String(body.reason || ''),
          is_muted: 1,
          muted_at: now,
        });
      }
      data.room_mic_seats.forEach((s) => {
        if (String(s.room_id) === rid && String(s.user_id) === uid) s.is_muted = muting ? 1 : 0;
      });
      touchMemberActivity(data, rid, body.admin_id || uid);
      logModeration(data, rid, body.admin_id, uid, muting ? 'mute' : 'unmute', body.reason);
      writeData(data);
      return sendJson(res, 200, { ok: true, is_muted: muting });
    }

    // طرد من الغرفة
    if (pathname === '/api/room/kick') {
      const uid = String(body.user_id || '');
      const mins = Math.max(1, Number(body.duration_minutes || 30));
      const expiresAt = new Date(Date.now() + mins * 60 * 1000).toISOString();
      data.room_kicks = data.room_kicks.filter((k) => !(String(k.room_id) === rid && String(k.user_id) === uid));
      data.room_kicks.push({
        room_id: rid,
        user_id: uid,
        admin_id: String(body.admin_id || '1001'),
        reason: String(body.reason || ''),
        duration_minutes: mins,
        kicked_at: now,
        expires_at: expiresAt,
      });
      removeUserFromRoomAndMic(data, rid, uid);
      logModeration(data, rid, body.admin_id, uid, 'kick', body.reason);
      writeData(data);
      return sendJson(res, 200, { ok: true, msg: 'kicked', expires_at: expiresAt });
    }

    // حظر وفك حظر من الغرفة
    if (pathname === '/api/room/ban' || pathname === '/api/room/unban') {
      const banning = pathname.endsWith('/ban');
      const uid = String(body.user_id || '');
      data.room_bans = data.room_bans.filter((b) => !(String(b.room_id) === rid && String(b.user_id) === uid));
      if (banning) {
        data.room_bans.push({
          room_id: rid,
          user_id: uid,
          admin_id: String(body.admin_id || '1001'),
          reason: String(body.reason || ''),
          created_at: now,
        });
        removeUserFromRoomAndMic(data, rid, uid);
      }
      logModeration(data, rid, body.admin_id, uid, banning ? 'ban' : 'unban', body.reason);
      writeData(data);
      return sendJson(res, 200, { ok: true, banned: banning });
    }

    // تعيين دور في الغرفة (مالك / مسؤول / مشرف / مدير الدعوات / عضو / زائر) - دور واحد فقط لكل شخص
    if (pathname === '/api/room/roles/set' || pathname === '/api/room/member/remove') {
      const uid = String(body.user_id || '').trim();
      const role = pathname === '/api/room/member/remove' ? 'guest' : String(body.role || 'member').trim();
      const actorUid = String(body.actor_id || body.admin_id || body.assigned_by || '').trim();
      if (!rid || !uid || !['owner', 'super_admin', 'admin', 'invite_manager', 'member', 'guest'].includes(role)) {
        return sendJson(res, 400, { ok: false, error: 'بيانات الدور غير صحيحة' });
      }
      if (actorUid) {
        const room = data.rooms.find((r) => String(r.room_id) === rid);
        const actorIsOwner = Boolean(room && String(room.owner_id) === actorUid);
        const actorDbRole = db.getRoomUserRole(rid, actorUid);
        const actorDataRole = data.room_roles.find((x) => String(x.room_id) === rid && String(x.user_id) === actorUid);
        const actorRole = actorIsOwner ? 'owner' : ((actorDbRole && actorDbRole.role) || (actorDataRole && actorDataRole.role) || 'guest');
        if ((role === 'super_admin' || role === 'admin') && actorRole !== 'owner') {
          return sendJson(res, 403, { ok: false, error: 'تعيين المشرف والمشرف الفائق متاح لصاحب الغرفة فقط' });
        }
        if (role === 'invite_manager' && !['owner', 'super_admin'].includes(actorRole)) {
          return sendJson(res, 403, { ok: false, error: 'تعيين مدير الدعوات متاح لصاحب الغرفة والمشرف الفائق فقط' });
        }
        if (role === 'guest' && !['owner', 'super_admin', 'admin'].includes(actorRole)) {
          return sendJson(res, 403, { ok: false, error: 'إلغاء العضوية متاح لصاحب الغرفة والمسؤولين فقط' });
        }
      }
      data.room_roles = data.room_roles.filter((x) => !(String(x.room_id) === rid && String(x.user_id) === uid));
      data.room_roles.push({ room_id: rid, user_id: uid, role, updated_at: now });
      db.setRoomUserRole(rid, uid, role, actorUid || uid);
      const member = data.room_members.find((m) => String(m.room_id) === rid && String(m.user_id) === uid);
      if (role === 'guest') {
        clearUserMicSeat(data, rid, uid);
      }
      if (member) {
        member.role = role;
        if (role === 'guest') member.seat_index = 0;
        try { db.updateRoomMemberSeat(rid, uid, role === 'guest' ? 0 : Number(member.seat_index || 0), role); } catch (e) {}
      }
      if (role === 'member' || role === 'guest') {
        try { db.logRoomActivity(uid, rid, 0, role === 'guest' ? 'member_removed' : 'role_demoted', actorUid ? `by_${actorUid}` : 'demoted'); } catch (e) {}
      }
      writeData(data);
      emitRealtimeEvent('room_updated', { room_id: rid });
      emitRealtimeEvent('room_members_updated', { room_id: rid, online_count: db.getRoomMembersCount(rid) });
      if (role === 'member' || role === 'guest') {
        emitRealtimeEvent('role_demoted', { room_id: rid, user_id: uid, role, by: actorUid });
      }
      return sendJson(res, 200, { ok: true, room_id: rid, user_id: uid, role });
    }

    // إرسال رسالة دعوة تعيين منصب أو دعوة عضو عبر الرسائل وحفظها في قاعدة البيانات
    if ((pathname === '/api/room/role-invite' || pathname === '/api/room/member-invite') && req.method === 'POST') {
      const targetUid = String(body.target_user_id || body.user_id || '').trim();
      const inviterUid = String(body.invited_by || body.inviter_id || '').trim();
      const role = pathname === '/api/room/member-invite' ? 'member' : String(body.role || '').trim();
      if (!rid || !targetUid || !inviterUid || !['super_admin', 'admin', 'invite_manager', 'member'].includes(role)) {
        return sendJson(res, 400, { ok: false, error: 'room_id و target_user_id و invited_by و role مطلوبة' });
      }
      if (targetUid === inviterUid) {
        return sendJson(res, 400, { ok: false, error: 'لا يمكنك إرسال دعوة لنفسك' });
      }

      const room = data.rooms.find((r) => String(r.room_id) === rid);
      const inviterIsOwner = Boolean(room && String(room.owner_id) === inviterUid);
      const inviterDbRole = db.getRoomUserRole(rid, inviterUid);
      const inviterRoleEntry = data.room_roles.find((x) => String(x.room_id) === rid && String(x.user_id) === inviterUid);
      const inviterRole = inviterIsOwner ? 'owner' : ((inviterDbRole && inviterDbRole.role) || (inviterRoleEntry ? inviterRoleEntry.role : 'guest'));

      if (role === 'super_admin' && inviterRole !== 'owner') {
        return sendJson(res, 403, { ok: false, error: 'تعيين المشرف الفائق متاح لصاحب الغرفة فقط' });
      }
      if (role === 'admin' && inviterRole !== 'owner') {
        return sendJson(res, 403, { ok: false, error: 'تعيين المشرف متاح لصاحب الغرفة فقط' });
      }
      if (role === 'invite_manager' && !['owner', 'super_admin'].includes(inviterRole)) {
        return sendJson(res, 403, { ok: false, error: 'تعيين مدير الدعوات متاح لصاحب الغرفة والمشرف الفائق فقط' });
      }
      if (role === 'member' && !['owner', 'super_admin', 'admin'].includes(inviterRole)) {
        return sendJson(res, 403, { ok: false, error: 'دعوة عضو متاحة لصاحب الغرفة والمسؤولين فقط' });
      }

      const roleLabels = {
        super_admin: 'مشرف فائق',
        admin: 'مشرف',
        invite_manager: 'إدارة الدعوات',
        member: 'عضو في الغرفة'
      };
      const roleLabel = roleLabels[role] || role;
      const inviterUser = db.getUserById(inviterUid) || data.users.find((u) => String(u.id) === inviterUid || String(u.user_id) === inviterUid);
      const targetUser = db.getUserById(targetUid) || data.users.find((u) => String(u.id) === targetUid || String(u.user_id) === targetUid);
      const inviterName = String(body.inviter_name || (inviterUser && inviterUser.name) || 'صاحب الغرفة').trim();
      const targetUserName = String(body.target_user_name || (targetUser && targetUser.name) || 'مستخدم').trim();
      const roomName = String((room && (room.title || room.room_name)) || `غرفة ${rid}`).trim();

      const invitation = db.createRoleInvitation({
        room_id: rid,
        room_name: roomName,
        role,
        role_label: roleLabel,
        inviter_id: inviterUid,
        inviter_name: inviterName,
        target_user_id: targetUid,
        target_user_name: targetUserName
      });

      const msgContent = `دعاك ${inviterName} لتولي منصب (${roleLabel}) في غرفة "${roomName}"`;
      let savedMsg = null;
      try {
        savedMsg = db.insertMessage({
          room_id: rid,
          sender_id: inviterUid,
          sender_name: inviterName,
          sender_avatar: (inviterUser && inviterUser.avatar) || 'icons/default_avatar.jpg',
          receiver_id: targetUid,
          msg_type: 'role_invite',
          content: msgContent,
          meta: {
            invite_id: invitation ? invitation.id : '',
            role,
            role_label: roleLabel,
            room_id: rid,
            room_name: roomName
          }
        });
      } catch (e) {}

      try {
        db.logRoomActivity(targetUid, rid, 0, 'role_invite_sent', `role=${role};by=${inviterUid};invite=${invitation ? invitation.id : ''}`);
      } catch (e) {}

      emitRealtimeEvent('role_invite', {
        invite_id: invitation ? invitation.id : '',
        room_id: rid,
        room_name: roomName,
        role,
        role_label: roleLabel,
        inviter_id: inviterUid,
        inviter_name: inviterName,
        target_user_id: targetUid,
        target_user_name: targetUserName,
        message_id: savedMsg ? savedMsg.id : null
      });
      if (savedMsg) {
        emitRealtimeEvent('message_created', { message: savedMsg });
      }
      return sendJson(res, 200, { ok: true, invite: invitation, message: savedMsg });
    }

    // رد الشخص المدعو بنفسه على دعوة المنصب (موافقة أو رفض) وتطبيق الصلاحيات تلقائياً عند الموافقة
    if (pathname === '/api/room/role-invite/respond' && req.method === 'POST') {
      const inviteId = String(body.invite_id || '').trim();
      const uid = String(body.user_id || body.target_user_id || '').trim();
      const action = String(body.action || '').trim().toLowerCase();
      if (!inviteId || !uid || !['accept', 'decline'].includes(action)) {
        return sendJson(res, 400, { ok: false, error: 'invite_id و user_id و action (accept/decline) مطلوبة' });
      }
      const existing = db.getRoleInvitationById(inviteId);
      if (!existing) {
        return sendJson(res, 404, { ok: false, error: 'دعوة المنصب غير موجودة' });
      }
      if (String(existing.target_user_id) !== uid) {
        return sendJson(res, 403, { ok: false, error: 'لا يحق إلا للشخص المدعو نفسه قبول أو رفض دعوة المنصب' });
      }
      if (existing.status !== 'pending') {
        return sendJson(res, 409, { ok: false, error: 'تم الرد على هذه الدعوة مسبقاً', invite: existing });
      }

      const updatedInvite = db.respondToRoleInvitation(inviteId, uid, action);
      const inviteRid = String(existing.room_id);

      if (action === 'decline') {
        try {
          db.logRoomActivity(uid, inviteRid, 0, 'role_invite_declined', `role=${existing.role};invite=${inviteId}`);
        } catch (e) {}
        emitRealtimeEvent('role_invite_responded', {
          invite_id: inviteId,
          room_id: inviteRid,
          room_name: existing.room_name,
          role: existing.role,
          role_label: existing.role_label,
          inviter_id: existing.inviter_id,
          target_user_id: uid,
          target_user_name: existing.target_user_name,
          status: 'declined'
        });
        return sendJson(res, 200, { ok: true, status: 'declined', invite: updatedInvite });
      }

      // action === 'accept': تطبيق المنصب الواحد فقط وشروطه وصلاحياته في السيرفر وقاعدة البيانات
      const nextRole = String(existing.role || 'member');
      data.room_roles = data.room_roles.filter((x) => !(String(x.room_id) === inviteRid && String(x.user_id) === uid));
      data.room_roles.push({ room_id: inviteRid, user_id: uid, role: nextRole, updated_at: now });
      db.setRoomUserRole(inviteRid, uid, nextRole, existing.inviter_id);

      const member = data.room_members.find((m) => String(m.room_id) === inviteRid && String(m.user_id) === uid);
      if (member) {
        member.role = nextRole;
        try {
          db.updateRoomMemberSeat(inviteRid, uid, Number(member.seat_index || 0), nextRole);
        } catch (e) {}
      } else {
        const userObj = db.getUserById(uid) || data.users.find((u) => String(u.id) === uid || String(u.user_id) === uid);
        const uName = (userObj && userObj.name) || existing.target_user_name || 'مستخدم';
        const uAv = (userObj && userObj.avatar) || 'icons/default_avatar.jpg';
        try {
          db.joinRoomMember(inviteRid, uid, uName, uAv, nextRole, 0);
        } catch (e) {}
      }

      logModeration(data, inviteRid, existing.inviter_id, uid, `accept_${nextRole}`);
      writeData(data);

      try {
        db.logRoomActivity(uid, inviteRid, 0, 'role_invite_accepted', `role=${nextRole};invite=${inviteId}`);
      } catch (e) {}

      emitRealtimeEvent('room_updated', { room_id: inviteRid });
      emitRealtimeEvent('room_members_updated', { room_id: inviteRid, online_count: db.getRoomMembersCount(inviteRid) });
      emitRealtimeEvent('role_invite_responded', {
        invite_id: inviteId,
        room_id: inviteRid,
        room_name: existing.room_name,
        role: nextRole,
        role_label: existing.role_label,
        inviter_id: existing.inviter_id,
        target_user_id: uid,
        target_user_name: existing.target_user_name,
        status: 'accepted'
      });

      return sendJson(res, 200, { ok: true, status: 'accepted', role: nextRole, invite: updatedInvite });
    }

    // إرسال هدية في صندوق الهدايا وحفظها في السيرفر
    if (pathname === '/api/room/gift/send' || pathname === '/api/room/send-gift' || pathname === '/api/room/gift/record') {
      const senderId = String(body.sender_id || body.user_id || '1001').trim();
      const receiverId = String(body.receiver_id || body.target_id || '').trim();
      const giftName = String(body.gift_name || 'هدية').trim();
      const quantity = Math.max(1, Number(body.quantity || 1));
      const totalCoins = Math.max(0, Number(body.total_coins || body.coins || 0));
      const diamondsEarned = Math.max(0, Math.floor(Number(body.diamonds ?? totalCoins)));
      const mode = String(body.distribution_mode || body.mode || 'single').trim();

      let sender = data.users.find((u) => String(u.id) === senderId || String(u.user_id) === senderId) || usersDb.getUserById(senderId);
      if (!sender) {
        return sendJson(res, 404, { ok: false, error: 'حساب المرسل غير موجود' });
      }
      const senderCurrentCoins = Math.max(0, Number(sender.coins || 0));
      if (totalCoins > 0 && senderCurrentCoins < totalCoins) {
        return sendJson(res, 400, { ok: false, error: 'رصيد الكوينز غير كافٍ', coins: senderCurrentCoins });
      }

      // خصم الكوينز من حساب المرسل
      sender.coins = Math.max(0, senderCurrentCoins - totalCoins);
      sender.version = Number(sender.version || 0) + 1;
      sender.updated_at = now;
      usersDb.upsertUser(sender);
      if (!data.users.some((u) => String(u.id) === senderId || String(u.user_id) === senderId)) {
        data.users.push(sender);
      }

      // إضافة الماسات مباشرة في حساب المستلم (وليس في البنك)
      let receiver = receiverId
        ? (data.users.find((u) => String(u.id) === receiverId || String(u.user_id) === receiverId) || usersDb.getUserById(receiverId))
        : null;
      if (receiver) {
        receiver.diamonds = Math.max(0, Number(receiver.diamonds || 0)) + diamondsEarned;
        receiver.version = Number(receiver.version || 0) + 1;
        receiver.updated_at = now;
        usersDb.upsertUser(receiver);
        if (!data.users.some((u) => String(u.id) === receiverId || String(u.user_id) === receiverId)) {
          data.users.push(receiver);
        }
      }

      // البنك مجرد سجل: من مين؟ لمين؟ كام ماسة؟ امتى؟ (بدون أي رصيد)
      const bankLog = db.recordBankLog({
        from_user_id: senderId,
        to_user_id: receiverId || senderId,
        diamonds: diamondsEarned,
        coins: totalCoins,
        room_id: rid,
        gift_name: giftName,
      });

      const tx = {
        id: `gift_${crypto.randomBytes(4).toString('hex')}`,
        room_id: rid,
        sender_id: senderId,
        receiver_id: receiverId,
        gift_name: giftName,
        quantity,
        total_coins: totalCoins,
        diamonds: diamondsEarned,
        distribution_mode: mode,
        created_at: now,
      };
      data.gift_transactions.push(tx);
      touchMemberActivity(data, rid, senderId);
      if (rid && totalCoins > 0) {
        addRoomPoints(data, rid, totalCoins);
      }
      const activePk = data.room_pk_challenges.find((p) => String(p.room_id) === rid && p.status === 'active');
      if (activePk && totalCoins > 0) {
        if (String(body.team || 'A').toUpperCase() === 'B') activePk.team_b_score = (activePk.team_b_score || 0) + totalCoins;
        else activePk.team_a_score = (activePk.team_a_score || 0) + totalCoins;
      }
      writeData(data);
      emitRealtimeEvent('room_updated', { room_id: rid, gift: tx, pk: activePk || null });
      emitRealtimeEvent('profile_updated', { user_id: senderId, coins: sender.coins });
      if (receiver) emitRealtimeEvent('profile_updated', { user_id: receiverId, diamonds: receiver.diamonds });
      return sendJson(res, 201, {
        ok: true,
        transaction: tx,
        sender_coins: sender.coins,
        receiver_diamonds: receiver ? receiver.diamonds : null,
        bank_log: bankLog,
        pk: activePk || null,
      });
    }

    // بدء أو إيقاف تحدي PK في الغرفة وحفظه في السيرفر
    if (pathname === '/api/room/pk/start') {
      const durationMinutes = Math.max(1, Number(body.duration_minutes || body.duration || 5));
      const mode = String(body.mode || 'cross_room').trim();
      const theme = String(body.theme || 'تحدي PK').trim();
      const endsAt = new Date(Date.now() + durationMinutes * 60 * 1000).toISOString();
      data.room_pk_challenges = data.room_pk_challenges.filter((p) => String(p.room_id) !== rid);
      const pk = {
        room_id: rid,
        owner_id: String(body.owner_id || body.user_id || '1001'),
        mode,
        duration_minutes: durationMinutes,
        theme,
        status: 'active',
        team_a_score: 0,
        team_b_score: 0,
        started_at: now,
        ends_at: endsAt,
      };
      data.room_pk_challenges.push(pk);
      writeData(data);
      emitRealtimeEvent('room_updated', { room_id: rid, pk });
      return sendJson(res, 201, { ok: true, pk });
    }

    if (pathname === '/api/room/pk/stop') {
      data.room_pk_challenges.forEach((p) => {
        if (String(p.room_id) === rid && p.status === 'active') {
          p.status = 'ended';
          p.ended_at = now;
        }
      });
      writeData(data);
      emitRealtimeEvent('room_updated', { room_id: rid, pk: null });
      return sendJson(res, 200, { ok: true });
    }

    // فحص الحظر / الطرد / الكتم
    if (pathname === '/api/room/check-ban') {
      const uid = String(body.user_id || '');
      return sendJson(res, 200, { ok: true, banned: Boolean(isBanned(data, rid, uid)) });
    }
    if (pathname === '/api/room/check-kick') {
      const uid = String(body.user_id || '');
      const kick = isKicked(data, rid, uid);
      return sendJson(res, 200, { ok: true, kicked: Boolean(kick), expires_at: kick ? kick.expires_at : null });
    }
    if (pathname === '/api/room/check-mute') {
      const uid = String(body.user_id || '');
      return sendJson(res, 200, { ok: true, muted: Boolean(isMuted(data, rid, uid)) });
    }

    return sendJson(res, 404, { ok: false, error: 'أمر غير معروف' });
  }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
}

function handleFamilyRoutes(req, res, reqUrl, pathname) {
  if (pathname === '/api/families' && req.method === 'GET') {
    const data = readData();
    const families = data.families
      .filter((f) => !f.is_banned && f.status !== 'banned')
      .map((f) => ({
        ...f,
        members_count: data.family_members.filter((m) => String(m.family_id) === String(f.family_id)).length,
      }));
    return sendJson(res, 200, { ok: true, count: families.length, families });
  }

  if ((pathname === '/api/families' || pathname === '/api/families/create') && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const name = String(body.name || '').trim();
      const type = String(body.type || 'الدولة').trim();
      const description = String(body.description || '').trim();
      const avatar = String(body.avatar || 'icons/default_avatar.jpg').trim();
      const ownerId = String(body.owner_id || body.user_id || '1001').trim();
      const countryId = String(body.country_id || body.country_code || 'EG').trim().toUpperCase();

      if (!name || name.length > 20) {
        return sendJson(res, 400, { ok: false, error: 'يرجى إدخال اسم عائلة في حدود 20 حرف فقط' });
      }
      if (description.length > 200) {
        return sendJson(res, 400, { ok: false, error: 'تعريف العائلة يجب أن يكون في حدود 200 حرف' });
      }

      const data = readData();
      const chosenFamCountry = resolveCountry(body.country_id ?? body.country_code ?? body.country, data.countries) || data.countries[0];
      const usedNums = new Set(data.families.map((f) => Number(f.family_number || 0)).filter((n) => n >= 1001));
      let nextNum = 1001;
      while (usedNums.has(nextNum)) nextNum += 1;
      const now = new Date().toISOString();
      const familyId = String(nextNum);
      const savedAvatar = saveFamilyAvatarFile(familyId, avatar);

      const family = {
        family_id: familyId,
        family_number: nextNum,
        name,
        avatar: savedAvatar,
        type,
        description,
        owner_id: ownerId,
        country_id: chosenFamCountry.id,
        country_code: chosenFamCountry.code,
        country_name: chosenFamCountry.name,
        country_flag: chosenFamCountry.flag,
        created_at: now,
      };
      data.families.push(family);
      db.upsertFamilyMember(familyId, ownerId, 'owner', now);
      data.family_members.push({
        id: `fm_${familyId}_${ownerId}`,
        family_id: familyId,
        user_id: ownerId,
        role: 'owner',
        joined_at: now,
      });
      writeData(data);
      emitRealtimeEvent('family_created', { family });
      return sendJson(res, 201, { ok: true, id: familyId, family_id: familyId, family_number: nextNum, family });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const mFamRest = pathname.match(/^\/api\/families\/([^/]+)$/);
  if (mFamRest && !['create', 'my-family'].includes(mFamRest[1])) {
    const targetFamId = decodeURIComponent(mFamRest[1]);
    if (req.method === 'PUT') {
      return parseBody(req).then((body) => {
        const data = readData();
        const idx = data.families.findIndex((f) => String(f.family_id) === targetFamId || String(f.id) === targetFamId);
        if (idx === -1) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
        const existing = data.families[idx];
        const updated = {
          ...existing,
          ...body,
          id: String(existing.family_id),
          family_id: String(existing.family_id),
          updated_at: new Date().toISOString(),
        };
        if (body.avatar) updated.avatar = saveFamilyAvatarFile(existing.family_id, body.avatar);
        data.families[idx] = updated;
        writeData(data);
        emitRealtimeEvent('family_updated', { family: updated });
        return sendJson(res, 200, { ok: true, id: updated.family_id, family: updated });
      }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
    }
    if (req.method === 'DELETE') {
      const data = readData();
      const before = data.families.length;
      data.families = data.families.filter((f) => String(f.family_id) !== targetFamId && String(f.id) !== targetFamId);
      if (data.families.length === before) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
      data.family_members = data.family_members.filter((m) => String(m.family_id) !== targetFamId);
      writeData(data);
      emitRealtimeEvent('family_deleted', { family_id: targetFamId });
      return sendJson(res, 200, { ok: true, deleted: true, id: targetFamId });
    }
  }

  const mUpdate = pathname.match(/^\/api\/families\/([^/]+)\/update$/);
  if ((mUpdate || pathname === '/api/family/update') && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const fid = mUpdate
        ? decodeURIComponent(mUpdate[1])
        : String(body.family_id || body.family_code || '').trim();
      if (!fid) return sendJson(res, 400, { ok: false, error: 'family_id مطلوب' });

      const data = readData();
      const family = data.families.find((f) => String(f.family_id) === fid || String(f.family_number) === fid);
      if (!family) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });

      if (body.family_name !== undefined || body.name !== undefined) {
        family.name = String(body.family_name ?? body.name).replace('👑', '').trim().slice(0, 20);
      }
      if (body.family_icon !== undefined || body.avatar !== undefined) {
        family.avatar = saveFamilyAvatarFile(family.family_id, body.family_icon ?? body.avatar);
      }
      if (body.family_bio !== undefined || body.description !== undefined) {
        family.description = String(body.family_bio ?? body.description).trim().slice(0, 200);
      }
      if (body.family_type !== undefined || body.type !== undefined) {
        family.type = String(body.family_type ?? body.type).trim();
      }
      if (body.country_id !== undefined || body.country_code !== undefined) {
        family.country_id = String(body.country_id ?? body.country_code).trim().toUpperCase();
      }

      // تسجيل أي خانة/معلومة إضافية غير مسجلة مسبقاً في السيرفر تلقائياً
      const reserved = new Set(['family_id', 'family_code', 'user_id', 'owner_id']);
      for (const [k, v] of Object.entries(body)) {
        if (reserved.has(k) || v === undefined) continue;
        if (k === 'family_icon' || k === 'avatar') continue;
        family[k] = v;
      }
      family.updated_at = new Date().toISOString();

      writeData(data);
      return sendJson(res, 200, { ok: true, family });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const mAvatar = pathname.match(/^\/api\/families\/([^/]+)\/avatar$/);
  if (mAvatar && req.method === 'POST') {
    const fid = decodeURIComponent(mAvatar[1]);
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.owner_id || '').trim();
      const data = readData();
      const family = data.families.find((f) => String(f.family_id) === fid);
      if (!family) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
      if (uid && String(family.owner_id) !== uid) {
        return sendJson(res, 403, { ok: false, error: 'فقط صاحب العائلة يمكنه تغيير الصورة' });
      }
      const savedAvatar = saveFamilyAvatarFile(fid, body.avatar);
      family.avatar = savedAvatar;
      writeData(data);
      return sendJson(res, 200, { ok: true, avatar: savedAvatar, family });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/families/my-family' && req.method === 'GET') {
    const uid = String(reqUrl.searchParams.get('uid') || reqUrl.searchParams.get('user_id') || '1001').trim();
    const data = readData();
    let family = data.families.find((f) => String(f.owner_id) === uid && !f.is_banned && f.status !== 'banned') || null;
    if (!family) {
      const mem = data.family_members.find((m) => String(m.user_id) === uid);
      if (mem) {
        family = data.families.find((f) => String(f.family_id) === String(mem.family_id) && !f.is_banned && f.status !== 'banned') || null;
      }
    }
    if (family) {
      const membersCount = data.family_members.filter((m) => String(m.family_id) === String(family.family_id)).length;
      const famMsgs = data.family_messages
        .filter((m) => String(m.family_id) === String(family.family_id))
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      const lastGiftMsg = famMsgs.find((m) => m.message_type === 'gift' || String(m.message_text || '').includes('🎁') || String(m.message_text || '').includes('هدية'));
      const lastGiftText = lastGiftMsg
        ? String(lastGiftMsg.message_text)
        : (family.last_gift_text || 'لا توجد هدايا مرسلة لأفراد العائلة بعد');
      return sendJson(res, 200, {
        ok: true,
        has_family: true,
        family,
        members_count: membersCount,
        last_gift_text: lastGiftText,
      });
    }
    return sendJson(res, 200, { ok: true, has_family: false, family: null, members_count: 0 });
  }

  const mDetail = pathname.match(/^\/api\/families\/([^/]+)$/);
  if (mDetail && req.method === 'GET') {
    const fid = decodeURIComponent(mDetail[1]);
    const data = readData();
    const family = data.families.find((f) => String(f.family_id) === fid || String(f.family_number) === fid);
    if (!family) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
    if (family.is_banned || family.status === 'banned') {
      return sendJson(res, 403, { ok: false, error: 'هذه العائلة محظورة' });
    }
    const reqUid = String(reqUrl.searchParams.get('uid') || reqUrl.searchParams.get('user_id') || '').trim();
    const dbMembers = db.getFamilyMembersList(family.family_id);
    const members = dbMembers.length > 0 ? dbMembers : data.family_members.filter((m) => String(m.family_id) === String(family.family_id));
    const myRole = reqUid ? db.getFamilyMemberRole(family.family_id, reqUid) : null;
    const pendingRequestsCount = (myRole === 'owner' || myRole === 'super_admin')
      ? db.getFamilyRequests(family.family_id, 'pending').length
      : 0;
    return sendJson(res, 200, {
      ok: true,
      family,
      my_role: myRole,
      pending_requests_count: pendingRequestsCount,
      members_count: members.length,
      members,
    });
  }

  const mJoin = pathname.match(/^\/api\/families\/([^/]+)\/join$/);
  if (mJoin && req.method === 'POST') {
    const fid = decodeURIComponent(mJoin[1]);
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '').trim();
      if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
      const data = readData();
      const family = data.families.find((f) => String(f.family_id) === fid);
      if (!family) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
      if (family.is_banned || family.status === 'banned') {
        return sendJson(res, 403, { ok: false, error: 'هذه العائلة محظورة' });
      }
      const isBannedMember = data.family_banned_members.some((b) => String(b.family_id) === fid && String(b.user_id) === uid);
      if (isBannedMember) {
        return sendJson(res, 403, { ok: false, error: 'تم حظرك من هذه العائلة' });
      }
      const existingRole = db.getFamilyMemberRole(fid, uid);
      if (existingRole) {
        return sendJson(res, 200, { ok: true, already_member: true, role: existingRole, message: 'أنت عضو بالفعل في هذه العائلة' });
      }
      const uObj = data.users.find((x) => String(x.id) === uid || String(x.user_id) === uid);
      const reqName = String(body.user_name || body.name || (uObj && uObj.name) || `مستخدم ${uid}`).trim();
      const reqAvatar = String(body.avatar || (uObj && uObj.avatar) || 'icons/default_avatar.jpg').trim();
      const request = db.createFamilyRequest(fid, uid, reqName, reqAvatar);
      emitRealtimeEvent('family_request_created', { family_id: fid, request });
      return sendJson(res, 201, {
        ok: true,
        pending: true,
        status: 'pending',
        request,
        message: 'تم إرسال طلب الانضمام لصاحب العائلة وبانتظار الموافقة',
      });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  // جلب طلبات الانضمام للعائلة (للمالك والمشرف الفائق فقط)
  const mRequests = pathname.match(/^\/api\/families\/([^/]+)\/requests$/);
  if (mRequests && req.method === 'GET') {
    const fid = decodeURIComponent(mRequests[1]);
    const reqUid = String(reqUrl.searchParams.get('uid') || reqUrl.searchParams.get('user_id') || '').trim();
    const role = reqUid ? db.getFamilyMemberRole(fid, reqUid) : null;
    if (role !== 'owner' && role !== 'super_admin') {
      return sendJson(res, 403, { ok: false, error: 'غير مصرح لك بعرض طلبات الانضمام' });
    }
    const status = reqUrl.searchParams.get('status') || 'pending';
    const requests = db.getFamilyRequests(fid, status);
    return sendJson(res, 200, { ok: true, count: requests.length, requests });
  }

  // قبول أو رفض طلب انضمام للعائلة (للمالك والمشرف الفائق فقط)
  const mReqRespond = pathname.match(/^\/api\/families\/([^/]+)\/requests\/respond$/);
  if (mReqRespond && req.method === 'POST') {
    const fid = decodeURIComponent(mReqRespond[1]);
    return parseBody(req).then((body) => {
      const opUid = String(body.operator_id || body.owner_id || body.uid || '').trim();
      const targetUid = String(body.user_id || '').trim();
      const action = String(body.action || '').trim().toLowerCase();
      if (!opUid || !targetUid || !['accept', 'reject'].includes(action)) {
        return sendJson(res, 400, { ok: false, error: 'operator_id و user_id و action (accept|reject) مطلوبون' });
      }
      const role = db.getFamilyMemberRole(fid, opUid);
      if (role !== 'owner' && role !== 'super_admin') {
        return sendJson(res, 403, { ok: false, error: 'فقط صاحب العائلة أو المشرف الفائق يمكنه قبول أو رفض الطلبات' });
      }
      const updatedReq = db.respondFamilyRequest(fid, targetUid, action);
      if (!updatedReq) return sendJson(res, 404, { ok: false, error: 'طلب الانضمام غير موجود' });
      const data = readData();
      if (action === 'accept' && !data.family_members.some((m) => String(m.family_id) === fid && String(m.user_id) === targetUid)) {
        data.family_members.push({
          id: `fm_${fid}_${targetUid}`,
          family_id: fid,
          user_id: targetUid,
          role: 'member',
          joined_at: new Date().toISOString(),
        });
        writeData(data);
      }
      emitRealtimeEvent('family_request_updated', { family_id: fid, user_id: targetUid, status: updatedReq.status });
      return sendJson(res, 200, { ok: true, status: updatedReq.status, request: updatedReq });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  // إعدادات العائلة (محمي من السيرفر: للمالك والمشرف الفائق فقط)
  const mFamSettings = pathname.match(/^\/api\/families\/([^/]+)\/settings$/);
  if (mFamSettings && req.method === 'GET') {
    const fid = decodeURIComponent(mFamSettings[1]);
    const reqUid = String(reqUrl.searchParams.get('uid') || reqUrl.searchParams.get('user_id') || '').trim();
    const role = reqUid ? db.getFamilyMemberRole(fid, reqUid) : null;
    if (role !== 'owner' && role !== 'super_admin') {
      return sendJson(res, 403, { ok: false, error: 'غير مصرح لك بعرض إعدادات العائلة (للمالك والمشرف الفائق فقط)' });
    }
    const family = db.getFamilyById(fid);
    if (!family) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
    return sendJson(res, 200, { ok: true, role, settings: family });
  }

  // تعيين دور عضو في العائلة (للمالك فقط)
  const mFamRole = pathname.match(/^\/api\/families\/([^/]+)\/members\/role$/);
  if (mFamRole && req.method === 'POST') {
    const fid = decodeURIComponent(mFamRole[1]);
    return parseBody(req).then((body) => {
      const opUid = String(body.operator_id || body.owner_id || body.uid || '').trim();
      const targetUid = String(body.user_id || '').trim();
      const nextRole = String(body.role || 'member').trim();
      if (!['super_admin', 'admin', 'member'].includes(nextRole)) {
        return sendJson(res, 400, { ok: false, error: 'الدور غير صالح' });
      }
      if (db.getFamilyMemberRole(fid, opUid) !== 'owner') {
        return sendJson(res, 403, { ok: false, error: 'فقط صاحب العائلة يمكنه تعيين المشرفين' });
      }
      const member = db.upsertFamilyMember(fid, targetUid, nextRole);
      const data = readData();
      const m = data.family_members.find((x) => String(x.family_id) === fid && String(x.user_id) === targetUid);
      if (m) m.role = nextRole;
      else data.family_members.push(member);
      writeData(data);
      return sendJson(res, 200, { ok: true, member });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  // طرد أو حظر عضو في العائلة (للمالك والمشرف الفائق والمشرف العادي فقط)
  const mFamMod = pathname.match(/^\/api\/families\/([^/]+)\/(kick|ban)$/);
  if (mFamMod && req.method === 'POST') {
    const fid = decodeURIComponent(mFamMod[1]);
    const act = mFamMod[2];
    return parseBody(req).then((body) => {
      const opUid = String(body.operator_id || body.uid || '').trim();
      const targetUid = String(body.user_id || '').trim();
      const opRole = db.getFamilyMemberRole(fid, opUid);
      if (!['owner', 'super_admin', 'admin'].includes(opRole)) {
        return sendJson(res, 403, { ok: false, error: 'غير مصرح لك بالطرد أو الحظر' });
      }
      if (db.getFamilyMemberRole(fid, targetUid) === 'owner') {
        return sendJson(res, 403, { ok: false, error: 'لا يمكن طرد أو حظر صاحب العائلة' });
      }
      db.removeFamilyMember(fid, targetUid);
      const data = readData();
      data.family_members = data.family_members.filter((m) => !(String(m.family_id) === fid && String(m.user_id) === targetUid));
      if (act === 'ban' && !data.family_banned_members.some((b) => String(b.family_id) === fid && String(b.user_id) === targetUid)) {
        data.family_banned_members.push({ family_id: fid, user_id: targetUid, banned_by: opUid, banned_at: new Date().toISOString() });
      }
      writeData(data);
      return sendJson(res, 200, { ok: true, action: act, user_id: targetUid });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const mLeave = pathname.match(/^\/api\/families\/([^/]+)\/leave$/);
  if (mLeave && req.method === 'POST') {
    const fid = decodeURIComponent(mLeave[1]);
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '').trim();
      if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
      const data = readData();
      const member = data.family_members.find((m) => String(m.family_id) === fid && String(m.user_id) === uid);
      if (!member) return sendJson(res, 404, { ok: false, error: 'لست عضواً في هذه العائلة' });
      if (member.role === 'owner') return sendJson(res, 400, { ok: false, error: 'لا يمكن لصاحب العيلة الخروج منها' });
      data.family_members = data.family_members.filter((m) => !(String(m.family_id) === fid && String(m.user_id) === uid));
      writeData(data);
      return sendJson(res, 200, { ok: true });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const mMsgs = pathname.match(/^\/api\/families\/([^/]+)\/messages$/);
  if (mMsgs && req.method === 'GET') {
    const fid = decodeURIComponent(mMsgs[1]);
    const data = readData();
    const family = data.families.find((f) => String(f.family_id) === fid);
    if (!family) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
    const allMsgs = data.family_messages
      .filter((m) => String(m.family_id) === fid)
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const latest50 = allMsgs.slice(-50);
    return sendJson(res, 200, { ok: true, count: latest50.length, messages: latest50 });
  }

  if (mMsgs && req.method === 'POST') {
    const fid = decodeURIComponent(mMsgs[1]);
    return parseBody(req).then((body) => {
      const senderId = String(body.sender_id || body.user_id || '').trim();
      const messageText = String(body.message_text || body.text || '').trim();
      const rawType = String(body.message_type || 'text').trim();
      const messageType = ['text', 'image', 'voice', 'gift'].includes(rawType) ? rawType : 'text';
      if (!senderId) return sendJson(res, 400, { ok: false, error: 'sender_id مطلوب' });
      if (!messageText) return sendJson(res, 400, { ok: false, error: 'نص الرسالة مطلوب' });

      const data = readData();
      const family = data.families.find((f) => String(f.family_id) === fid);
      if (!family) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });

      const isMember = data.family_members.some((m) => String(m.family_id) === fid && String(m.user_id) === senderId);
      if (!isMember) {
        return sendJson(res, 403, { ok: false, error: 'لا يمكنك إرسال رسالة في عيلة لست عضواً فيها' });
      }

      const msg = {
        id: `fmsg_${crypto.randomBytes(4).toString('hex')}`,
        family_id: fid,
        sender_id: senderId,
        message_text: messageText,
        message_type: messageType,
        created_at: new Date().toISOString(),
      };
      data.family_messages.push(msg);
      writeData(data);
      emitRealtimeEvent('family_message', { family_id: fid, message: msg });
      return sendJson(res, 201, { ok: true, message: msg });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const mDelMsg = pathname.match(/^\/api\/families\/([^/]+)\/messages\/([^/]+)$/);
  if (mDelMsg && req.method === 'DELETE') {
    const fid = decodeURIComponent(mDelMsg[1]);
    const msgId = decodeURIComponent(mDelMsg[2]);
    const reqUid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('owner_id') || '').trim();
    const data = readData();
    const family = data.families.find((f) => String(f.family_id) === fid);
    if (!family) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
    if (String(family.owner_id) !== reqUid) {
      return sendJson(res, 403, { ok: false, error: 'فقط صاحب العيلة يمكنه مسح الرسائل' });
    }
    const before = data.family_messages.length;
    data.family_messages = data.family_messages.filter((m) => !(String(m.family_id) === fid && String(m.id) === msgId));
    if (data.family_messages.length === before) {
      return sendJson(res, 404, { ok: false, error: 'الرسالة غير موجودة' });
    }
    writeData(data);
    return sendJson(res, 200, { ok: true });
  }

  return false;
}

function handleAdminFamilyRoutes(req, res, reqUrl, pathname) {
  if (pathname === '/api/admin/login' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const pwd = String(body.password || '').trim();
      if (pwd !== ADMIN_PASSWORD) {
        return sendJson(res, 401, { ok: false, error: 'كلمة المرور غير صحيحة' });
      }
      return sendJson(res, 200, { ok: true, token: ADMIN_TOKEN });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (!isAdminAuthorized(req)) {
    return sendJson(res, 401, { ok: false, error: 'غير مصرح — يلزم تسجيل دخول الأدمن' });
  }

  if (pathname === '/api/admin/families' && req.method === 'GET') {
    const q = String(reqUrl.searchParams.get('q') || '').trim().toLowerCase();
    const data = readData();
    let families = data.families.map((f) => ({
      ...f,
      status: f.is_banned || f.status === 'banned' ? 'banned' : 'active',
      is_banned: Boolean(f.is_banned || f.status === 'banned'),
      members_count: data.family_members.filter((m) => String(m.family_id) === String(f.family_id)).length,
    }));
    if (q) {
      families = families.filter((f) =>
        String(f.name || '').toLowerCase().includes(q) ||
        String(f.family_number || f.family_id || '').toLowerCase().includes(q)
      );
    }
    families.sort((a, b) => Number(b.family_number || 0) - Number(a.family_number || 0));
    return sendJson(res, 200, { ok: true, count: families.length, families });
  }

  const mDet = pathname.match(/^\/api\/admin\/families\/([^/]+)$/);
  if (mDet && req.method === 'GET') {
    const fid = decodeURIComponent(mDet[1]);
    const data = readData();
    const family = data.families.find((f) => String(f.family_id) === fid);
    if (!family) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
    const members = data.family_members.filter((m) => String(m.family_id) === fid);
    const messages = data.family_messages
      .filter((m) => String(m.family_id) === fid)
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    return sendJson(res, 200, { ok: true, family, members_count: members.length, members, messages });
  }

  if (mDet && req.method === 'PUT') {
    const fid = decodeURIComponent(mDet[1]);
    return parseBody(req).then((body) => {
      const data = readData();
      const family = data.families.find((f) => String(f.family_id) === fid);
      if (!family) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
      if (body.name !== undefined) family.name = String(body.name).trim().slice(0, 20);
      if (body.avatar !== undefined) family.avatar = saveFamilyAvatarFile(fid, body.avatar);
      if (body.type !== undefined) family.type = String(body.type).trim();
      if (body.description !== undefined) family.description = String(body.description).trim().slice(0, 200);
      if (body.country_id !== undefined) family.country_id = String(body.country_id).trim().toUpperCase();
      writeData(data);
      return sendJson(res, 200, { ok: true, family });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (mDet && req.method === 'DELETE') {
    const fid = decodeURIComponent(mDet[1]);
    const data = readData();
    const before = data.families.length;
    data.families = data.families.filter((f) => String(f.family_id) !== fid);
    if (data.families.length === before) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
    data.family_members = data.family_members.filter((m) => String(m.family_id) !== fid);
    data.family_messages = data.family_messages.filter((m) => String(m.family_id) !== fid);
    data.family_banned_members = data.family_banned_members.filter((b) => String(b.family_id) !== fid);
    writeData(data);
    emitRealtimeEvent('family_deleted', { family_id: fid });
    return sendJson(res, 200, { ok: true });
  }

  const mBan = pathname.match(/^\/api\/admin\/families\/([^/]+)\/(ban|unban)$/);
  if (mBan && req.method === 'POST') {
    const fid = decodeURIComponent(mBan[1]);
    const isBan = mBan[2] === 'ban';
    const data = readData();
    const family = data.families.find((f) => String(f.family_id) === fid);
    if (!family) return sendJson(res, 404, { ok: false, error: 'العائلة غير موجودة' });
    family.is_banned = isBan;
    family.status = isBan ? 'banned' : 'active';
    writeData(data);
    emitRealtimeEvent('family_banned', { family_id: fid, is_banned: isBan, status: family.status, family });
    return sendJson(res, 200, { ok: true, is_banned: isBan, status: family.status, family });
  }

  const mBanMem = pathname.match(/^\/api\/admin\/families\/([^/]+)\/members\/([^/]+)\/ban$/);
  if (mBanMem && req.method === 'POST') {
    const fid = decodeURIComponent(mBanMem[1]);
    const uid = decodeURIComponent(mBanMem[2]);
    const data = readData();
    data.family_members = data.family_members.filter((m) => !(String(m.family_id) === fid && String(m.user_id) === uid));
    if (!data.family_banned_members.some((b) => String(b.family_id) === fid && String(b.user_id) === uid)) {
      data.family_banned_members.push({ family_id: fid, user_id: uid, banned_at: new Date().toISOString() });
    }
    writeData(data);
    return sendJson(res, 200, { ok: true });
  }

  const mDelMsg = pathname.match(/^\/api\/admin\/families\/([^/]+)\/messages\/([^/]+)$/);
  if (mDelMsg && req.method === 'DELETE') {
    const fid = decodeURIComponent(mDelMsg[1]);
    const msgId = decodeURIComponent(mDelMsg[2]);
    const data = readData();
    data.family_messages = data.family_messages.filter((m) => !(String(m.family_id) === fid && String(m.id) === msgId));
    writeData(data);
    return sendJson(res, 200, { ok: true });
  }

  return false;
}

function serveStatic(req, res, pathname) {
  let targetPath = pathname === '/' ? '/dashboard.html' : pathname;
  try {
    targetPath = decodeURIComponent(targetPath);
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }

  const safePath = path.normalize(path.join(BASE_DIR, targetPath));
  if (!safePath.startsWith(BASE_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  let fileToServe = safePath;
  if (!fs.existsSync(fileToServe) || fs.statSync(fileToServe).isDirectory()) {
    const fbPath = path.normalize(path.join(FALLBACK_ASSETS_DIR, targetPath));
    if (fbPath.startsWith(FALLBACK_ASSETS_DIR) && fs.existsSync(fbPath) && !fs.statSync(fbPath).isDirectory()) {
      fileToServe = fbPath;
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('الملف غير موجود');
    }
  }

  const ext = path.extname(fileToServe).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(fileToServe);
  const range = req.headers.range;
  if (range && (ext === '.mp4' || ext === '.webm' || ext === '.mov' || ext === '.m4v' || ext === '.mp3' || ext === '.ogg')) {
    const parts = String(range).replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    if (!Number.isNaN(start) && start >= 0 && start < stat.size) {
      const safeEnd = Math.min(end, stat.size - 1);
      const chunkSize = safeEnd - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${safeEnd}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
      });
      fs.createReadStream(fileToServe, { start, end: safeEnd }).pipe(res);
      return;
    }
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
  });
  fs.createReadStream(fileToServe).pipe(res);
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  const reqUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = reqUrl.pathname;

  if (pathname === '/api/realtime/stream' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    res.write(`retry: 2000\n\n`);
    const lastId = Number(req.headers['last-event-id'] || reqUrl.searchParams.get('since') || 0);
    if (lastId > 0) {
      for (const evt of REALTIME_EVENT_LOG) {
        if (evt.id > lastId) {
          res.write(`id: ${evt.id}\nevent: ${evt.event}\ndata: ${JSON.stringify(evt)}\n\n`);
        }
      }
    }
    REALTIME_CLIENTS.add(res);
    const hb = setInterval(() => {
      try { res.write(`: ping ${Date.now()}\n\n`); } catch (e) {}
    }, 15000);
    req.on('close', () => {
      clearInterval(hb);
      REALTIME_CLIENTS.delete(res);
    });
    return;
  }

  if (pathname === '/api/admin/countries' && req.method === 'GET') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    const data = readData();
    return sendJson(res, 200, { ok: true, countries: data.countries || [] });
  }

  if (pathname === '/api/admin/countries/publish' && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    return parseBody(req).then((body) => {
      const approvedSet = new Set(
        (Array.isArray(body.approved_ids) ? body.approved_ids : []).map((x) => String(x))
      );
      const data = readData();
      let publishedCount = 0;
      let hiddenCount = 0;
      (data.countries || []).forEach((c) => {
        const isApproved = approvedSet.has(String(c.id));
        c.hidden = !isApproved;
        if (isApproved) publishedCount++;
        else hiddenCount++;
      });
      writeData(data);
      emitRealtimeEvent('country_updated', {
        action: 'publish',
        published_count: publishedCount,
        hidden_count: hiddenCount,
      });
      return sendJson(res, 200, {
        ok: true,
        published_count: publishedCount,
        hidden_count: hiddenCount,
        countries: data.countries,
      });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/admin/countries/add' && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    return parseBody(req).then((body) => {
      const name = String(body.name || body.country_name || body.country || '').trim();
      let code = String(body.code || body.country_code || '').trim().toUpperCase();
      if (!name) return sendJson(res, 400, { ok: false, error: 'اسم الدولة مطلوب' });
      if (!code) {
        const cleaned = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        code = cleaned ? cleaned.slice(0, 6) : `C${Date.now().toString().slice(-4)}`;
      }
      const flag = String(body.flag || '🏳️').trim();
      const data = readData();
      if (data.countries.some((c) => String(c.code).toUpperCase() === code || String(c.name || '').trim() === name)) {
        return sendJson(res, 400, { ok: false, error: 'الدولة موجودة بالفعل' });
      }
      const nextId = data.countries.reduce((m, c) => Math.max(m, Number(c.id || 0)), 0) + 1;
      const country = { id: nextId, code, country_code: code, name, country_name: name, flag, hidden: false };
      data.countries.push(country);
      writeData(data);
      emitRealtimeEvent('country_added', { country });
      return sendJson(res, 201, { ok: true, country });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname.startsWith('/api/admin/countries/') && pathname.endsWith('/toggle-hide') && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    const cid = decodeURIComponent(pathname.slice('/api/admin/countries/'.length, -'/toggle-hide'.length));
    const data = readData();
    const country = (data.countries || []).find((c) => String(c.id) === cid || String(c.code).toUpperCase() === cid.toUpperCase());
    if (!country) return sendJson(res, 404, { ok: false, error: 'الدولة غير موجودة' });
    country.hidden = !Boolean(country.hidden);
    writeData(data);
    emitRealtimeEvent('country_updated', { country });
    return sendJson(res, 200, { ok: true, country });
  }

  // ===== نظام الغرف الشامل (يقرأ ويكتب مباشرة من ملفات الإكسل في D:\voice-chat\server\rooms\) =====
  const { execFileSync } = require('child_process');
  const PY_EXE = 'C:\\Users\\m.ahmed\\AppData\\Local\\Programs\\Python\\Python310\\python.exe';
  const ROOMS_BRIDGE = path.join(BASE_DIR, 'rooms_excel_bridge.py');
  function callRoomsExcel(action, arg, payload) {
    const args = arg ? [ROOMS_BRIDGE, action, String(arg)] : [ROOMS_BRIDGE, action];
    const out = execFileSync(PY_EXE, args, {
      input: payload ? JSON.stringify(payload) : '',
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });
    return JSON.parse(out);
  }

  function parseRoomLevelNum(val) {
    const n = Number(String(val ?? '1').replace(/[^0-9]/g, ''));
    return Math.max(1, Math.min(15, Number.isFinite(n) && n > 0 ? Math.floor(n) : 1));
  }

  function buildRoomLevelInfo(dataObj, roomObj) {
    const rid = String(roomObj.room_id || roomObj.id || '');
    const levelNum = parseRoomLevelNum(roomObj.room_level_num || roomObj.room_level || 1);
    const levelRow = db.getRoomLevelByNum(levelNum) || {
      level_num: levelNum,
      level_code: `Lv${levelNum}`,
      unlocked_count: 5,
      online_users: 50,
      members: 50,
      admins: 2,
      super_admins: 0,
      mics: 1,
      exclusive_bg: 0,
      create_party: 0,
      video_audio_mic: 0,
      mic_seat_access: 1,
      level_reveal: 0,
      gif_chat_cover: 0,
      points_from: 0,
      points_to: 25000,
      points_needed: 25000,
    };
    const roomPoints = Math.max(0, Number(roomObj.room_points || 0));
    const pointsNeeded = Number(levelRow.points_needed || 0);
    const pointsRemaining = pointsNeeded > 0 ? Math.max(0, pointsNeeded - roomPoints) : 0;
    const onlineCount = Number(db.getRoomMembersCount(rid) || roomObj.online_count || 0);
    const rolesList = (dataObj.room_roles || []).filter((x) => String(x.room_id) === rid);
    const membersCount = Math.max(1, rolesList.length);
    const adminsCount = rolesList.filter((x) => x.role === 'admin' || x.role === 'super_admin' || x.role === 'moderator').length;

    const privileges = [
      { key: 'online_users', name_ar: 'مستخدمين أونلاين', icon: '👥', unlocked: levelRow.online_users > 0, unlock_level: 'Lv1', limit_value: levelRow.online_users },
      { key: 'members', name_ar: 'عضو', icon: '🪪', unlocked: levelRow.members > 0, unlock_level: 'Lv1', limit_value: levelRow.members },
      { key: 'admins', name_ar: 'مشرف', icon: '🛡️', unlocked: levelRow.admins > 0, unlock_level: 'Lv1', limit_value: levelRow.admins },
      { key: 'super_admins', name_ar: 'مشرف فائق', icon: '👑', unlocked: Boolean(levelRow.super_admins), unlock_level: 'Lv1', limit_value: levelRow.super_admins },
      { key: 'mics', name_ar: 'مايك', icon: '🎤', unlocked: Boolean(levelRow.mics), unlock_level: 'Lv1', limit_value: levelRow.mics },
      { key: 'exclusive_bg', name_ar: 'خلفية حصرية', icon: '🖼️', unlocked: Boolean(levelRow.exclusive_bg), unlock_level: 'Lv2', limit_value: levelRow.exclusive_bg },
      { key: 'create_party', name_ar: 'إنشاء حفلة', icon: '🎉', unlocked: Boolean(levelRow.create_party), unlock_level: 'Lv3', limit_value: levelRow.create_party },
      { key: 'video_audio_mic', name_ar: 'مايك الفيديو + مايك الصوت', icon: '📹', unlocked: Boolean(levelRow.video_audio_mic), unlock_level: 'Lv3', limit_value: levelRow.video_audio_mic },
      { key: 'mic_seat_access', name_ar: 'الوصول إلى مقعد الميكروفون', icon: '💺', unlocked: Boolean(levelRow.mic_seat_access), unlock_level: 'Lv5', limit_value: levelRow.mic_seat_access },
      { key: 'gif_chat_cover', name_ar: 'غلاف الجيف GF', icon: '🎞️', unlocked: Boolean(levelRow.gif_chat_cover), unlock_level: 'Lv5', limit_value: levelRow.gif_chat_cover },
      { key: 'level_reveal', name_ar: 'كشف المستوى', icon: '✨', unlocked: Boolean(levelRow.level_reveal), unlock_level: 'Lv11', limit_value: levelRow.level_reveal },
    ];

    return {
      ok: true,
      room_id: rid,
      room_name: roomObj.title || roomObj.room_name || `غرفة ${rid}`,
      cover: roomObj.cover || roomObj.room_cover || 'icons/rooms.png',
      level_num: levelNum,
      level_code: `Lv${levelNum}`,
      next_level_code: levelNum < 15 ? `Lv${levelNum + 1}` : null,
      room_points: roomPoints,
      points_needed: pointsNeeded,
      points_remaining: pointsRemaining,
      unlocked_count: Number(levelRow.unlocked_count || privileges.filter((p) => p.unlocked).length),
      total_privileges: 11,
      current_online: onlineCount,
      current_members: membersCount,
      current_admins: adminsCount,
      max_online: Number(levelRow.online_users || 50),
      max_members: Number(levelRow.members || 50),
      max_admins: Number(levelRow.admins || 2),
      privileges,
    };
  }

  function addRoomPoints(dataObj, roomId, deltaPoints) {
    const rid = String(roomId || '').trim();
    const pts = Math.max(0, Math.round(Number(deltaPoints || 0)));
    if (!rid || pts <= 0 || !dataObj || !Array.isArray(dataObj.rooms)) return null;
    const room = dataObj.rooms.find((r) => String(r.room_id || r.id) === rid);
    if (!room) return null;

    let lvlNum = parseRoomLevelNum(room.room_level_num || room.room_level || 1);
    let curPts = Math.max(0, Number(room.room_points || 0)) + pts;
    let leveledUp = false;

    while (lvlNum < 15) {
      const cfg = db.getRoomLevelByNum(lvlNum);
      const needed = cfg ? Number(cfg.points_needed || 0) : 0;
      if (needed > 0 && curPts >= needed) {
        curPts -= needed;
        lvlNum += 1;
        leveledUp = true;
      } else {
        break;
      }
    }

    room.room_level_num = lvlNum;
    room.room_level = `Lv${lvlNum}`;
    room.room_points = curPts;
    db.upsertRoom(room);
    writeData(dataObj);

    try {
      const { execFile } = require('child_process');
      const pyExe = 'C:\\Users\\m.ahmed\\AppData\\Local\\Programs\\Python\\Python310\\python.exe';
      const child = execFile(pyExe, [path.join(BASE_DIR, 'rooms_excel_bridge.py'), 'update_room_level_points', rid], { timeout: 10000 }, () => {});
      if (child.stdin) {
        child.stdin.write(JSON.stringify({ room_level: room.room_level, room_points: curPts }));
        child.stdin.end();
      }
    } catch {}

    const info = buildRoomLevelInfo(dataObj, room);
    emitRealtimeEvent('room_level_updated', { ...info, leveled_up: leveledUp });
    return info;
  }

  if (pathname === '/api/room-levels' && req.method === 'GET') {
    const dbLevels = db.getRoomLevels();
    let visCfg = {};
    try {
      const p = path.join(BASE_DIR, 'owner', 'room_levels_visibility.json');
      if (fs.existsSync(p)) visCfg = JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {}
    const visLevels = Array.isArray(visCfg.levels) ? visCfg.levels : [];
    const rules = visCfg.visibility_rules || {};
    const merged = dbLevels.map((row) => {
      const extra = visLevels.find((v) => Number(v.level_num) === Number(row.level_num)) || {};
      return {
        ...row,
        video_mics: extra.video_mics ?? row.video_audio_mic ?? 4,
        voice_mics: extra.voice_mics ?? Math.max(0, Number(row.mics || 6) - Number(extra.video_mics ?? row.video_audio_mic ?? 4)),
        seats: extra.seats ?? row.mic_seat_access ?? 10,
        backgrounds_count: extra.backgrounds_count ?? 0,
        unlocked_backgrounds: extra.unlocked_backgrounds || [],
        all_backgrounds: extra.all_backgrounds || [],
        gf_covers_count: extra.gf_covers_count ?? 0,
        unlocked_gf_covers: extra.unlocked_gf_covers || [],
        all_gf_covers: extra.all_gf_covers || [],
        unlocked_reveals: extra.unlocked_reveals || [],
        exclusive_bg: extra.exclusive_bg ?? row.exclusive_bg,
        create_party: extra.create_party ?? row.create_party,
        level_reveal: extra.level_reveal ?? row.level_reveal,
        gif_chat_cover: extra.gif_chat_cover ?? row.gif_chat_cover,
        privileges_ratio: extra.privileges_ratio || `${row.unlocked_count || 5}/11`,
        camera_popup: extra.camera_popup || '',
        seats_open: extra.seats_open ?? (Number(row.mic_seat_access || 0) > 0 ? 1 : 0),
        invite_manager: extra.invite_manager ?? extra.admins ?? row.admins ?? 2,
        invite_manager_type: extra.invite_manager_type || 'type1',
        invite_manager_label: extra.invite_manager_label || '',
        invite_manager_details: extra.invite_manager_details || '',
      };
    });
    return sendJson(res, 200, { ok: true, levels: merged, visibility_rules: rules });
  }

  const roomLevelInfoMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/level-info$/);
  if (roomLevelInfoMatch && req.method === 'GET') {
    const rid = decodeURIComponent(roomLevelInfoMatch[1]);
    const data = readData();
    const room = (data.rooms || []).find((r) => String(r.room_id || r.id) === rid) || db.getRoomById(rid);
    if (!room) return sendJson(res, 404, { ok: false, error: 'الغرفة غير موجودة' });
    return sendJson(res, 200, buildRoomLevelInfo(data, room));
  }

  const roomConfigMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/config$/);
  if (roomConfigMatch && req.method === 'GET') {
    const rid = decodeURIComponent(roomConfigMatch[1]);
    const excelData = callRoomsExcel('get_all');
    const room = (excelData.rooms || []).find((r) => String(r.room_id_number) === rid || String(r.room_id) === rid);
    if (!room) return sendJson(res, 404, { ok: false, error: 'الغرفة غير موجودة في ملف الإكسل' });
    const roomLevel = Math.max(1, Math.min(100, Math.floor(Number(room.room_level || 1))));
    const lvlCfg = (excelData.level_settings || []).find((l) => Number(l.room_level) === roomLevel) || {
      room_level: roomLevel,
      mic_count: 8,
      camera_count: 2,
      seat_count: 8,
    };
    const bgs = (excelData.backgrounds || []).filter((b) => Number(b.unlock_level || 1) <= roomLevel && String(b.is_active || 'نعم') === 'نعم');
    const roomCams = (excelData.cameras || []).filter((c) => String(c.room_id) === String(room.room_id_number));
    const roomMics = (excelData.mics || []).filter((m) => String(m.room_id) === String(room.room_id_number));
    const micMax = Number(lvlCfg.mic_max || lvlCfg.mic_count || 8);
    const camMax = Number(lvlCfg.camera_max || lvlCfg.camera_count || 2);
    const chosenMic = Math.min(micMax, Number(room.mic_count || micMax));
    const chosenCam = Math.min(camMax, Number(room.camera_count ?? camMax));
    return sendJson(res, 200, {
      ok: true,
      room: {
        ...room,
        room_background: room.room_background || 'default_bg.png',
        backdrop_url: room.backdrop_url || '/rooms/backgrounds/default_bg.png',
        backdrop_size: room.backdrop_size || '100% calc(260px + 50mm)',
        backdrop_position: room.backdrop_position || 'center calc(56px + 25mm)',
        room_level: roomLevel,
        mic_max: micMax,
        mic_count: chosenMic,
        camera_max: camMax,
        camera_count: chosenCam,
        seat_count: chosenMic,
      },
      level_settings: lvlCfg,
      backgrounds: bgs,
      cameras: roomCams,
      mics: roomMics,
    });
  }

  const roomCamToggleMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/camera-toggle$/);
  if (roomCamToggleMatch && req.method === 'POST') {
    const rid = decodeURIComponent(roomCamToggleMatch[1]);
    return parseBody(req).then((body) => {
      const resData = callRoomsExcel('toggle_camera', rid, body || {});
      if (!resData.ok) return sendJson(res, 404, resData);
      emitRealtimeEvent('room_updated', { action: 'camera_toggle', room_id: rid, camera: resData.camera });
      return sendJson(res, 200, resData);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const ownerRoomImageMatch = pathname.match(/^\/api\/owner\/rooms\/([^/]+)\/image$/);
  if (ownerRoomImageMatch && req.method === 'POST') {
    const rid = decodeURIComponent(ownerRoomImageMatch[1]);
    return parseBody(req).then((body) => {
      if (!body || !body.imageBase64) return sendJson(res, 400, { ok: false, error: 'يرجى اختيار صورة' });
      const savedFile = saveGiftMediaFile(body.imageBase64, `room_${rid}`, path.join('rooms', 'images'), 'png');
      if (!savedFile) return sendJson(res, 400, { ok: false, error: 'صيغة الصورة غير مدعومة' });
      const resData = callRoomsExcel('update_room', rid, { room_image: savedFile });
      emitRealtimeEvent('room_updated', { action: 'image_updated', room_id: rid, room_image: savedFile });
      return sendJson(res, 200, { ok: true, file_name: savedFile, url: `/rooms/images/${savedFile}` });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/owner/rooms' && req.method === 'GET') {
    const excelData = callRoomsExcel('get_all');
    return sendJson(res, 200, excelData);
  }

  const ownerRoomPutMatch = pathname.match(/^\/api\/owner\/rooms\/([^/]+)$/);
  if (ownerRoomPutMatch && req.method === 'PUT') {
    const rid = decodeURIComponent(ownerRoomPutMatch[1]);
    return parseBody(req).then((body) => {
      const resData = callRoomsExcel('update_room', rid, body || {});
      if (!resData.ok) return sendJson(res, 404, resData);
      emitRealtimeEvent('room_updated', { action: 'owner_update', room_id: rid, room: resData.room });
      return sendJson(res, 200, resData);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/owner/room-level-settings' && req.method === 'GET') {
    const excelData = callRoomsExcel('get_all');
    return sendJson(res, 200, {
      ok: true,
      level_settings: excelData.level_settings,
      allowed_mic_counts: excelData.allowed_mic_counts,
    });
  }

  if (pathname === '/api/owner/room-level-settings' && req.method === 'PUT') {
    return parseBody(req).then((body) => {
      const resData = callRoomsExcel('update_level', null, body || {});
      emitRealtimeEvent('room_updated', { action: 'level_settings', level_setting: resData.level_setting });
      return sendJson(res, 200, resData);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/owner/room-backgrounds' && req.method === 'GET') {
    const excelData = callRoomsExcel('get_all');
    return sendJson(res, 200, { ok: true, backgrounds: excelData.backgrounds });
  }

  if (pathname === '/api/owner/room-backgrounds' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const bgName = String(body.background_name || '').trim() || 'خلفية جديدة';
      const unlockLevel = Math.max(1, Math.min(100, Math.floor(Number(body.unlock_level || 1))));
      let fileName = String(body.file_name || '').trim();
      if (body.imageBase64) {
        const savedFile = saveGiftMediaFile(body.imageBase64, body.imageName || bgName, path.join('rooms', 'backgrounds'), 'png');
        if (savedFile) fileName = savedFile;
      }
      if (!fileName) return sendJson(res, 400, { ok: false, error: 'يرجى رفع صورة الخلفية' });
      const resData = callRoomsExcel('add_bg', null, { background_name: bgName, file_name: fileName, unlock_level: unlockLevel });
      emitRealtimeEvent('room_updated', { action: 'backgrounds_updated', background: resData.background });
      return sendJson(res, 201, resData);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname.startsWith('/api/owner/room-backgrounds/') && req.method === 'DELETE') {
    const bid = decodeURIComponent(pathname.slice('/api/owner/room-backgrounds/'.length));
    const resData = callRoomsExcel('del_bg', bid);
    if (!resData.ok) return sendJson(res, 404, resData);
    emitRealtimeEvent('room_updated', { action: 'backgrounds_updated', id: bid });
    return sendJson(res, 200, resData);
  }

  const ownerRoomBgMatch = pathname.match(/^\/api\/owner\/rooms\/([^/]+)\/background$/);
  if (ownerRoomBgMatch && req.method === 'POST') {
    const rid = decodeURIComponent(ownerRoomBgMatch[1]);
    return parseBody(req).then((body) => {
      if (!body || !body.imageBase64) return sendJson(res, 400, { ok: false, error: 'يرجى اختيار صورة الخلفية' });
      const savedFile = saveGiftMediaFile(body.imageBase64, `bg_${rid}`, path.join('rooms', 'backgrounds'), 'png');
      if (!savedFile) return sendJson(res, 400, { ok: false, error: 'صيغة الصورة غير مدعومة' });
      callRoomsExcel('add_bg', null, { room_id: rid, background_name: body.background_name || `خلفية غرفة ${rid}`, file_name: savedFile, unlock_level: 1 });
      callRoomsExcel('update_room', rid, { room_background: savedFile, backgrounds: savedFile });
      emitRealtimeEvent('room_updated', { action: 'background_updated', room_id: rid, file_name: savedFile, url: `/rooms/backgrounds/${savedFile}` });
      return sendJson(res, 200, { ok: true, file_name: savedFile, url: `/rooms/backgrounds/${savedFile}` });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const roomPeopleMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/people$/);
  if (roomPeopleMatch && req.method === 'GET') {
    return sendJson(res, 200, roomSys.getRoomPeople(decodeURIComponent(roomPeopleMatch[1])));
  }

  const roomPeopleRoleMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/people\/role$/);
  if (roomPeopleRoleMatch && req.method === 'POST') {
    const rid = decodeURIComponent(roomPeopleRoleMatch[1]);
    return parseBody(req).then((body) => {
      const resData = roomSys.setMemberRole(rid, body.user_id, body.role);
      emitRealtimeEvent('room_updated', { action: 'role_updated', room_id: rid, ...resData });
      return sendJson(res, 200, resData);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const roomProfileMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/member-profile$/);
  if (roomProfileMatch && req.method === 'GET') {
    const rid = decodeURIComponent(roomProfileMatch[1]);
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
    const prof = roomSys.getOrCreateProfile(rid, uid);
    return sendJson(res, 200, { ok: true, profile: prof });
  }

  const roomFollowersInviteMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/followers-invite$/);
  if (roomFollowersInviteMatch && req.method === 'POST') {
    const rid = decodeURIComponent(roomFollowersInviteMatch[1]);
    return parseBody(req).then((body) => {
      const resData = roomSys.sendFollowersInvite(rid, body.message);
      if (!resData.ok) return sendJson(res, 400, resData);
      emitRealtimeEvent('followers_invited', resData);
      return sendJson(res, 200, resData);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const roomOverviewMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/overview$/);
  if (roomOverviewMatch && req.method === 'GET') {
    return sendJson(res, 200, roomSys.getOverview(decodeURIComponent(roomOverviewMatch[1])));
  }

  if (pathname === '/api/room-tasks/cycle' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, ...roomSys.getCycleWindow() });
  }

  const roomDashMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/dashboard$/);
  if (roomDashMatch && req.method === 'GET') {
    return sendJson(res, 200, roomSys.getRoomDashboard(decodeURIComponent(roomDashMatch[1])));
  }

  const roomDashEventMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/dashboard\/event$/);
  if (roomDashEventMatch && req.method === 'POST') {
    const rid = decodeURIComponent(roomDashEventMatch[1]);
    return parseBody(req).then((body) => {
      const resData = roomSys.recordDashboardEvent(rid, body || {});
      return sendJson(res, resData.ok ? 200 : 400, resData);
    });
  }

  const personalDailyMatch = pathname.match(/^\/api\/users\/([^/]+)\/personal-daily-tasks$/);
  if (personalDailyMatch && req.method === 'GET') {
    return sendJson(res, 200, roomSys.getPersonalDailyTasks(decodeURIComponent(personalDailyMatch[1])));
  }

  const personalDailyProgMatch = pathname.match(/^\/api\/users\/([^/]+)\/personal-daily-tasks\/progress$/);
  if (personalDailyProgMatch && req.method === 'POST') {
    const uid = decodeURIComponent(personalDailyProgMatch[1]);
    return parseBody(req).then((body) => {
      const resData = roomSys.recordPersonalDailyProgress(uid, body || {});
      if (resData && resData.ok && resData.new_balance !== null && resData.new_balance !== undefined) {
        const data = readData();
        const u = data.users.find((x) => String(x.id) === uid || String(x.user_id) === uid);
        if (u) {
          u.coins = Number(resData.new_balance);
          u.updated_at = new Date().toISOString();
          writeData(data);
          db.upsertUser(u);
          emitRealtimeEvent('profile_updated', { user_id: uid, coins: u.coins });
        }
      }
      return sendJson(res, resData.ok ? 200 : 400, resData);
    });
  }

  const personalDailyClaimMatch = pathname.match(/^\/api\/users\/([^/]+)\/personal-daily-tasks\/claim$/);
  if (personalDailyClaimMatch && req.method === 'POST') {
    const uid = decodeURIComponent(personalDailyClaimMatch[1]);
    return parseBody(req).then((body) => {
      const resData = roomSys.claimPersonalDailyReward(uid, (body && (body.task_key || body.key)) || '');
      return sendJson(res, resData.ok ? 200 : 400, resData);
    });
  }

  if (pathname === '/api/daily-tasks/midnight-reset' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      return sendJson(res, 200, roomSys.runMidnightDailyReset((body && body.new_date) || undefined));
    });
  }

  const roomTasksMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/tasks$/);
  if (roomTasksMatch && req.method === 'GET') {
    return sendJson(res, 200, roomSys.getTasksAndBoxes(decodeURIComponent(roomTasksMatch[1])));
  }

  const roomTasksProgMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/tasks\/progress$/);
  if (roomTasksProgMatch && req.method === 'POST') {
    const rid = decodeURIComponent(roomTasksProgMatch[1]);
    return parseBody(req).then((body) => {
      const resData = roomSys.recordTaskProgress(rid, body || {});
      return sendJson(res, resData.ok ? 200 : 400, resData);
    });
  }

  const roomTasksSettleMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/tasks\/settle-weekly$/);
  if (roomTasksSettleMatch && req.method === 'POST') {
    return sendJson(res, 200, roomSys.settleWeeklyRoomTaskRewards(decodeURIComponent(roomTasksSettleMatch[1])));
  }

  const roomPartiesMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/parties$/);
  if (roomPartiesMatch) {
    const rid = decodeURIComponent(roomPartiesMatch[1]);
    if (req.method === 'GET') return sendJson(res, 200, roomSys.getParties(rid));
    if (req.method === 'POST') {
      return parseBody(req).then((body) => {
        const resData = roomSys.createParty(rid, body || {});
        if (!resData.ok) return sendJson(res, 400, resData);
        emitRealtimeEvent('room_updated', { action: 'party_created', room_id: rid, party: resData.party });
        return sendJson(res, 201, resData);
      }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
    }
  }

  const roomSupportCardsMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/support-cards$/);
  if (roomSupportCardsMatch) {
    const rid = decodeURIComponent(roomSupportCardsMatch[1]);
    if (req.method === 'GET') return sendJson(res, 200, roomSys.getSupportCards(rid));
    if (req.method === 'POST') {
      return parseBody(req).then((body) => {
        const resData = roomSys.createSupportCard(rid, body || {});
        if (!resData.ok) return sendJson(res, 400, resData);
        return sendJson(res, 201, resData);
      }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
    }
  }

  const roomChallengesMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/challenges$/);
  if (roomChallengesMatch) {
    const rid = decodeURIComponent(roomChallengesMatch[1]);
    if (req.method === 'GET') return sendJson(res, 200, roomSys.getChallenges(rid));
    if (req.method === 'POST') {
      return parseBody(req).then((body) => {
        const resData = roomSys.createChallenge(rid, body || {});
        if (!resData.ok) return sendJson(res, 400, resData);
        return sendJson(res, 201, resData);
      }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
    }
  }

  const roomLockMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/lock$/);
  if (roomLockMatch) {
    const rid = decodeURIComponent(roomLockMatch[1]);
    if (req.method === 'GET') return sendJson(res, 200, roomSys.getRoomLock(rid));
    if (req.method === 'POST') {
      return parseBody(req).then((body) => {
        const resData = roomSys.updateRoomLock(rid, body || {});
        callRoomsExcel('update_room', rid, {
          is_locked: resData.is_locked ? 'نعم' : 'لا',
          auto_lock: resData.auto_lock ? 'نعم' : 'لا',
          auto_lock_after: resData.auto_lock_after,
        });
        emitRealtimeEvent('room_updated', { action: 'lock_updated', room_id: rid, ...resData });
        return sendJson(res, 200, resData);
      }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
    }
  }

  const roomUnlockMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/unlock-verify$/);
  if (roomUnlockMatch && req.method === 'POST') {
    const rid = decodeURIComponent(roomUnlockMatch[1]);
    return parseBody(req).then((body) => {
      const resData = roomSys.verifyRoomLockPassword(rid, body && body.password);
      if (!resData.ok) return sendJson(res, 403, resData);
      return sendJson(res, 200, resData);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  // ===== نظام الإيموجيات التفاعلية (Lottie) من جدول emojis =====
  if (pathname === '/api/emoji-settings' && req.method === 'GET') {
    const characterSizes = {};
    db.getEmojiCharacters(false).forEach((c) => {
      if (c && c.slug_person && Number(c.mic_size) >= 32) {
        characterSizes[String(c.slug_person).toLowerCase()] = Number(c.mic_size);
      }
    });
    return sendJson(res, 200, { ok: true, emoji_mic_size: db.getEmojiMicSize(), character_sizes: characterSizes });
  }

  if (pathname === '/api/admin/emoji-settings' && req.method === 'PUT') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    return parseBody(req).then((body) => {
      const size = db.setEmojiMicSize(body?.emoji_mic_size);
      emitRealtimeEvent('emoji_settings_updated', { emoji_mic_size: size });
      return sendJson(res, 200, { ok: true, emoji_mic_size: size });
    });
  }

  if (pathname === '/api/emojis/characters' && req.method === 'GET') {
    const chars = db.getEmojiCharacters(true).map((c) => ({
      id: c.id,
      id_person: c.id_person,
      slug_person: c.slug_person,
      name_ar: c.name_ar,
      file_path: c.file_path,
      thumb: '/' + String(c.file_path || `emojis/${c.slug_person}/thumb.png`).replace(/^\/+/, ''),
      qimma_from: c.qimma_from,
      qimma_to: c.qimma_to,
      mic_size: c.mic_size ? Number(c.mic_size) : null,
    }));
    return sendJson(res, 200, { ok: true, characters: chars });
  }

  const emojiPersonMatch = pathname.match(/^\/emojis\/([a-z0-9_-]+)$/i);
  if (emojiPersonMatch && req.method === 'GET') {
    const slugPerson = emojiPersonMatch[1];
    const qimmaParam = reqUrl.searchParams.get('qimma');
    const qimma = qimmaParam !== null && qimmaParam !== '' ? Number(qimmaParam) : null;
    const parent = db.getEmojiParentBySlug(slugPerson);
    if (!parent || !parent.active || !parent.published) {
      return sendJson(res, 200, { ok: true, slug_person: slugPerson, qimma, moves: [] });
    }
    let moves = db.getEmojiMovesByPerson(slugPerson, qimma);
    const personDir = path.join(BASE_DIR, 'emojis', slugPerson);
    // إذا أضاف المالك شخصية جديدة في الجدول ووضع ملفات .json في الفولدر دون إضافة صفوف الحركات
    if (moves.length === 0 && fs.existsSync(personDir)) {
      const qOk = qimma === null || !Number.isFinite(qimma) || (parent.qimma_from <= qimma && qimma <= parent.qimma_to);
      if (qOk) {
        const files = fs.readdirSync(personDir).filter((f) => f.toLowerCase().endsWith('.json')).sort();
        moves = files.map((f, idx) => {
          const slugMove = f.replace(/\.json$/i, '');
          return {
            id: 0,
            id_person: parent.id_person,
            slug_person: slugPerson,
            id_move: idx + 1,
            slug_move: slugMove,
            name_ar: slugMove,
            file_path: `emojis/${slugPerson}/${f}`,
            qimma_from: parent.qimma_from,
            qimma_to: parent.qimma_to,
            active: 1,
            published: 1,
          };
        });
      }
    }
    const existingMoves = moves
      .filter((m) => {
        const fp = path.join(BASE_DIR, String(m.file_path || '').replace(/^\/+/, ''));
        return fs.existsSync(fp);
      })
      .map((m) => ({
        ...m,
        url: '/' + String(m.file_path || '').replace(/^\/+/, ''),
      }));
    return sendJson(res, 200, {
      ok: true,
      slug_person: slugPerson,
      qimma,
      mic_size: parent.mic_size ? Number(parent.mic_size) : null,
      moves: existingMoves,
    });
  }

  if (pathname === '/api/admin/emojis' && req.method === 'GET') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    return sendJson(res, 200, { ok: true, emojis: db.getAllEmojis() });
  }

  if (pathname === '/api/admin/emojis' && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    return parseBody(req).then((body) => {
      if (!body || !String(body.slug_person || '').trim()) {
        return sendJson(res, 400, { ok: false, error: 'يرجى إدخال slug_person' });
      }
      const row = db.insertEmojiRow(body);
      emitRealtimeEvent('emojis_updated', { action: 'create', row });
      return sendJson(res, 201, { ok: true, row });
    });
  }

  if (pathname.startsWith('/api/admin/emojis/') && req.method === 'PUT') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    const eid = pathname.slice('/api/admin/emojis/'.length);
    return parseBody(req).then((body) => {
      const row = db.updateEmojiRow(eid, body || {});
      if (!row) return sendJson(res, 404, { ok: false, error: 'العنصر غير موجود' });
      emitRealtimeEvent('emojis_updated', { action: 'update', row });
      return sendJson(res, 200, { ok: true, row });
    });
  }

  if (pathname.startsWith('/api/admin/emojis/') && req.method === 'DELETE') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    const eid = pathname.slice('/api/admin/emojis/'.length);
    const ok = db.deleteEmojiRow(eid);
    if (!ok) return sendJson(res, 404, { ok: false, error: 'العنصر غير موجود' });
    emitRealtimeEvent('emojis_updated', { action: 'delete', id: Number(eid) });
    return sendJson(res, 200, { ok: true });
  }

  // إدارة الهدايا الخاصة بالمالك (إضافة / تعديل / إخفاء / حذف / نشر)
  if (pathname === '/api/admin/gifts' && req.method === 'GET') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    const data = readData();
    return sendJson(res, 200, { ok: true, gifts: data.gifts || [] });
  }

  if (pathname === '/api/admin/gifts/publish' && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    return parseBody(req).then((body) => {
      const approvedSet = new Set(
        (Array.isArray(body.approved_ids) ? body.approved_ids : []).map((x) => String(x))
      );
      const data = readData();
      let publishedCount = 0;
      let hiddenCount = 0;
      (data.gifts || []).forEach((g) => {
        const isApproved = approvedSet.has(String(g.id));
        g.hidden = !isApproved;
        if (isApproved) publishedCount++;
        else hiddenCount++;
      });
      writeData(data);
      emitRealtimeEvent('gift_updated', {
        action: 'publish',
        published_count: publishedCount,
        hidden_count: hiddenCount,
      });
      return sendJson(res, 200, {
        ok: true,
        published_count: publishedCount,
        hidden_count: hiddenCount,
        gifts: data.gifts,
      });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/admin/gifts' && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    return parseBody(req).then((body) => {
      const nameAr = String(body.name_ar || body.name || '').trim();
      const rawEn = String(body.name_en || '').trim();
      const nameEn = rawEn.replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
      const giftType = String(body.type || 'static').trim().toLowerCase() === 'animated' ? 'animated' : 'static';
      const playType = giftType === 'animated' ? 'loop' : 'once';
      const priceNormal = Math.max(0, Math.floor(Number(body.price_normal ?? body.price ?? 0)));
      const priceAgency = Math.max(0, Math.floor(Number(body.price_agency ?? priceNormal)));
      const priceStar = Math.max(0, Math.floor(Number(body.price_star ?? priceNormal)));
      const qimmaFrom = Math.max(1, Math.floor(Number(body.qimma_from ?? 1)));
      const qimmaTo = Math.max(qimmaFrom, Math.floor(Number(body.qimma_to ?? 15)));
      const duration = Math.max(1, Math.floor(Number(body.duration || 3)));
      const country = String(body.country || 'global').trim();
      const currency = String(body.currency || 'كوينز').trim();
      const roomType = normalizeGiftRoomType(body.room_type);

      if (!nameAr || !nameEn) {
        return sendJson(res, 400, { ok: false, error: 'الاسم بالعربي name_ar والـ ID بالإنجليزي name_en مطلوبان' });
      }
      if (!Number.isFinite(priceNormal) || priceNormal < 0) {
        return sendJson(res, 400, { ok: false, error: 'السعر العادي غير صحيح' });
      }

      let fileName = String(body.file_name || '').trim();
      if (body.imageBase64) {
        const savedFile = saveGiftMediaFile(body.imageBase64, nameEn || body.imageName, path.join('gifts', 'png'), 'png');
        if (savedFile) fileName = savedFile;
      }

      let mp4AlphaFile = String(body.mp4_alpha_file || '').trim();
      if (giftType === 'animated' && body.mp4AlphaBase64) {
        const savedMp4 = saveGiftMediaFile(body.mp4AlphaBase64, nameEn || body.mp4AlphaName, path.join('gifts', 'mp4_alpha'), 'mp4');
        if (savedMp4) {
          mp4AlphaFile = savedMp4;
          if (!fileName) fileName = savedMp4;
        }
      }

      let svgaFile = String(body.svga_file || '').trim();
      if (giftType === 'animated' && body.svgaBase64) {
        const savedSvga = saveGiftMediaFile(body.svgaBase64, nameEn || body.svgaName, path.join('gifts', 'svga'), 'svga');
        if (savedSvga) {
          svgaFile = savedSvga;
          if (!fileName) fileName = savedSvga;
        }
      }

      if (!fileName) {
        return sendJson(res, 400, { ok: false, error: 'يرجى رفع ملف الهدية (.png أو .svga أو .mp4) أو كتابة اسم الملف' });
      }

      const mediaUrl = resolveGiftMediaUrl(fileName);
      const data = readData();
      const gift = {
        id: `gift_${crypto.randomBytes(4).toString('hex')}`,
        name: nameAr,
        name_ar: nameAr,
        name_en: nameEn,
        type: giftType,
        play_type: playType,
        duration,
        file_name: fileName,
        file: mediaUrl,
        image: mediaUrl,
        mp4_alpha_file: mp4AlphaFile,
        mp4_alpha_url: mp4AlphaFile ? `/gifts/mp4_alpha/${mp4AlphaFile}` : '',
        svga_file: svgaFile,
        svga_url: svgaFile ? `/gifts/svga/${svgaFile}` : '',
        price: priceNormal,
        price_normal: priceNormal,
        price_agency: priceAgency,
        price_star: priceStar,
        star_points: priceStar,
        weight: priceNormal,
        qimma_from: qimmaFrom,
        qimma_to: qimmaTo,
        room_type: roomType,
        bank_diamonds: priceNormal,
        country,
        currency,
        hidden: false,
        created_at: new Date().toISOString(),
      };
      data.gifts.push(gift);
      writeData(data);
      emitRealtimeEvent('gift_updated', { action: 'add', gift });
      return sendJson(res, 201, { ok: true, gift });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname.startsWith('/api/admin/gifts/') && pathname.endsWith('/toggle-hide') && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    const gid = decodeURIComponent(pathname.slice('/api/admin/gifts/'.length, -'/toggle-hide'.length));
    const data = readData();
    const gift = (data.gifts || []).find((g) => String(g.id) === gid || String(g.name_en) === gid);
    if (!gift) return sendJson(res, 404, { ok: false, error: 'الهدية غير موجودة' });
    gift.hidden = !Boolean(gift.hidden);
    writeData(data);
    emitRealtimeEvent('gift_updated', { action: 'toggle_hide', gift });
    return sendJson(res, 200, { ok: true, gift });
  }

  if (pathname.startsWith('/api/admin/gifts/') && req.method === 'PUT') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    const gid = decodeURIComponent(pathname.slice('/api/admin/gifts/'.length));
    return parseBody(req).then((body) => {
      const data = readData();
      const gift = (data.gifts || []).find((g) => String(g.id) === gid || String(g.name_en) === gid);
      if (!gift) return sendJson(res, 404, { ok: false, error: 'الهدية غير موجودة' });

      if (body.name_ar !== undefined && String(body.name_ar).trim()) {
        gift.name_ar = String(body.name_ar).trim();
        gift.name = gift.name_ar;
      }
      if (body.name_en !== undefined && String(body.name_en).trim()) {
        gift.name_en = String(body.name_en).trim().replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
      }
      if (body.price_normal !== undefined) {
        const p = Math.max(0, Math.floor(Number(body.price_normal)));
        gift.price = p;
        gift.price_normal = p;
        gift.star_points = p;
        gift.weight = p;
        gift.bank_diamonds = p;
        if (body.price_agency === undefined) gift.price_agency = p;
        if (body.price_star === undefined) gift.price_star = p;
      }
      if (body.price_agency !== undefined) {
        gift.price_agency = Math.max(0, Math.floor(Number(body.price_agency)));
      }
      if (body.price_star !== undefined) {
        gift.price_star = Math.max(0, Math.floor(Number(body.price_star)));
      }
      if (body.qimma_from !== undefined) {
        gift.qimma_from = Math.max(1, Math.floor(Number(body.qimma_from) || 1));
      }
      if (body.qimma_to !== undefined) {
        gift.qimma_to = Math.max(1, Math.floor(Number(body.qimma_to) || 15));
      }
      if (body.duration !== undefined) {
        gift.duration = Math.max(1, Math.floor(Number(body.duration) || 3));
      }
      if (body.country !== undefined && String(body.country).trim()) {
        gift.country = String(body.country).trim();
      }
      if (body.room_type !== undefined) {
        gift.room_type = normalizeGiftRoomType(body.room_type);
      }
      if (body.file_name !== undefined && String(body.file_name).trim()) {
        gift.file_name = String(body.file_name).trim();
        const u = resolveGiftMediaUrl(gift.file_name);
        gift.file = u;
        gift.image = u;
      }
      if (body.type !== undefined) {
        gift.type = String(body.type).trim().toLowerCase() === 'animated' ? 'animated' : 'static';
        gift.play_type = gift.type === 'animated' ? 'loop' : 'once';
      }
      if (body.currency !== undefined && String(body.currency).trim()) {
        gift.currency = String(body.currency).trim();
      }
      if (body.imageBase64) {
        const savedFile = saveGiftMediaFile(body.imageBase64, gift.name_en || body.imageName, path.join('gifts', 'png'), 'png');
        if (savedFile) {
          gift.file_name = savedFile;
          gift.file = `/gifts/png/${savedFile}`;
          gift.image = `/gifts/png/${savedFile}`;
        }
      }
      if (body.mp4AlphaBase64) {
        const savedMp4 = saveGiftMediaFile(body.mp4AlphaBase64, gift.name_en || body.mp4AlphaName, path.join('gifts', 'mp4_alpha'), 'mp4');
        if (savedMp4) {
          gift.mp4_alpha_file = savedMp4;
          gift.mp4_alpha_url = `/gifts/mp4_alpha/${savedMp4}`;
        }
      }
      if (body.svgaBase64) {
        const savedSvga = saveGiftMediaFile(body.svgaBase64, gift.name_en || body.svgaName, path.join('gifts', 'svga'), 'svga');
        if (savedSvga) {
          gift.svga_file = savedSvga;
          gift.svga_url = `/gifts/svga/${savedSvga}`;
        }
      }
      writeData(data);
      emitRealtimeEvent('gift_updated', { action: 'update', gift });
      return sendJson(res, 200, { ok: true, gift });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname.startsWith('/api/admin/gifts/') && req.method === 'DELETE') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    const gid = decodeURIComponent(pathname.slice('/api/admin/gifts/'.length));
    const data = readData();
    const idx = (data.gifts || []).findIndex((g) => String(g.id) === gid || String(g.name_en) === gid);
    if (idx === -1) return sendJson(res, 404, { ok: false, error: 'الهدية غير موجودة' });
    const [removed] = data.gifts.splice(idx, 1);
    writeData(data);
    emitRealtimeEvent('gift_updated', { action: 'delete', gift_id: removed.id });
    return sendJson(res, 200, { ok: true, deleted_id: removed.id });
  }

  if ((pathname === '/api/admin/banner' || pathname === '/api/admin/page') && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const evtName = pathname.endsWith('/banner') ? 'banner_updated' : 'page_updated';
      emitRealtimeEvent(evtName, body);
      return sendJson(res, 200, { ok: true, event: evtName, data: body });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/agora/token' && req.method === 'GET') {
    const channel = String(reqUrl.searchParams.get('channel') || 'room_1001').trim();
    const uidRaw = String(reqUrl.searchParams.get('uid') || '1').trim();
    const uid = /^\d+$/.test(uidRaw) ? Number(uidRaw) : uidRaw;
    const token = buildAgoraRtcToken(AGORA_APP_ID, AGORA_APP_CERTIFICATE, channel, uid);
    return sendJson(res, 200, { ok: true, app_id: AGORA_APP_ID, channel, uid, token });
  }

  if (pathname === '/api/data' && req.method === 'GET') {
    return sendJson(res, 200, readData());
  }

  if (pathname === '/api/gifts' || pathname.startsWith('/api/gifts/')) {
    return handleCatalogRequest(req, res, pathname, 'gifts', path.join('gifts', 'png'));
  }

  if (pathname === '/api/frames' || pathname.startsWith('/api/frames/')) {
    return handleCatalogRequest(req, res, pathname, 'frames', 'frames');
  }

  if (pathname === '/api/me/rooms-activity' && req.method === 'GET') {
    const uid = String(reqUrl.searchParams.get('uid') || '1001').trim();
    const data = readData();
    const roomById = new Map(data.rooms.map((r) => [String(r.room_id), r]));
    const userById = new Map(data.users.map((u) => [String(u.id || u.user_id), u]));

    // الأصدقاء المتواجدون أونلاين في الغرف
    const onlineFriends = [];
    const seenFriends = new Set();
    for (const m of data.room_members) {
      const mUid = String(m.user_id || '');
      if (!mUid || seenFriends.has(mUid)) continue;
      seenFriends.add(mUid);
      const r = roomById.get(String(m.room_id));
      const u = userById.get(mUid);
      onlineFriends.push({
        user_id: mUid,
        name: m.user_name || (u && u.name) || `مستخدم ${mUid}`,
        avatar: m.avatar || (u && u.avatar) || 'icons/default_avatar.jpg',
        country_flag: (u && u.country_flag) || (r && r.country_flag) || '🇪🇬',
        room_id: String(m.room_id),
        room_number: r ? (r.room_number || r.room_id) : m.room_id,
        room_title: r ? (r.title || r.room_name) : `غرفة ${m.room_id}`,
      });
    }

    // الغرف التي تم الانضمام لها (بدون غرفتي الخاصة)
    const joinedIds = new Set(
      data.room_members.filter((m) => String(m.user_id) === uid).map((m) => String(m.room_id))
    );
    const joinedRooms = data.rooms.filter((r) => joinedIds.has(String(r.room_id)) && String(r.owner_id) !== uid);

    // الغرف المتابَعة
    const followedIds = new Set(
      data.followed_rooms.filter((f) => String(f.user_id) === uid).map((f) => String(f.room_id))
    );
    const followedRooms = data.rooms.filter((r) => followedIds.has(String(r.room_id)));

    // الغرف التي تم الانضمام لها حديثاً
    const recentVisits = data.recent_room_visits
      .filter((v) => String(v.user_id) === uid)
      .sort((a, b) => String(b.visited_at || '').localeCompare(String(a.visited_at || '')));
    const recentIds = [];
    for (const v of recentVisits) {
      const id = String(v.room_id);
      if (!recentIds.includes(id) && roomById.has(id)) recentIds.push(id);
    }
    const recentRooms = recentIds.length > 0
      ? recentIds.map((id) => roomById.get(id))
      : [...joinedRooms].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

    return sendJson(res, 200, {
      ok: true,
      online_friends: onlineFriends,
      joined_rooms: joinedRooms,
      followed_rooms: followedRooms,
      recent_rooms: recentRooms,
    });
  }

  if (pathname === '/api/rooms/follow' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const rid = String(body.room_id || '').trim();
      if (!rid) return sendJson(res, 400, { ok: false, error: 'room_id مطلوب' });
      const data = readData();
      const exists = data.followed_rooms.some((f) => String(f.user_id) === uid && String(f.room_id) === rid);
      if (exists && body.follow === false) {
        data.followed_rooms = data.followed_rooms.filter((f) => !(String(f.user_id) === uid && String(f.room_id) === rid));
      } else if (!exists && body.follow !== false) {
        data.followed_rooms.push({ user_id: uid, room_id: rid, created_at: new Date().toISOString() });
      }
      writeData(data);
      return sendJson(res, 200, { ok: true, followed: body.follow !== false });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/rooms.html' && req.method === 'GET') {
    res.writeHead(302, { Location: '/home2.html' });
    return res.end();
  }

  const normalizePhoneForAuth = (p) => {
    const digits = String(p || '').replace(/[^\d+]/g, '');
    if (!digits) return '';
    if (digits.startsWith('+200')) return '+20' + digits.slice(4);
    if (digits.startsWith('01') && digits.length === 11) return '+20' + digits.slice(1);
    if (digits.startsWith('20') && digits.length === 12) return '+' + digits;
    return digits;
  };

  const findUserByAuthIdentifier = (data, rawVal, rawPhone) => {
    const idf = String(rawVal || '').trim();
    const normPhone = normalizePhoneForAuth(rawPhone || idf);
    return data.users.find((x) => {
      if (idf && (String(x.id) === idf || String(x.user_id) === idf)) return true;
      if (idf && x.email && String(x.email).toLowerCase() === idf.toLowerCase()) return true;
      const uPhone = normalizePhoneForAuth(x.phone || '');
      if (normPhone && uPhone && uPhone === normPhone) return true;
      if (idf && x.phone && String(x.phone) === idf) return true;
      return false;
    });
  };

  if (pathname === '/api/check-phone' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const data = readData();
      const u = findUserByAuthIdentifier(data, body.identifier, body.phone);
      if (!u) {
        return sendJson(res, 200, { ok: true, exists: false, has_password: false });
      }
      return sendJson(res, 200, {
        ok: true,
        exists: true,
        has_password: Boolean(u.password),
        user_id: u.id,
        name: u.name || u.username || '',
        username: u.username || u.name || '',
        phone: u.phone || body.phone || '',
      });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  function issueSingleDeviceSession(user, data, req) {
    const oldToken = String(user.auth_token || '');
    const newToken = crypto.randomBytes(16).toString('hex');
    const nowIso = new Date().toISOString();
    user.auth_token = newToken;
    user.active_session_token = newToken;
    user.session_updated_at = nowIso;
    writeData(data);
    try {
      const ua = String((req && req.headers && req.headers['user-agent']) || '');
      const ip = String((req && req.socket && req.socket.remoteAddress) || '');
      db.setUserActiveSession(user.id, newToken, ua, ip);
    } catch (e) {}
    if (oldToken && oldToken !== newToken) {
      emitRealtimeEvent('session_replaced', {
        user_id: String(user.id),
        new_token: newToken,
        old_token: oldToken,
        reason: 'logged_in_other_device',
        ts: nowIso,
      });
    }
    return newToken;
  }

  if (pathname === '/api/register' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const name = String(body.name || body.username || '').trim();
      const phone = normalizePhoneForAuth(body.phone || '') || String(body.phone || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '').trim();
      const regMethod = String(body.register_method || 'mobile').trim().toLowerCase();
      const isOauthMethod = ['google', 'facebook', 'snapchat', 'apple', 'oauth'].includes(regMethod);
      if (!name || (!isOauthMethod && !password) || (!phone && !email)) {
        return sendJson(res, 400, { ok: false, error: 'الاسم ورقم الهاتف أو البريد وكلمة المرور مطلوبة' });
      }
      const data = readData();
      const exists = findUserByAuthIdentifier(data, email || phone, phone);
      if (exists) {
        return sendJson(res, 409, { ok: false, error: 'هذا الحساب مسجل بالفعل' });
      }
      const uid = String(body.user_id || body.uid || ('u_' + crypto.randomBytes(3).toString('hex'))).trim();
      const hasCountryInput = Boolean(body.country_code || body.nationality);
      const c = hasCountryInput ? resolveCountry(body.country_code || body.nationality, data.countries) : null;
      const dob = String(body.birth_date || body.dob || '').trim();
      if (dob && /^\d{4}-\d{2}-\d{2}$/.test(dob)) {
        const nowD = new Date();
        const maxD = new Date(nowD.getFullYear() - 18, nowD.getMonth(), nowD.getDate());
        const maxDobStr = `${maxD.getFullYear()}-${String(maxD.getMonth() + 1).padStart(2, '0')}-${String(maxD.getDate()).padStart(2, '0')}`;
        if (dob > maxDobStr) {
          return sendJson(res, 400, { ok: false, error: 'لازم تكون 18 سنة أو أكتر' });
        }
      }
      const DEFAULT_NEW_AVATAR = 'icons/default_new_avatar.png';
      const rawAvatar = String(body.avatar || '').trim();
      const cleanAvatar = (!rawAvatar || rawAvatar === 'icons/default_avatar.jpg') ? DEFAULT_NEW_AVATAR : rawAvatar;
      const newUser = {
        id: uid,
        user_id: uid,
        name,
        username: name,
        phone,
        email,
        password,
        auth_token: crypto.randomBytes(16).toString('hex'),
        avatar: cleanAvatar,
        photos: Array.isArray(body.photos) ? body.photos : [],
        gallery_photos: Array.isArray(body.gallery_photos) ? body.gallery_photos : [],
        bio: String(body.bio || '').trim(),
        gender: String(body.gender || '').trim(),
        birth_date: dob,
        dob,
        nationality: String(body.nationality || (c ? c.name : 'Egypt')).trim(),
        height: String(body.height_cm || body.height || '').trim(),
        weight: String(body.weight_kg || body.weight || '').trim(),
        field: String(body.field || '').trim(),
        job: String(body.job || body.profession || '').trim(),
        profession: String(body.profession || '').trim(),
        address: String(body.current_address || body.address || 'Egypt').trim(),
        area: String(body.area || '').trim(),
        voice: String(body.voice || '').trim(),
        register_method: String(body.register_method || 'mobile'),
        coins: Number(body.coins ?? 0) || 0,
        diamonds: Number(body.diamonds ?? 0) || 0,
        balance: Number(body.balance ?? 0) || 0,
        peak_level: Number(body.peak_level ?? 0) || 0,
        vip_level: Number(body.vip_level ?? body.peak_level ?? 0) || 0,
        vip: Number(body.vip ?? body.peak_level ?? 0) || 0,
        svip_level: Number(body.svip_level ?? 0) || 0,
        peak_exp: Number(body.peak_exp ?? 0) || 0,
        wealth_level: String(body.wealth_level || 'Lv0'),
        wealth_points: String(body.wealth_points ?? '0 / 1000'),
        charm_level: String(body.charm_level || 'Lv0'),
        charm_points: String(body.charm_points ?? '0 / 1000'),
        country_id: c ? c.id : 1,
        country_code: c ? c.code : 'EG',
        country_name: c ? c.name : 'Egypt',
        country_flag: c ? c.flag : 'Egypt',
        location_privacy: 'country_only',
        has_room: false,
        is_family_member: 0,
        profile_completed: 0,
        needs_profile_completion: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        version: 1,
      };
      const clientIp = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '').split(',')[0].trim();
      const provisioned = userStorage.ensureUserStorage(newUser, {
        ip: clientIp,
        ip_country: newUser.country_name || 'Egypt',
        country: newUser.country_name || 'Egypt',
        timezone: String(body.timezone || ''),
        location_privacy: 'country_only',
      });
      if (provisioned) {
        newUser.avatar = provisioned.avatar;
        newUser.cover_pic = provisioned.cover_pic;
      }
      data.users.push(newUser);
      writeData(data);
      issueSingleDeviceSession(newUser, data, req);
      syncPersonalSocialToExcel([uid]);
      try { roomSys.getPersonalDailyTasks(uid); } catch (_) {}
      const safeUser = { ...newUser };
      delete safeUser.password;
      return sendJson(res, 201, { ok: true, is_new: true, user_id: uid, token: newUser.auth_token, user: safeUser });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if ((pathname === '/api/login' || pathname === '/api/login-phone') && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const identifier = String(body.identifier || body.phone || body.email || body.user_id || body.uid || '').trim();
      const password = String(body.password || '').trim();
      if (!identifier && !body.phone) {
        return sendJson(res, 400, { ok: false, msg: 'أدخل رقم الهاتف أو معرّف الحساب وكلمة المرور' });
      }
      if (!password) {
        return sendJson(res, 400, { ok: false, msg: 'أدخل كلمة المرور' });
      }
      const data = readData();
      const u = findUserByAuthIdentifier(data, identifier, body.phone);
      if (!u) {
        return sendJson(res, 404, { ok: false, msg: 'الحساب غير موجود' });
      }
      if (String(u.password || '') !== password) {
        return sendJson(res, 401, { ok: false, msg: 'رقم المرور غير صحيح' });
      }
      const peakLevel = getUserPeakLevel(u);
      issueSingleDeviceSession(u, data, req);
      const myRoom = data.rooms.find((r) => String(r.owner_id) === String(u.id));
      const myFam = (data.families || []).find((f) => String(f.leader_id || f.owner_id) === String(u.id))
        || (data.family_members || []).find((fm) => String(fm.user_id) === String(u.id));
      const safeUser = {
        ...u,
        user_id: u.id,
        username: u.username || u.name,
        peak_level: peakLevel,
        vip_level: peakLevel,
        vip: peakLevel,
        has_room: Boolean(myRoom),
        my_room_id: myRoom ? String(myRoom.room_id) : null,
        private_room_id: myRoom ? String(myRoom.room_id) : null,
        is_family_member: myFam ? 1 : 0,
      };
      delete safeUser.password;
      return sendJson(res, 200, { ok: true, user_id: u.id, token: u.auth_token, user: safeUser });
    }).catch((err) => sendJson(res, 400, { ok: false, msg: err.message }));
  }

  if (pathname === '/api/oauth-login' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const loginKey = String(body.login_key || body.email || '').trim().toLowerCase();
      const loginUid = String(body.user_id || body.uid || '').trim();
      const name = String(body.name || '').trim();
      const data = readData();
      let u = null;
      if (loginUid) {
        u = data.users.find((x) => String(x.id) === loginUid || String(x.user_id) === loginUid);
      }
      if (!u && loginKey && !loginKey.startsWith('user.device@')) {
        u = findUserByAuthIdentifier(data, loginKey, body.phone);
      }
      if (!u && name) {
        u = data.users.find((x) => String(x.name || '').trim() === name || String(x.username || '').trim() === name);
      }
      if (!u) {
        return sendJson(res, 200, { ok: true, is_new: true });
      }
      const peakLevel = getUserPeakLevel(u);
      issueSingleDeviceSession(u, data, req);
      const myRoom = data.rooms.find((r) => String(r.owner_id) === String(u.id));
      const myFam = (data.families || []).find((f) => String(f.leader_id || f.owner_id) === String(u.id))
        || (data.family_members || []).find((fm) => String(fm.user_id) === String(u.id));
      const safeUser = {
        ...u,
        user_id: u.id,
        username: u.username || u.name,
        peak_level: peakLevel,
        vip_level: peakLevel,
        vip: peakLevel,
        has_room: Boolean(myRoom),
        my_room_id: myRoom ? String(myRoom.room_id) : null,
        private_room_id: myRoom ? String(myRoom.room_id) : null,
        is_family_member: myFam ? 1 : 0,
      };
      delete safeUser.password;
      return sendJson(res, 200, { ok: true, is_new: false, user_id: u.id, token: u.auth_token, user: safeUser });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/auth/verify' && (req.method === 'GET' || req.method === 'POST')) {
    const verifyToken = (uid, token, instanceId = '') => {
      const data = readData();
      const u = data.users.find((x) => String(x.id) === String(uid) || String(x.user_id) === String(uid));
      const hasMatchingUserToken = Boolean(u && token && u.auth_token && String(u.auth_token) === String(token));
      const hasMatchingDbSession = db.verifyUserSession(uid, token, instanceId);
      if (!hasMatchingUserToken || !hasMatchingDbSession) {
        return sendJson(res, 401, {
          ok: false,
          valid: false,
          code: 'SESSION_REPLACED',
          error: 'تم فتح الحساب في نافذة أو جهاز آخر، تم تسجيل خروجك تلقائياً'
        });
      }
      const peakLevel = getUserPeakLevel(u);
      const safeUser = {
        ...u,
        user_id: u.id,
        peak_level: peakLevel,
        vip_level: peakLevel,
        vip: peakLevel,
        profile_completed: Number(u.profile_completed ?? 1),
        needs_profile_completion: Number(u.profile_completed ?? 1) === 0,
      };
      delete safeUser.password;
      return sendJson(res, 200, { ok: true, valid: true, user_id: u.id, user: safeUser });
    };
    if (req.method === 'GET') {
      const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
      const token = String(reqUrl.searchParams.get('token') || '').trim();
      const instanceId = String(reqUrl.searchParams.get('instance_id') || '').trim();
      return verifyToken(uid, token, instanceId);
    }
    return parseBody(req).then((body) => verifyToken(body.user_id || body.uid || '', body.token || '', body.instance_id || ''))
      .catch(() => sendJson(res, 401, { ok: false, valid: false, code: 'SESSION_REPLACED', error: 'يجب تسجيل الدخول أولاً' }));
  }

  if (pathname === '/api/auth/session/claim' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '').trim();
      const token = String(body.token || '').trim();
      const instanceId = String(body.instance_id || '').trim();
      if (!uid || !token || !instanceId) {
        return sendJson(res, 400, { ok: false, code: 'INVALID_PARAMS', error: 'بيانات الجلسة غير مكتملة' });
      }
      const data = readData();
      const u = data.users.find((x) => String(x.id) === uid || String(x.user_id) === uid);
      if (!u || !u.auth_token || String(u.auth_token) !== token) {
        return sendJson(res, 401, { ok: false, code: 'SESSION_REPLACED', error: 'تم فتح الحساب في نافذة أو جهاز آخر، تم تسجيل خروجك تلقائياً' });
      }
      const claimed = db.claimUserSessionInstance(uid, token, instanceId);
      if (!claimed.ok) {
        return sendJson(res, 401, { ok: false, code: 'SESSION_REPLACED', error: 'تم فتح الحساب في نافذة أو جهاز آخر، تم تسجيل خروجك تلقائياً' });
      }
      if (claimed.previous_instance_id && claimed.previous_instance_id !== instanceId) {
        emitRealtimeEvent('session_instance_replaced', {
          user_id: uid,
          new_instance_id: instanceId,
          old_instance_id: claimed.previous_instance_id,
          reason: 'opened_in_another_tab_or_window',
          ts: new Date().toISOString(),
        });
      }
      return sendJson(res, 200, { ok: true, instance_id: instanceId });
    }).catch(() => sendJson(res, 400, { ok: false, error: 'Invalid request' }));
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '').trim();
      const token = String(body.token || '').trim();
      if (uid) {
        const cleared = db.clearUserActiveSession(uid, token);
        if (cleared) {
          const data = readData();
          const u = data.users.find((x) => String(x.id) === uid || String(x.user_id) === uid);
          if (u && (!token || String(u.auth_token || '') === token)) {
            u.auth_token = '';
            u.active_session_token = '';
            writeData(data);
          }
        }
      }
      return sendJson(res, 200, { ok: true });
    }).catch(() => sendJson(res, 200, { ok: true }));
  }

  if (pathname === '/api/me' && req.method === 'GET') {
    const reqUid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '1001').trim();
    const data = readData();
    let u = data.users.find((x) => String(x.id) === reqUid || String(x.user_id) === reqUid);
    if (!u) {
      u = data.users[0] || {
        id: reqUid,
        user_id: reqUid,
        name: 'أحمد',
        avatar: 'icons/default_avatar.jpg',
        country_id: 1,
        country_code: 'EG',
        country_name: 'مصر',
        country_flag: '🇪🇬',
      };
    }
    const peakLevel = getUserPeakLevel(u);
    const sl = db.getUserSocialLists(u.id);
    const enrichedUser = {
      ...u,
      peak_level: peakLevel,
      vip_level: peakLevel,
      vip: peakLevel,
      peak_exp: Number(u.peak_exp ?? u.vip_exp ?? 0) || 0,
      following_count: (sl.counts && sl.counts.following) || 0,
      friends_count: (sl.counts && sl.counts.friends) || 0,
      followers_count: (sl.counts && sl.counts.followers) || 0,
      location_privacy: u.location_privacy || 'country_only',
      version: Number(u.version || 1),
    };
    delete enrichedUser.lat;
    delete enrichedUser.lng;
    delete enrichedUser.district;
    delete enrichedUser.ip;
    delete enrichedUser.ip_country;
    delete enrichedUser.distance_from_me;
    return sendJson(res, 200, { ok: true, user_id: u.id, ...enrichedUser, user: enrichedUser });
  }

  if (pathname === '/api/location/update' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '').trim();
      if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
      const data = readData();
      const u = data.users.find((x) => String(x.id) === uid || String(x.user_id) === uid);
      const clientIp = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '').split(',')[0].trim();
      const granted = body.permission_granted === true;
      const priv = userStorage.updatePrivateLocation(uid, {
        country: (u && (u.country_name || u.nationality)) || body.country || 'Egypt',
        city: granted ? String(body.city || '') : '',
        district: granted ? String(body.district || '') : '',
        lat: granted && body.lat !== undefined ? Number(body.lat) : '',
        lng: granted && body.lng !== undefined ? Number(body.lng) : '',
        ip: clientIp,
        ip_country: (u && u.country_name) || 'Egypt',
        timezone: String(body.timezone || ''),
        permission_granted: body.permission_granted,
        is_open: body.is_open !== false,
        fb_location_consent: Boolean(body.fb_location_consent),
        fb_location: body.fb_location || null,
        purchase_address: body.purchase_address || null,
        amazon_location_consent: Boolean(body.amazon_location_consent),
        amazon_location: body.amazon_location || null,
        location_privacy: (u && u.location_privacy) || 'country_only',
      });
      if (u) {
        userStorage.syncUserToExcel(u, { location_private: priv });
      }
      return sendJson(res, 200, { ok: true, country: (u && (u.country_name || u.nationality)) || 'Egypt', location_privacy: priv.location_privacy });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/internal/distance' && req.method === 'GET') {
    const uidA = String(reqUrl.searchParams.get('uid_a') || '').trim();
    const uidB = String(reqUrl.searchParams.get('uid_b') || '').trim();
    if (!uidA || !uidB) return sendJson(res, 400, { ok: false, error: 'uid_a and uid_b required' });
    const readPriv = (id) => {
      const fp = path.join(userStorage.getUserDirs(id).docs, 'location_private.json');
      if (!fs.existsSync(fp)) return null;
      try { return JSON.parse(fs.readFileSync(fp, 'utf8')); } catch { return null; }
    };
    const a = readPriv(uidA);
    const b = readPriv(uidB);
    const km = (a && b) ? userStorage.calcDistanceKm(a.lat, a.lng, b.lat, b.lng) : null;
    if (km !== null) {
      userStorage.updatePrivateLocation(uidA, { distance_from_me: km });
    }
    return sendJson(res, 200, { ok: true, uid_a: uidA, uid_b: uidB, distance_km: km });
  }

  if (pathname === '/api/location/privacy' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '').trim();
      const allowed = new Set(['country_only', 'city', 'exact', 'off']);
      const mode = allowed.has(body.location_privacy) ? body.location_privacy : 'country_only';
      if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
      const data = readData();
      const u = data.users.find((x) => String(x.id) === uid || String(x.user_id) === uid);
      if (u) {
        u.location_privacy = mode;
        writeData(data);
        userStorage.ensureUserStorage(u, { location_privacy: mode });
      } else {
        userStorage.updatePrivateLocation(uid, { location_privacy: mode });
      }
      return sendJson(res, 200, { ok: true, location_privacy: mode });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/client/log' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      try {
        const line = `[${new Date().toISOString()}] ${JSON.stringify(body)}\n`;
        fs.appendFileSync(path.join(BASE_DIR, 'sync_errors.log'), line, 'utf8');
      } catch (e) {}
      return sendJson(res, 200, { ok: true });
    }).catch(() => sendJson(res, 200, { ok: false }));
  }

  const profileGetMap = {
    '/api/bio': 'bio',
    '/api/bio/me': 'bio',
    '/api/dob': 'dob',
    '/api/height/me': 'height',
    '/api/weight/me': 'weight',
    '/api/area/me': 'area',
    '/api/profession/me': 'profession',
    '/api/nationality/me': 'nationality',
    '/api/address/me': 'address',
    '/api/voice/me': 'voice',
  };
  if (profileGetMap[pathname] && req.method === 'GET') {
    const field = profileGetMap[pathname];
    const reqUid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '1001').trim();
    const data = readData();
    const u = data.users.find((x) => String(x.id) === reqUid || String(x.user_id) === reqUid) || data.users[0] || {};
    const val = u[field] || '';
    return sendJson(res, 200, { ok: true, [field]: val, value: val, data: val });
  }

  if ((pathname === '/api/profile/save' || pathname === '/api/update-avatar' || pathname === '/api/name' || pathname === '/api/bio') && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const reqUid = String(body.user_id || body.uid || body.id || '1001').trim();
      const data = readData();
      let u = data.users.find((x) => String(x.id) === reqUid || String(x.user_id) === reqUid);
      if (!u) {
        const defCountry = data.countries[0];
        u = {
          id: reqUid,
          user_id: reqUid,
          name: String(body.name || 'أحمد').trim(),
          coins: 0,
          diamonds: 0,
          country_id: defCountry.id,
          country_code: defCountry.code,
          country_name: defCountry.name,
          country_flag: defCountry.flag,
        };
        data.users.push(u);
      }

      if (body.avatar !== undefined || body.photo_url !== undefined) {
        const incomingAv = String((body.avatar ?? body.photo_url) || '').trim();
        if (incomingAv) {
          u.avatar = saveUserAvatarFile(u.id, incomingAv);
        } else if (!u.avatar) {
          u.avatar = 'icons/default_new_avatar.png';
        }
        syncUserAvatarEverywhere(data, u.id, u.avatar);
      } else if (!u.avatar && Number(u.profile_completed ?? 1) === 0) {
        u.avatar = 'icons/default_new_avatar.png';
      }
      if (body.country_id !== undefined || body.country_code !== undefined || body.nationality_name !== undefined || body.nationality !== undefined) {
        const c = resolveCountry(body.country_id ?? body.country_code ?? body.nationality_name ?? body.nationality, data.countries);
        if (c) {
          u.country_id = c.id;
          u.country_code = c.code;
          u.country_name = c.name;
          u.country_flag = c.flag;
        }
      }

      const skipKeys = new Set(['avatar', 'photo_url', 'user_id', 'uid', 'id']);
      for (const [k, v] of Object.entries(body)) {
        if (skipKeys.has(k) || v === undefined) continue;
        u[k] = v;
      }
      if (body.name !== undefined && body.avatar === undefined && body.photo_url === undefined) {
        syncUserAvatarEverywhere(data, u.id, null, u.name);
      }
      if (pathname === '/api/profile/save') {
        u.profile_completed = 1;
        u.needs_profile_completion = false;
      }
      u.version = Number(u.version || 0) + 1;
      u.updated_at = new Date().toISOString();
      if (body.cover_pic !== undefined) {
        u.cover_pic = userStorage.saveUserProfileImage(u.id, body.cover_pic, 'cover_pic');
      }
      userStorage.ensureUserStorage(u);
      writeData(data);
      try { db.updateRoomMemberAvatar(u.id, u.avatar || 'icons/default_avatar.jpg'); } catch (e) {}
      emitRealtimeEvent('profile_updated', {
        user_id: u.id,
        version: u.version,
        avatar: u.avatar || 'icons/default_avatar.jpg',
        name: u.name || '',
        bio: u.bio || '',
        updated_at: u.updated_at,
        v: u.version
      });
      return sendJson(res, 200, { ok: true, user: u });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/countries' && req.method === 'GET') {
    const data = readData();
    const countries = data.countries.filter((c) => !c.hidden).map((c) => ({
      id: c.id,
      code: c.code || c.country_code,
      country_code: c.code || c.country_code,
      name: c.name || c.country_name,
      country_name: c.name || c.country_name,
      flag: c.flag,
      rooms_count: data.rooms.filter((r) => Number(r.country_id) === Number(c.id) || String(r.country_code || '').toUpperCase() === (c.code || c.country_code)).length,
      users_count: data.users.filter((u) => Number(u.country_id) === Number(c.id) || String(u.country_code || '').toUpperCase() === (c.code || c.country_code)).length,
      families_count: data.families.filter((f) => Number(f.country_id) === Number(c.id) || String(f.country_code || '').toUpperCase() === (c.code || c.country_code)).length,
    }));
    return sendJson(res, 200, { ok: true, count: countries.length, countries });
  }

  if (pathname === '/api/users' && req.method === 'GET') {
    const q = (reqUrl.searchParams.get('q') || '').trim().toLowerCase();
    const countryParam = (reqUrl.searchParams.get('country') || '').trim().toUpperCase();
    const data = readData();
    let users = data.users;
    if (countryParam && countryParam !== 'ALL') {
      users = users.filter((u) => String(u.country_code || '').toUpperCase() === countryParam);
    }
    if (q) {
      users = users.filter((u) =>
        String(u.name || '').toLowerCase().includes(q) ||
        String(u.id || '').toLowerCase().includes(q) ||
        String(u.user_id || '').toLowerCase().includes(q) ||
        String(u.username || '').toLowerCase().includes(q) ||
        String(u.display_id || '').toLowerCase().includes(q) ||
        String(u.short_id || '').toLowerCase().includes(q) ||
        String(u.custom_id || '').toLowerCase().includes(q) ||
        String(u.country_name || '').toLowerCase().includes(q)
      );
      users.sort((a, b) => {
        const aExact = [a.id, a.user_id, a.username, a.display_id, a.short_id, a.custom_id]
          .some((v) => String(v || '').toLowerCase() === q);
        const bExact = [b.id, b.user_id, b.username, b.display_id, b.short_id, b.custom_id]
          .some((v) => String(v || '').toLowerCase() === q);
        if (aExact && !bExact) return -1;
        if (!aExact && bExact) return 1;
        return 0;
      });
    }
    const safeUsers = users.map((u) => {
      const { password, auth_token, ...safe } = u || {};
      return safe;
    });
    return sendJson(res, 200, { ok: true, count: safeUsers.length, users: safeUsers });
  }

  if (pathname === '/api/users' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const name = String(body.name || '').trim();
      const coins = Number(body.coins || 0);
      const data = readData();
      const country = resolveCountry(body.country_id ?? body.country_code ?? body.country ?? body.country_name, data.countries) || data.countries[0];
      if (!name) return sendJson(res, 400, { ok: false, error: 'يرجى إدخال اسم المستخدم' });

      const newId = body.id ? String(body.id) : `u_${crypto.randomBytes(3).toString('hex')}`;
      const savedAvatar = saveUserAvatarFile(newId, body.avatar ?? body.photo_url);
      const user = {
        ...body,
        id: newId,
        user_id: newId,
        name,
        avatar: savedAvatar,
        coins: Number.isFinite(coins) && coins >= 0 ? coins : 0,
        country_id: country.id,
        country_code: country.code,
        country_name: country.name,
        country_flag: country.flag,
        created_at: new Date().toISOString(),
      };
      const provisioned = userStorage.ensureUserStorage(user);
      if (provisioned) {
        user.avatar = provisioned.avatar;
        user.cover_pic = provisioned.cover_pic;
      }
      data.users.push(user);
      writeData(data);
      return sendJson(res, 201, { ok: true, id: user.id, user, data });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const mUserRest = pathname.match(/^\/api\/users\/([^/]+)$/);
  if (mUserRest && !['block'].includes(mUserRest[1])) {
    const targetUid = decodeURIComponent(mUserRest[1]);
    if (req.method === 'GET') {
      const user = db.getUserById(targetUid);
      if (!user) return sendJson(res, 404, { ok: false, error: 'المستخدم غير موجود' });
      return sendJson(res, 200, { ok: true, id: user.id, user });
    }
    if (req.method === 'PUT') {
      return parseBody(req).then((body) => {
        const data = readData();
        const idx = data.users.findIndex((u) => String(u.id) === targetUid || String(u.user_id) === targetUid);
        if (idx === -1) return sendJson(res, 404, { ok: false, error: 'المستخدم غير موجود' });
        const existing = data.users[idx];
        const country = (body.country_id || body.country_code || body.country_name)
          ? (resolveCountry(body.country_id ?? body.country_code ?? body.country_name, data.countries) || data.countries[0])
          : { id: existing.country_id, code: existing.country_code, name: existing.country_name, flag: existing.country_flag };
        const updated = {
          ...existing,
          ...body,
          id: String(existing.id),
          country_id: country.id,
          country_code: country.code,
          country_name: country.name,
          country_flag: country.flag,
          updated_at: new Date().toISOString(),
        };
        if (body.avatar && String(body.avatar).startsWith('data:image/')) {
          updated.avatar = saveUserAvatarFile(existing.id, body.avatar);
          syncUserAvatarEverywhere(data, existing.id, updated.avatar);
        }
        data.users[idx] = updated;
        writeData(data);
        emitRealtimeEvent('user_updated', { user: updated });
        return sendJson(res, 200, { ok: true, id: updated.id, user: updated });
      }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
    }
    if (req.method === 'DELETE') {
      const data = readData();
      const before = data.users.length;
      data.users = data.users.filter((u) => String(u.id) !== targetUid);
      if (data.users.length === before) return sendJson(res, 404, { ok: false, error: 'المستخدم غير موجود' });
      writeData(data);
      return sendJson(res, 200, { ok: true, deleted: true, id: targetUid });
    }
  }

  // جلب جميع إشعارات التفاعل المرسلة من الغرف للمستخدم من قاعدة البيانات
  if (pathname === '/api/notifications/interactions' && req.method === 'GET') {
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
    const notifications = db.getInteractionNotificationsForUser(uid);
    const pendingCount = notifications.filter((n) => n.status === 'pending').length;
    return sendJson(res, 200, { ok: true, user_id: uid, count: notifications.length, pending_count: pendingCount, notifications });
  }

  // عدد الرسائل غير المقروءة وتفاصيل أحدثها للمستخدم
  if (pathname === '/api/messages/unread' && req.method === 'GET') {
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
    const unreadCount = db.getUnreadMessagesCount(uid);
    return sendJson(res, 200, { ok: true, user_id: uid, unread_count: unreadCount });
  }

  if (pathname === '/api/messages/mark-read' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '').trim();
      if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
      const updated = db.markMessagesAsRead(uid);
      const unreadCount = db.getUnreadMessagesCount(uid);
      emitRealtimeEvent('messages_read', { user_id: uid, unread_count: unreadCount });
      return sendJson(res, 200, { ok: true, updated, unread_count: unreadCount });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  // RESTful /api/messages (GET, POST, PUT, DELETE) backed by SQLite messages table
  if (pathname === '/api/messages' && req.method === 'GET') {
    const rawMessages = db.getMessages({
      room_id: reqUrl.searchParams.get('room_id') || '',
      family_id: reqUrl.searchParams.get('family_id') || '',
      sender_id: reqUrl.searchParams.get('sender_id') || '',
      receiver_id: reqUrl.searchParams.get('receiver_id') || '',
    });
    const data = readData();
    const userAvatarMap = new Map(
      (data.users || []).map((u) => [String(u.id || u.user_id), u.avatar || 'icons/default_avatar.jpg'])
    );
    const sinceTs = Number(reqUrl.searchParams.get('since') || reqUrl.searchParams.get('after_ts') || 0);
    const messages = rawMessages
      .filter((m) => {
        if (!sinceTs) return true;
        const msgTs = Number(m.ts || 0) || (m.created_at ? Date.parse(m.created_at) : 0);
        return msgTs >= sinceTs;
      })
      .map((m) => {
        const sid = String(m.sender_id || '');
        const latestAv = userAvatarMap.get(sid);
        return latestAv ? { ...m, sender_avatar: latestAv, avatar: latestAv } : m;
      });
    return sendJson(res, 200, { ok: true, count: messages.length, messages });
  }
  if (pathname === '/api/messages' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const content = String(body.content || body.text || body.message || '').trim();
      if (!content) return sendJson(res, 400, { ok: false, error: 'محتوى الرسالة مطلوب' });
      const msg = db.insertMessage({ ...body, content });
      if (msg && msg.room_id) {
        const dNow = readData();
        addRoomPoints(dNow, msg.room_id, 1);
      }
      emitRealtimeEvent('message_created', { message: msg });
      return sendJson(res, 201, { ok: true, id: msg.id, message: msg });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }
  const mMsgRest = pathname.match(/^\/api\/messages\/(\d+)$/);
  if (mMsgRest) {
    const msgId = Number(mMsgRest[1]);
    if (req.method === 'PUT') {
      return parseBody(req).then((body) => {
        const updated = db.updateMessage(msgId, body);
        if (!updated) return sendJson(res, 404, { ok: false, error: 'الرسالة غير موجودة' });
        return sendJson(res, 200, { ok: true, id: updated.id, message: updated });
      }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
    }
    if (req.method === 'DELETE') {
      const ok = db.deleteMessage(msgId);
      if (!ok) return sendJson(res, 404, { ok: false, error: 'الرسالة غير موجودة' });
      return sendJson(res, 200, { ok: true, deleted: true, id: msgId });
    }
  }

  if (pathname === '/api/profile/country' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.id || '').trim();
      const country = resolveCountry(body.country_code || body.country || body.country_name);
      if (!uid) return sendJson(res, 400, { ok: false, error: 'معرف المستخدم مطلوب' });
      if (!country) return sendJson(res, 400, { ok: false, error: 'يرجى اختيار الدولة (إجباري)' });

      const data = readData();
      let user = data.users.find((u) => String(u.id) === uid || String(u.user_id) === uid);
      if (!user) {
        user = {
          id: uid,
          name: String(body.name || `مستخدم ${uid}`).trim(),
          coins: 0,
        };
        data.users.push(user);
      }
      user.country_code = country.country_code;
      user.country_name = country.country_name;
      user.country_flag = country.flag;
      writeData(data);
      return sendJson(res, 200, { ok: true, user });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname.startsWith('/api/users/') && pathname.endsWith('/coins') && req.method === 'POST') {
    const id = decodeURIComponent(pathname.slice('/api/users/'.length, -'/coins'.length));
    return parseBody(req).then((body) => {
      const delta = Number(body.delta);
      if (!Number.isFinite(delta)) return sendJson(res, 400, { error: 'قيمة العملات غير صحيحة' });

      const data = readData();
      const user = data.users.find((u) => String(u.id) === id || String(u.user_id) === id);
      if (!user) return sendJson(res, 404, { error: 'المستخدم غير موجود' });

      user.coins = Math.max(0, (Number(user.coins) || 0) + delta);
      let peakResult = null;
      if (delta > 0) {
        peakResult = applyPeakProgress(user, delta);
      } else {
        user.version = Number(user.version || 0) + 1;
        user.updated_at = new Date().toISOString();
      }
      writeData(data);
      emitRealtimeEvent('profile_updated', {
        user_id: user.id,
        peak_level: getUserPeakLevel(user),
        vip: getUserPeakLevel(user),
        vip_level: getUserPeakLevel(user),
        peak_exp: Number(user.peak_exp || 0),
        coins: user.coins,
        version: user.version,
      });
      if (peakResult && peakResult.upgraded) {
        emitRealtimeEvent('peak_updated', {
          user_id: user.id,
          old_level: peakResult.oldLevel,
          peak_level: peakResult.newLevel,
          peak_exp: peakResult.peak_exp,
        });
      }
      return sendJson(res, 200, { ok: true, user, peak_upgraded: !!(peakResult && peakResult.upgraded), peak_level: getUserPeakLevel(user), data });
    }).catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (pathname === '/api/wallet/transaction' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const amount = Number(body.amount || 0);
      const type = String(body.type || 'deposit').toLowerCase();
      const reason = String(body.reason || '').toLowerCase();
      const data = readData();
      let user = data.users.find((u) => String(u.id) === uid || String(u.user_id) === uid);
      if (!user) {
        user = { id: uid, user_id: uid, name: `مستخدم ${uid}`, avatar: 'icons/default_avatar.jpg', coins: 0, peak_level: 1, vip_level: 1, vip: 1, peak_exp: 4 };
        data.users.push(user);
      }
      if (Number.isFinite(Number(body.balance))) {
        user.coins = Math.max(0, Number(body.balance));
      } else if (Number.isFinite(amount)) {
        user.coins = Math.max(0, (Number(user.coins) || 0) + amount);
      }

      let peakResult = null;
      const isRecharge = type === 'deposit' || type === 'recharge' || reason.includes('recharge') || reason.includes('شحن');
      if (isRecharge && amount > 0) {
        peakResult = applyPeakProgress(user, amount);
      } else {
        user.version = Number(user.version || 0) + 1;
        user.updated_at = new Date().toISOString();
      }
      writeData(data);
      const peakLevel = getUserPeakLevel(user);
      emitRealtimeEvent('profile_updated', {
        user_id: user.id,
        peak_level: peakLevel,
        vip: peakLevel,
        vip_level: peakLevel,
        peak_exp: Number(user.peak_exp || 0),
        coins: user.coins,
        version: user.version,
      });
      if (peakResult && peakResult.upgraded) {
        emitRealtimeEvent('peak_updated', {
          user_id: user.id,
          old_level: peakResult.oldLevel,
          peak_level: peakResult.newLevel,
          peak_exp: peakResult.peak_exp,
        });
      }
      return sendJson(res, 200, { ok: true, user_id: user.id, coins: user.coins, peak_level: peakLevel, peak_exp: Number(user.peak_exp || 0), peak_upgraded: !!(peakResult && peakResult.upgraded), user });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/recharge' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const amount = Math.max(0, Math.floor(Number(body.amount || body.coins || 0)));
      if (!amount) return sendJson(res, 400, { ok: false, error: 'مبلغ الشحن مطلوب' });
      const data = readData();
      let user = data.users.find((u) => String(u.id) === uid || String(u.user_id) === uid);
      if (!user) {
        user = { id: uid, user_id: uid, name: `مستخدم ${uid}`, avatar: 'icons/default_avatar.jpg', coins: 0, peak_level: 1, vip_level: 1, vip: 1, peak_exp: 4 };
        data.users.push(user);
      }
      user.coins = Math.max(0, (Number(user.coins) || 0) + amount);
      const peakResult = applyPeakProgress(user, amount);
      usersDb.upsertUser(user);
      db.recordWalletRecharge(user.id, amount);
      writeData(data);
      emitRealtimeEvent('profile_updated', {
        user_id: user.id,
        peak_level: peakResult.newLevel,
        vip: peakResult.newLevel,
        vip_level: peakResult.newLevel,
        peak_exp: peakResult.peak_exp,
        coins: user.coins,
        version: user.version,
      });
      if (peakResult.upgraded) {
        emitRealtimeEvent('peak_updated', {
          user_id: user.id,
          old_level: peakResult.oldLevel,
          peak_level: peakResult.newLevel,
          peak_exp: peakResult.peak_exp,
        });
      }
      return sendJson(res, 200, { ok: true, user_id: user.id, coins: user.coins, peak_level: peakResult.newLevel, peak_exp: peakResult.peak_exp, peak_upgraded: peakResult.upgraded, user });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  // فك الماسات إلى كوينزات (يقرأ السعر الحي من db.getConversionRates، الافتراضي: 20000 ماسة = 6400 كوينز)
  if ((pathname === '/api/wallet/exchange' || pathname === '/api/diamonds/exchange') && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const diamonds = Math.max(0, Math.floor(Number(body.diamonds || body.amount || 0)));
      if (!diamonds) return sendJson(res, 400, { ok: false, error: 'عدد الماسات مطلوب' });
      const rates = db.getConversionRates();
      const coinsReceived = Math.floor((diamonds * rates.exchange_coins) / rates.exchange_diamonds);
      if (coinsReceived <= 0) {
        return sendJson(res, 400, { ok: false, error: 'المبلغ قليل جدًا للتحويل' });
      }
      const data = readData();
      let user = data.users.find((u) => String(u.id) === uid || String(u.user_id) === uid) || usersDb.getUserById(uid);
      if (!user) return sendJson(res, 404, { ok: false, error: 'المستخدم غير موجود' });
      const currentDiamonds = Math.max(0, Number(user.diamonds || 0));
      if (currentDiamonds < diamonds) {
        return sendJson(res, 400, { ok: false, error: 'رصيد الماسات غير كافٍ', diamonds: currentDiamonds });
      }
      user.diamonds = currentDiamonds - diamonds;
      user.coins = Math.max(0, Number(user.coins || 0)) + coinsReceived;
      user.version = Number(user.version || 0) + 1;
      user.updated_at = new Date().toISOString();
      usersDb.upsertUser(user);
      if (!data.users.some((u) => String(u.id) === uid || String(u.user_id) === uid)) {
        data.users.push(user);
      }
      db.recordDiamondExchange(user.id, diamonds, coinsReceived);
      writeData(data);
      emitRealtimeEvent('profile_updated', {
        user_id: user.id,
        coins: user.coins,
        diamonds: user.diamonds,
        version: user.version,
      });
      return sendJson(res, 200, {
        ok: true,
        user_id: user.id,
        diamonds_spent: diamonds,
        coins_received: coinsReceived,
        diamonds: user.diamonds,
        coins: user.coins,
        rate: `${rates.exchange_diamonds}_diamonds_to_${rates.exchange_coins}_coins`,
      });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/wallet/rates' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, rates: db.getConversionRates() });
  }

  if (pathname === '/api/update-level' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const data = readData();
      let user = data.users.find((u) => String(u.id) === uid || String(u.user_id) === uid);
      if (!user) {
        user = { id: uid, user_id: uid, name: `مستخدم ${uid}`, avatar: 'icons/default_avatar.jpg', coins: 0, peak_level: 1, vip_level: 1, vip: 1, peak_exp: 4 };
        data.users.push(user);
      }
      const oldLevel = getUserPeakLevel(user);
      const nextPeak = body.peak_level ?? body.vip_level ?? body.vip;
      if (nextPeak !== undefined) {
        const clamped = Math.max(1, Math.min(16, Number(nextPeak) || 1));
        user.peak_level = clamped;
        user.vip_level = clamped;
        user.vip = clamped;
      }
      if (body.vip_exp !== undefined || body.peak_exp !== undefined) {
        const expVal = Math.max(0, Number(body.peak_exp ?? body.vip_exp) || 0);
        user.peak_exp = expVal;
        user.vip_exp = expVal;
        const calc = calculatePeakLevel(expVal);
        if (calc > getUserPeakLevel(user)) {
          user.peak_level = calc;
          user.vip_level = calc;
          user.vip = calc;
        }
      }
      if (body.vip_points !== undefined) user.vip_points = Math.max(0, Number(body.vip_points) || 0);
      if (body.wealth_level !== undefined) user.wealth_level = Number(body.wealth_level) || 1;
      if (body.wealth_points !== undefined) user.wealth_points = Number(body.wealth_points) || 0;
      if (body.charm_level !== undefined) user.charm_level = Number(body.charm_level) || 1;
      if (body.charm_points !== undefined) user.charm_points = Number(body.charm_points) || 0;
      user.version = Number(user.version || 0) + 1;
      user.updated_at = new Date().toISOString();
      writeData(data);

      const newLevel = getUserPeakLevel(user);
      emitRealtimeEvent('profile_updated', {
        user_id: user.id,
        peak_level: newLevel,
        vip: newLevel,
        vip_level: newLevel,
        peak_exp: Number(user.peak_exp || 0),
        version: user.version,
      });
      if (newLevel !== oldLevel) {
        emitRealtimeEvent('peak_updated', {
          user_id: user.id,
          old_level: oldLevel,
          peak_level: newLevel,
          peak_exp: Number(user.peak_exp || 0),
        });
      }
      return sendJson(res, 200, { ok: true, user_id: user.id, peak_level: newLevel, user });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname.startsWith('/api/games/') && req.method === 'PUT') {
    const id = decodeURIComponent(pathname.slice('/api/games/'.length));
    return parseBody(req).then((body) => {
      const data = readData();
      const game = data.games.find((g) => g.id === id);
      if (!game) return sendJson(res, 404, { error: 'اللعبة غير موجودة' });

      game.enabled = typeof body.enabled === 'boolean' ? body.enabled : !game.enabled;
      writeData(data);
      return sendJson(res, 200, { game, data });
    }).catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (pathname === '/api/admin/conversion-rates' && req.method === 'GET') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    return sendJson(res, 200, { ok: true, rates: db.getConversionRates() });
  }

  if (pathname === '/api/admin/conversion-rates' && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح' });
    return parseBody(req).then((body) => {
      const rates = db.setConversionRates({
        recharge_coins: body.recharge_coins,
        recharge_diamonds: body.recharge_diamonds,
        exchange_diamonds: body.exchange_diamonds,
        exchange_coins: body.exchange_coins,
      });
      emitRealtimeEvent('conversion_rates_updated', { rates });
      return sendJson(res, 200, { ok: true, rates });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/admin/owner-stats' && req.method === 'GET') {
    if (!isAdminAuthorized(req)) {
      return sendJson(res, 401, { ok: false, error: 'غير مصرح - لوحة خاصة بالمالك فقط' });
    }
    const data = readData();
    const onlineSet = new Set(
      (data.room_members || []).map((m) => String(m.user_id || '')).filter(Boolean)
    );
    const walletStats = db.getOwnerWalletStats();
    let syncErrorsCount = 0;
    try {
      const logPath = path.join(BASE_DIR, 'sync_errors.log');
      if (fs.existsSync(logPath)) {
        const content = fs.readFileSync(logPath, 'utf8');
        syncErrorsCount = content.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
      }
    } catch {}
    return sendJson(res, 200, {
      ok: true,
      online_users_count: onlineSet.size,
      open_rooms_count: (data.rooms || []).length,
      today_recharged_coins: walletStats.today_recharged_coins,
      today_diamonds_from_gifts: walletStats.today_diamonds_from_gifts,
      today_diamonds_exchanged: walletStats.today_diamonds_exchanged,
      total_diamonds_sent: walletStats.total_diamonds_sent,
      total_diamonds_exchanged: walletStats.total_diamonds_exchanged,
      bank_balance: walletStats.bank_balance,
      bank_coins_balance: walletStats.bank_coins_balance,
      bank_profit_total: walletStats.bank_profit_total,
      conversion_rates: walletStats.conversion_rates,
      last_10_gifts: walletStats.last_10_gifts,
      last_20_gifts: walletStats.last_20_gifts,
      sync_errors_count: syncErrorsCount,
      active_server: 'server.js (Node.js - الأساسي)',
    });
  }

  if (pathname === '/api/admin/overview' && req.method === 'GET') {
    const data = readData();
    const nowIso = new Date().toISOString();
    const countries = data.countries.map((c) => ({
      ...c,
      rooms_count: data.rooms.filter((r) => Number(r.country_id) === Number(c.id) || String(r.country_code || '').toUpperCase() === (c.code || c.country_code)).length,
      users_count: data.users.filter((u) => Number(u.country_id) === Number(c.id) || String(u.country_code || '').toUpperCase() === (c.code || c.country_code)).length,
    }));
    const families = data.families.map((f) => ({
      ...f,
      status: f.is_banned || f.status === 'banned' ? 'banned' : 'active',
      members_count: data.family_members.filter((m) => String(m.family_id) === String(f.family_id)).length,
    }));
    const users = data.users.map((u) => {
      const uid = String(u.user_id || u.id);
      const reports = data.user_reports.filter((rp) => String(rp.target_user_id) === uid);
      const roomBans = new Set(data.room_bans.filter((b) => String(b.user_id) === uid).map((b) => String(b.room_id)));
      const userBlocks = new Set(data.user_blocks.filter((b) => String(b.target_user_id) === uid).map((b) => String(b.blocked_by_user_id)));
      const isTempBanned = Boolean(u.temp_ban_until && String(u.temp_ban_until) > nowIso);
      return {
        ...u,
        reports_count: reports.length,
        reports,
        room_bans_count: roomBans.size,
        user_blocks_count: userBlocks.size,
        permanent_ban: Boolean(u.permanent_ban),
        phone_ban: Boolean(u.phone_ban),
        is_temp_banned: isTempBanned,
        temp_ban_until: isTempBanned ? u.temp_ban_until : null,
      };
    });
    const rooms = data.rooms.map((r) => {
      const present = data.room_members.filter((m) => String(m.room_id) === String(r.room_id));
      return {
        ...r,
        online_count: present.length,
        present_members: present,
      };
    });
    return sendJson(res, 200, {
      ok: true,
      rooms,
      gifts: data.gifts,
      frames: data.frames,
      entrances: [],
      titles: [],
      users,
      games: data.games,
      families,
      countries,
    });
  }

  if ((pathname === '/api/reports/create' || pathname === '/api/user/report') && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const targetUid = String(body.target_user_id || body.user_id || '').trim();
      const reporterUid = String(body.reporter_id || body.from_user_id || '1001').trim();
      const reason = String(body.reason || 'مخالفة').trim();
      if (!targetUid) return sendJson(res, 400, { ok: false, error: 'target_user_id مطلوب' });
      const data = readData();
      const report = {
        id: `rep_${crypto.randomBytes(4).toString('hex')}`,
        target_user_id: targetUid,
        reporter_id: reporterUid,
        reason,
        details: String(body.details || '').trim(),
        created_at: new Date().toISOString(),
      };
      data.user_reports.push(report);
      db.addUserReport(report);
      writeData(data);
      return sendJson(res, 201, { ok: true, report });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if ((pathname === '/api/users/block' || pathname === '/api/user/block') && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const targetUid = String(body.target_user_id || body.user_id || '').trim();
      const byUid = String(body.blocked_by_user_id || body.by_user_id || body.my_uid || '1001').trim();
      if (!targetUid) return sendJson(res, 400, { ok: false, error: 'target_user_id مطلوب' });
      const data = readData();
      if (!data.user_blocks.some((b) => String(b.target_user_id) === targetUid && String(b.blocked_by_user_id) === byUid)) {
        data.user_blocks.push({
          id: `blk_${crypto.randomBytes(4).toString('hex')}`,
          target_user_id: targetUid,
          blocked_by_user_id: byUid,
          created_at: new Date().toISOString(),
        });
        writeData(data);
      }
      db.addUserBlock(byUid, targetUid);
      return sendJson(res, 200, { ok: true, is_blocked: true });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/user/relation-status' && req.method === 'GET') {
    const myUid = String(reqUrl.searchParams.get('my_uid') || reqUrl.searchParams.get('uid') || '1001').trim();
    const targetUid = String(reqUrl.searchParams.get('target_uid') || reqUrl.searchParams.get('target_user_id') || '').trim();
    if (!targetUid) return sendJson(res, 400, { ok: false, error: 'target_uid مطلوب' });
    const status = db.getUserRelationStatus(myUid, targetUid);
    return sendJson(res, 200, { ok: true, my_uid: myUid, target_uid: targetUid, ...status });
  }

  if (pathname === '/api/user/note' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const myUid = String(body.my_uid || body.owner_user_id || '1001').trim();
      const targetUid = String(body.target_uid || body.target_user_id || '').trim();
      const noteText = String(body.note_text || body.note || '').trim();
      if (!targetUid) return sendJson(res, 400, { ok: false, error: 'target_uid مطلوب' });
      const saved = db.setUserNote(myUid, targetUid, noteText);
      const data = readData();
      if (!Array.isArray(data.user_notes)) data.user_notes = [];
      const existing = data.user_notes.find((n) => String(n.owner_user_id) === myUid && String(n.target_user_id) === targetUid);
      if (existing) {
        existing.note_text = saved;
        existing.updated_at = new Date().toISOString();
      } else {
        data.user_notes.push({ owner_user_id: myUid, target_user_id: targetUid, note_text: saved, updated_at: new Date().toISOString() });
      }
      writeData(data);
      return sendJson(res, 200, { ok: true, note: saved });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/user/favorite' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const myUid = String(body.my_uid || body.owner_user_id || '1001').trim();
      const targetUid = String(body.target_uid || body.target_user_id || '').trim();
      const action = String(body.action || 'add').trim();
      if (!targetUid) return sendJson(res, 400, { ok: false, error: 'target_uid مطلوب' });
      const isFav = db.toggleUserFavorite(myUid, targetUid, action);
      const data = readData();
      if (!Array.isArray(data.user_favorites)) data.user_favorites = [];
      data.user_favorites = data.user_favorites.filter((f) => !(String(f.owner_user_id) === myUid && String(f.target_user_id) === targetUid));
      if (isFav) data.user_favorites.push({ owner_user_id: myUid, target_user_id: targetUid, created_at: new Date().toISOString() });
      writeData(data);
      return sendJson(res, 200, { ok: true, is_favorite: isFav });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  function syncPersonalSocialToExcel(userIds) {
    try {
      const ids = Array.from(new Set((Array.isArray(userIds) ? userIds : [userIds]).map((x) => String(x || '').trim()).filter(Boolean)));
      if (!ids.length) return;
      const items = ids.map((id) => {
        const u = db.getUserById(id) || {};
        const sl = db.getUserSocialLists(id);
        return {
          user_id: id,
          account_created_at: u.created_at || new Date().toISOString(),
          following_count: (sl.counts && sl.counts.following) || 0,
          friends_count: (sl.counts && sl.counts.friends) || 0,
          followers_count: (sl.counts && sl.counts.followers) || 0,
          following_list: (sl.following || []).map((x) => ({ id: x.id, name: x.name })),
          friends_list: (sl.friends || []).map((x) => ({ id: x.id, name: x.name })),
          followers_list: (sl.followers || []).map((x) => ({ id: x.id, name: x.name })),
        };
      });
      const { execFile } = require('child_process');
      const pyExe = 'C:\\Users\\m.ahmed\\AppData\\Local\\Programs\\Python\\Python310\\python.exe';
      const child = execFile(pyExe, [path.join(BASE_DIR, 'excel_user_sync.py'), '--sync-social-json'], { timeout: 15000 }, () => {});
      if (child.stdin) {
        child.stdin.write(JSON.stringify(items));
        child.stdin.end();
      }
    } catch (e) {}
  }

  if (pathname === '/api/creative/videos' && req.method === 'GET') {
    const limit = Math.max(1, Math.min(50, Number(reqUrl.searchParams.get('limit') || 20) || 20));
    const offset = Math.max(0, Number(reqUrl.searchParams.get('offset') || 0) || 0);
    const category = String(reqUrl.searchParams.get('category') || '').trim();
    const q = String(reqUrl.searchParams.get('q') || '').trim();
    const draftsOnly = reqUrl.searchParams.get('drafts') === '1' || reqUrl.searchParams.get('drafts') === 'true';
    const userId = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    const videos = db.getCreativeVideos({ limit, offset, category, q, draftsOnly, userId });
    return sendJson(res, 200, { ok: true, count: videos.length, has_more: videos.length === limit, videos });
  }

  if (pathname === '/api/creative/videos' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const title = String(body.title || '').trim();
      const category = String(body.category || 'لك').trim();
      const isDraft = body.is_draft ? 1 : 0;
      const vidId = 'vid_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);

      let videoUrl = String(body.video_url || '').trim();
      if (body.video_base64 && String(body.video_base64).includes('base64,')) {
        const m = String(body.video_base64).match(/^data:video\/([a-zA-Z0-9]+);base64,(.+)$/);
        const ext = m ? (m[1] === 'quicktime' ? 'mov' : m[1]) : 'mp4';
        const b64 = m ? m[2] : String(body.video_base64).split('base64,')[1];
        const vidDir = path.join(BASE_DIR, 'uploads', 'videos');
        fs.mkdirSync(vidDir, { recursive: true });
        const fileName = `${vidId}.${ext}`;
        fs.writeFileSync(path.join(vidDir, fileName), Buffer.from(b64, 'base64'));
        videoUrl = `/uploads/videos/${fileName}`;
      }
      if (!videoUrl) {
        return sendJson(res, 400, { ok: false, error: 'ملف الفيديو مطلوب' });
      }

      let thumbUrl = String(body.thumbnail_url || '').trim();
      if (body.thumbnail_base64 && String(body.thumbnail_base64).includes('base64,')) {
        const m = String(body.thumbnail_base64).match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
        const ext = m ? (m[1] === 'jpeg' ? 'jpg' : m[1].replace('+xml', '')) : 'jpg';
        const b64 = m ? m[2] : String(body.thumbnail_base64).split('base64,')[1];
        const thumbDir = path.join(BASE_DIR, 'uploads', 'thumbnails');
        fs.mkdirSync(thumbDir, { recursive: true });
        const tName = `${vidId}.${ext}`;
        fs.writeFileSync(path.join(thumbDir, tName), Buffer.from(b64, 'base64'));
        thumbUrl = `/uploads/thumbnails/${tName}`;
      }

      const saved = db.insertCreativeVideo({
        video_id: vidId,
        user_id: uid,
        title,
        category,
        video_url: videoUrl,
        thumbnail_url: thumbUrl,
        is_draft: isDraft,
      });
      emitRealtimeEvent('creative_video_created', { video: saved });
      return sendJson(res, 201, { ok: true, video: saved });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const creativeViewMatch = pathname.match(/^\/api\/creative\/videos\/([^/]+)\/view$/);
  if (creativeViewMatch && req.method === 'POST') {
    const vid = decodeURIComponent(creativeViewMatch[1]);
    const video = db.incrementCreativeVideoView(vid);
    if (!video) return sendJson(res, 404, { ok: false, error: 'الفيديو غير موجود' });
    return sendJson(res, 200, { ok: true, video });
  }

  const creativeLikeMatch = pathname.match(/^\/api\/creative\/videos\/([^/]+)\/like$/);
  if (creativeLikeMatch && req.method === 'POST') {
    const vid = decodeURIComponent(creativeLikeMatch[1]);
    const video = db.incrementCreativeVideoLike(vid);
    if (!video) return sendJson(res, 404, { ok: false, error: 'الفيديو غير موجود' });
    return sendJson(res, 200, { ok: true, video });
  }

  // ==================== 4-Table System (reels, posts, lives, ads) + Storage ====================
  function saveBase64MediaToStorage(b64Input, subdir, filePrefix, defaultExt = 'mp4') {
    const raw = String(b64Input || '').trim();
    if (!raw || !raw.includes('base64,')) return '';
    const m = raw.match(/^data:([a-zA-Z0-9+-]+)\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
    let ext = defaultExt;
    let payload = raw.split('base64,')[1];
    if (m) {
      const sub = m[2].toLowerCase();
      if (sub === 'quicktime') ext = 'mov';
      else if (sub === 'jpeg') ext = 'jpg';
      else ext = sub.replace('+xml', '');
      payload = m[3];
    }
    const targetDir = path.join(BASE_DIR, 'uploads', subdir);
    fs.mkdirSync(targetDir, { recursive: true });
    const fname = `${filePrefix}.${ext}`;
    fs.writeFileSync(path.join(targetDir, fname), Buffer.from(payload, 'base64'));
    return `/uploads/${subdir}/${fname}`;
  }

  function deleteStorageFileByUrl(mediaUrl) {
    const u = String(mediaUrl || '').trim();
    if (!u.startsWith('/uploads/')) return false;
    const cleanRel = u.split('?')[0].replace(/^\/+/, '');
    const full = path.normalize(path.join(BASE_DIR, cleanRel));
    if (!full.startsWith(path.join(BASE_DIR, 'uploads'))) return false;
    try {
      if (fs.existsSync(full) && !fs.statSync(full).isDirectory()) {
        fs.unlinkSync(full);
        return true;
      }
    } catch {}
    return false;
  }

  function enrichAuthor(userId) {
    const u = db.getUserById(String(userId || '').trim());
    const counts = db.getUserFollowCounts(String(userId || '').trim());
    return {
      user_id: String(userId || ''),
      author_name: (u && u.name) || ('نجم ' + userId),
      author_avatar: (u && u.avatar) || 'icons/default_avatar.jpg',
      country_code: (u && u.country_code) || 'EG',
      country_flag: (u && u.country_flag) || '',
      followers_count: counts.followers_count,
    };
  }

  // --- REELS ---
  if (pathname === '/api/reels' && req.method === 'GET') {
    const limit = Math.max(1, Math.min(100, Number(reqUrl.searchParams.get('limit') || 30) || 30));
    const offset = Math.max(0, Number(reqUrl.searchParams.get('offset') || 0) || 0);
    const userId = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    const draftsOnly = reqUrl.searchParams.get('drafts') === '1' || reqUrl.searchParams.get('drafts') === 'true';
    const reels = db.getReels({ limit, offset, userId, draftsOnly }).map((r) => ({ ...r, ...enrichAuthor(r.user_id) }));
    return sendJson(res, 200, { ok: true, count: reels.length, reels });
  }

  if (pathname === '/api/reels' && req.method === 'POST') {
    return parseBody(req).then(async (body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const title = String(body.title || '').trim();
      const mod = await geminiService.moderateContent(db, { title, category: body.category, type: 'reel' });
      if (!mod.allowed) {
        db.addGeminiLog('moderation_reject', `رفض ريلز جديد من ${uid}: ${mod.reason}`, uid);
        return sendJson(res, 400, { ok: false, error: `تم رفض الفيديو بواسطة Gemini: ${mod.reason}` });
      }
      const reelId = 'reel_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      let videoUrl = String(body.video_url || '').trim();
      if (body.video_base64) {
        videoUrl = saveBase64MediaToStorage(body.video_base64, 'reels', reelId, 'mp4') || videoUrl;
      }
      if (!videoUrl) return sendJson(res, 400, { ok: false, error: 'ملف الفيديو مطلوب' });
      let thumbUrl = String(body.thumbnail_url || '').trim();
      if (body.thumbnail_base64) {
        thumbUrl = saveBase64MediaToStorage(body.thumbnail_base64, 'thumbnails', reelId, 'jpg') || thumbUrl;
      }
      const author = db.getUserById(uid) || {};
      const source = body.source === 'من النت - متداول' ? 'من النت - متداول' : 'من عندنا';
      const saved = db.insertReel({
        reel_id: reelId,
        user_id: uid,
        video_url: videoUrl,
        thumbnail_url: thumbUrl,
        is_draft: body.is_draft ? 1 : 0,
        title,
        source,
        country_code: String(body.country_code || author.country_code || 'EG').toUpperCase(),
        category: mod.category || String(body.category || 'general'),
      });
      emitRealtimeEvent('reel_created', { reel: saved });
      return sendJson(res, 201, { ok: true, reel: { ...saved, ...enrichAuthor(uid) } });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const reelViewMatch = pathname.match(/^\/api\/reels\/([^/]+)\/view$/);
  if (reelViewMatch && req.method === 'POST') {
    const rid = decodeURIComponent(reelViewMatch[1]);
    const reel = db.incrementReelView(rid);
    if (!reel) return sendJson(res, 404, { ok: false, error: 'الريلز غير موجود' });
    const viewerUid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    if (viewerUid) {
      db.recordUserTasteInteraction(viewerUid, { type: 'view', category: reel.category, country_code: reel.country_code });
    }
    return sendJson(res, 200, { ok: true, reel });
  }

  const reelLikeMatch = pathname.match(/^\/api\/reels\/([^/]+)\/like$/);
  if (reelLikeMatch && req.method === 'POST') {
    const rid = decodeURIComponent(reelLikeMatch[1]);
    const reel = db.incrementReelLike(rid);
    if (!reel) return sendJson(res, 404, { ok: false, error: 'الريلز غير موجود' });
    const viewerUid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    if (viewerUid) {
      db.recordUserTasteInteraction(viewerUid, { type: 'like', category: reel.category, country_code: reel.country_code });
    }
    return sendJson(res, 200, { ok: true, reel });
  }

  const reelDeleteMatch = pathname.match(/^\/api\/reels\/([^/]+)$/);
  if (reelDeleteMatch && req.method === 'DELETE') {
    const rid = decodeURIComponent(reelDeleteMatch[1]);
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    const deleted = db.deleteReel(rid, uid);
    if (deleted === false) return sendJson(res, 403, { ok: false, error: 'غير مسموح بحذف ريلز مستخدم آخر' });
    if (!deleted) return sendJson(res, 404, { ok: false, error: 'الريلز غير موجود' });
    deleteStorageFileByUrl(deleted.video_url);
    deleteStorageFileByUrl(deleted.thumbnail_url);
    return sendJson(res, 200, { ok: true, deleted });
  }

  // --- POSTS ---
  if (pathname === '/api/posts' && req.method === 'GET') {
    const limit = Math.max(1, Math.min(100, Number(reqUrl.searchParams.get('limit') || 30) || 30));
    const offset = Math.max(0, Number(reqUrl.searchParams.get('offset') || 0) || 0);
    const userId = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    const draftsOnly = reqUrl.searchParams.get('drafts') === '1' || reqUrl.searchParams.get('drafts') === 'true';
    const posts = db.getPosts({ limit, offset, userId, draftsOnly }).map((p) => ({ ...p, ...enrichAuthor(p.user_id) }));
    return sendJson(res, 200, { ok: true, count: posts.length, posts });
  }

  if (pathname === '/api/posts' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const postId = 'post_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      let imageUrl = String(body.image_url || '').trim();
      let videoUrl = String(body.video_url || '').trim();
      if (body.image_base64) {
        imageUrl = saveBase64MediaToStorage(body.image_base64, 'posts', postId + '_img', 'jpg') || imageUrl;
      }
      if (body.video_base64) {
        videoUrl = saveBase64MediaToStorage(body.video_base64, 'posts', postId + '_vid', 'mp4') || videoUrl;
      }
      const caption = String(body.caption || '').trim();
      if (!imageUrl && !videoUrl && !caption) {
        return sendJson(res, 400, { ok: false, error: 'المحتوى أو النص مطلوب' });
      }
      const saved = db.insertPost({
        post_id: postId,
        user_id: uid,
        image_url: imageUrl,
        video_url: videoUrl,
        caption,
        is_draft: body.is_draft ? 1 : 0,
      });
      emitRealtimeEvent('post_created', { post: saved });
      return sendJson(res, 201, { ok: true, post: { ...saved, ...enrichAuthor(uid) } });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const postLikeMatch = pathname.match(/^\/api\/posts\/([^/]+)\/like$/);
  if (postLikeMatch && req.method === 'POST') {
    const pid = decodeURIComponent(postLikeMatch[1]);
    const post = db.incrementPostLike(pid);
    if (!post) return sendJson(res, 404, { ok: false, error: 'المنشور غير موجود' });
    return sendJson(res, 200, { ok: true, post });
  }

  const postDeleteMatch = pathname.match(/^\/api\/posts\/([^/]+)$/);
  if (postDeleteMatch && req.method === 'DELETE') {
    const pid = decodeURIComponent(postDeleteMatch[1]);
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    const deleted = db.deletePost(pid, uid);
    if (deleted === false) return sendJson(res, 403, { ok: false, error: 'غير مسموح بحذف منشور مستخدم آخر' });
    if (!deleted) return sendJson(res, 404, { ok: false, error: 'المنشور غير موجود' });
    deleteStorageFileByUrl(deleted.image_url);
    deleteStorageFileByUrl(deleted.video_url);
    return sendJson(res, 200, { ok: true, deleted });
  }

  // --- LIVES ---
  if (pathname === '/api/lives' && req.method === 'GET') {
    const limit = Math.max(1, Math.min(100, Number(reqUrl.searchParams.get('limit') || 50) || 50));
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '1001').trim();
    const viewer = db.getUserById(uid) || {};
    const social = db.getUserSocialLists(uid);
    const followingSet = new Set((social.following || []).map((f) => String(f.id)));
    const lives = geminiService.rankLivesForUser(db, { userId: uid, viewer, followingSet, enrichAuthor, limit });
    return sendJson(res, 200, { ok: true, count: lives.length, lives });
  }

  if (pathname === '/api/lives/rewards' && req.method === 'GET') {
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '1001').trim();
    const u = db.getUserById(uid) || {};
    const counts = db.getUserFollowCounts(uid);
    const pastLives = db.getUserEndedLives(uid, { limit: 100 });
    const level = Number(u.peak_level || 1);
    const totalMinutes = pastLives.length * 25 + level * 10;
    const progressPct = Math.min(100, Math.max(8, (totalMinutes % 100) || 35));
    const rewardCoins = 50 + level * 25 + pastLives.length * 10;
    return sendJson(res, 200, {
      ok: true,
      user_id: uid,
      rewards_title: `مكافآت البث المتزايدة (+${rewardCoins} 🪙)`,
      progress_text: `تابع التقدم (${progressPct}%)`,
      progress_pct: progressPct,
      reward_coins: rewardCoins,
      followers_count: counts.followers_count,
    });
  }

  if (pathname === '/api/lives/start' && req.method === 'POST') {
    return parseBody(req).then(async (body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const title = String(body.title || 'بث مباشر LIVE STAR').trim();
      const mod = await geminiService.moderateContent(db, { title, category: 'live', type: 'live' });
      if (!mod.allowed) {
        db.addGeminiLog('moderation_reject', `منع بدء لايف من ${uid}: ${mod.reason}`, uid);
        return sendJson(res, 400, { ok: false, error: `تم رفض عنوان البث بواسطة Gemini: ${mod.reason}` });
      }
      const roomId = String(body.room_id || '').trim();
      const u = db.getUserById(uid);
      let thumbUrl = String(body.thumbnail_url || (u && u.avatar) || 'icons/default_avatar.jpg').trim();
      if (body.thumbnail_base64) {
        const lidTemp = 'live_' + Date.now();
        thumbUrl = saveBase64MediaToStorage(body.thumbnail_base64, 'thumbnails', lidTemp, 'jpg') || thumbUrl;
      }
      const saved = db.startLive({
        user_id: uid,
        title,
        thumbnail_url: thumbUrl,
        room_id: roomId,
        viewers_count: Math.max(1, Number(body.viewers_count || 1) || 1),
      });
      emitRealtimeEvent('live_started', { live: saved });
      return sendJson(res, 201, { ok: true, live: { ...saved, is_live: true, ...enrichAuthor(uid) } });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const liveEndMatch = pathname.match(/^\/api\/lives\/([^/]+)\/end$/);
  if (liveEndMatch && req.method === 'POST') {
    const lid = decodeURIComponent(liveEndMatch[1]);
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.uid || '').trim();
      const ended = db.endLive(lid, uid);
      if (!ended) return sendJson(res, 404, { ok: false, error: 'البث غير موجود' });
      emitRealtimeEvent('live_ended', { live: ended });
      return sendJson(res, 200, { ok: true, live: { ...ended, is_live: Boolean(ended.is_live) } });
    }).catch(() => {
      const ended = db.endLive(lid);
      if (!ended) return sendJson(res, 404, { ok: false, error: 'البث غير موجود' });
      return sendJson(res, 200, { ok: true, live: { ...ended, is_live: Boolean(ended.is_live) } });
    });
  }

  const liveViewersMatch = pathname.match(/^\/api\/lives\/([^/]+)\/viewers$/);
  if (liveViewersMatch && req.method === 'POST') {
    const lid = decodeURIComponent(liveViewersMatch[1]);
    return parseBody(req).then((body) => {
      const delta = body.delta !== undefined ? Number(body.delta) : 1;
      const live = db.updateLiveViewers(lid, delta);
      if (!live) return sendJson(res, 404, { ok: false, error: 'البث غير موجود' });
      return sendJson(res, 200, { ok: true, live });
    });
  }

  const liveLikeMatch = pathname.match(/^\/api\/lives\/([^/]+)\/like$/);
  if (liveLikeMatch && req.method === 'POST') {
    const lid = decodeURIComponent(liveLikeMatch[1]);
    const live = db.incrementLiveLike(lid);
    if (!live) return sendJson(res, 404, { ok: false, error: 'البث غير موجود' });
    return sendJson(res, 200, { ok: true, live });
  }

  // --- ADS ---
  if (pathname === '/api/ads' && req.method === 'GET') {
    const limit = Math.max(1, Math.min(50, Number(reqUrl.searchParams.get('limit') || 20) || 20));
    const ads = db.getActiveAds({ limit }).map((a) => ({ ...a, is_active: Boolean(a.is_active), ...enrichAuthor(a.user_id) }));
    return sendJson(res, 200, { ok: true, count: ads.length, ads });
  }

  if (pathname === '/api/ads' && req.method === 'POST') {
    return parseBody(req).then(async (body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const title = String(body.title || '').trim();
      const mod = await geminiService.moderateContent(db, { title, category: body.category, type: 'ad' });
      if (!mod.allowed) {
        db.addGeminiLog('moderation_reject', `رفض إعلان من ${uid}: ${mod.reason}`, uid);
        return sendJson(res, 400, { ok: false, error: `تم رفض الإعلان بواسطة Gemini: ${mod.reason}` });
      }
      const adId = 'ad_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      let videoUrl = String(body.video_url || '').trim();
      if (body.video_base64) {
        videoUrl = saveBase64MediaToStorage(body.video_base64, 'ads', adId, 'mp4') || videoUrl;
      }
      if (!videoUrl) return sendJson(res, 400, { ok: false, error: 'فيديو الإعلان مطلوب' });
      const source = body.source === 'إعلان عام من النت' ? 'إعلان عام من النت' : 'إعلان خاص بنا';
      const saved = db.insertAd({
        ad_id: adId,
        user_id: uid,
        video_url: videoUrl,
        budget: Number(body.budget || 0) || 0,
        target: String(body.target || '').trim(),
        is_active: body.is_active === false || body.is_active === 0 ? 0 : 1,
        title,
        thumbnail_url: String(body.thumbnail_url || '').trim(),
        source,
        category: mod.category || String(body.category || 'general'),
      });
      return sendJson(res, 201, { ok: true, ad: saved });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  const adViewMatch = pathname.match(/^\/api\/ads\/([^/]+)\/view$/);
  if (adViewMatch && req.method === 'POST') {
    const aid = decodeURIComponent(adViewMatch[1]);
    const ad = db.incrementAdView(aid);
    if (!ad) return sendJson(res, 404, { ok: false, error: 'الإعلان غير موجود' });
    const viewerUid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    if (viewerUid) {
      db.recordUserTasteInteraction(viewerUid, { type: 'view', category: ad.category });
    }
    return sendJson(res, 200, { ok: true, ad });
  }

  const adLikeMatch = pathname.match(/^\/api\/ads\/([^/]+)\/like$/);
  if (adLikeMatch && req.method === 'POST') {
    const aid = decodeURIComponent(adLikeMatch[1]);
    const ad = db.incrementAdLike(aid);
    if (!ad) return sendJson(res, 404, { ok: false, error: 'الإعلان غير موجود' });
    const viewerUid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    if (viewerUid) {
      db.recordUserTasteInteraction(viewerUid, { type: 'like', category: ad.category });
    }
    return sendJson(res, 200, { ok: true, ad });
  }

  // --- COMMENTS ---
  if (pathname === '/api/media/comments' && req.method === 'GET') {
    const targetType = String(reqUrl.searchParams.get('target_type') || '').trim();
    const targetId = String(reqUrl.searchParams.get('target_id') || '').trim();
    if (!targetType || !targetId) return sendJson(res, 400, { ok: false, error: 'target_type و target_id مطلوبان' });
    const comments = db.getMediaComments(targetType, targetId);
    return sendJson(res, 200, { ok: true, comments });
  }

  if (pathname === '/api/media/comments' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const targetType = String(body.target_type || '').trim();
      const targetId = String(body.target_id || '').trim();
      const uid = String(body.user_id || body.uid || '1001').trim();
      const text = String(body.text || '').trim();
      if (!targetType || !targetId || !text) {
        return sendJson(res, 400, { ok: false, error: 'البيانات غير مكتملة' });
      }
      const saved = db.addMediaComment({ target_type: targetType, target_id: targetId, user_id: uid, text });
      const author = enrichAuthor(uid);
      return sendJson(res, 201, {
        ok: true,
        comment: { ...saved, user_name: author.author_name, user_avatar: author.author_avatar },
      });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  // --- PERSONALIZED OUTER FEED (Gemini-curated: reels + active lives + active ads) ---
  if (pathname === '/api/feed' && req.method === 'GET') {
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '1001').trim();
    const limit = Math.max(1, Math.min(100, Number(reqUrl.searchParams.get('limit') || 40) || 40));
    const viewer = db.getUserById(uid) || {};
    const social = db.getUserSocialLists(uid);
    const followingSet = new Set((social.following || []).map((f) => String(f.id)));
    return geminiService.curateFeedForUser(db, {
      userId: uid,
      viewer,
      followingSet,
      enrichAuthor,
      limit,
    }).then((result) => sendJson(res, 200, {
      ok: true,
      user_id: uid,
      mode: result.mode,
      gemini_active: result.gemini_active,
      count: result.items.length,
      items: result.items,
      counts: result.counts,
    })).catch((err) => sendJson(res, 500, { ok: false, error: err.message }));
  }

  // --- SERVER-SIDE GEMINI AI STUDIO TOOLS (AI Self, Remove BG, Image Edit/Describe, AutoCut, Video Caption/Translate) ---
  if (pathname === '/api/ai/self' && req.method === 'POST') {
    return parseBody(req).then(async (body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const result = await geminiService.runAiSelfTool(db, BASE_DIR, {
        userId: uid,
        imageBase64: body.image_base64 || '',
        stylePrompt: body.style_prompt || body.prompt || 'صورة شخصية احترافية',
      });
      return sendJson(res, 200, result);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/ai/remove-bg' && req.method === 'POST') {
    return parseBody(req).then(async (body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const result = await geminiService.runRemoveBackgroundTool(db, BASE_DIR, {
        userId: uid,
        imageBase64: body.image_base64 || '',
      });
      return sendJson(res, 200, result);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/ai/image-edit' && req.method === 'POST') {
    return parseBody(req).then(async (body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const result = await geminiService.runImageEditAndDescribeTool(db, BASE_DIR, {
        userId: uid,
        imageBase64: body.image_base64 || '',
        instruction: body.instruction || body.prompt || 'اشرح الصورة',
      });
      return sendJson(res, 200, result);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/ai/autocut' && req.method === 'POST') {
    return parseBody(req).then(async (body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const result = await geminiService.runAutoCutTool(db, {
        userId: uid,
        title: body.title || '',
        durationSec: body.duration_sec || 30,
        style: body.style || 'dynamic',
      });
      return sendJson(res, 200, result);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/ai/video-caption' && req.method === 'POST') {
    return parseBody(req).then(async (body) => {
      const uid = String(body.user_id || body.uid || '1001').trim();
      const result = await geminiService.runVideoCaptionAndTranslateTool(db, {
        userId: uid,
        title: body.title || '',
        transcript: body.transcript || '',
        targetLang: body.target_lang || 'ar',
      });
      return sendJson(res, 200, result);
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  // --- OWNER-ONLY GEMINI ADMIN CONTROLS ---
  if (pathname === '/api/admin/gemini/config' && req.method === 'GET') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح — لصاحب البرنامج فقط' });
    const cfg = db.getGeminiConfig();
    const activeKey = geminiService.getApiKey(db);
    return sendJson(res, 200, {
      ok: true,
      config: {
        ...cfg,
        api_key: '',
        has_api_key: Boolean(activeKey),
        api_key_masked: geminiService.maskApiKey(activeKey),
      },
      stats: {
        reels_private: db.getReels({ limit: 200, source: 'من عندنا' }).length,
        reels_online: db.getReels({ limit: 200, source: 'من النت - متداول' }).length,
        ads_private: db.getActiveAds({ limit: 100, source: 'إعلان خاص بنا' }).length,
        ads_online: db.getActiveAds({ limit: 100, source: 'إعلان عام من النت' }).length,
        active_lives: db.getActiveLives({ limit: 100 }).length,
      },
      logs: db.getGeminiLogs(30),
    });
  }

  if (pathname === '/api/admin/gemini/config' && req.method === 'PUT') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح — لصاحب البرنامج فقط' });
    return parseBody(req).then((body) => {
      const patch = {};
      if (body.feed_mode) patch.feed_mode = body.feed_mode;
      if (body.forbidden_rules !== undefined) patch.forbidden_rules = String(body.forbidden_rules);
      if (body.boost_rules !== undefined) patch.boost_rules = String(body.boost_rules);
      if (body.demote_rules !== undefined) patch.demote_rules = String(body.demote_rules);
      if (body.ad_targeting_rules !== undefined) patch.ad_targeting_rules = String(body.ad_targeting_rules);
      if (body.ad_interval !== undefined) patch.ad_interval = Number(body.ad_interval) || 3;
      if (body.daily_trending_hour !== undefined) patch.daily_trending_hour = Number(body.daily_trending_hour);
      if (body.api_key && String(body.api_key).trim()) patch.api_key = String(body.api_key).trim();
      const saved = db.saveGeminiConfig(patch);
      db.addGeminiLog('admin_rules_update', `تم تحديث قواعد Gemini (الوضع: ${saved.feed_mode})`);
      return sendJson(res, 200, {
        ok: true,
        config: { ...saved, api_key: '', has_api_key: Boolean(geminiService.getApiKey(db)), api_key_masked: geminiService.maskApiKey(geminiService.getApiKey(db)) },
      });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/admin/gemini/mode' && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح — لصاحب البرنامج فقط' });
    return parseBody(req).then((body) => {
      const mode = String(body.feed_mode || '').trim();
      if (!['private_only', 'online_only', 'both'].includes(mode)) {
        return sendJson(res, 400, { ok: false, error: 'وضع غير صحيح' });
      }
      const saved = db.saveGeminiConfig({ feed_mode: mode });
      db.addGeminiLog('mode_switch', `تم التبديل الفوري لوضع التشغيل: ${mode}`);
      emitRealtimeEvent('gemini_mode_changed', { feed_mode: mode });
      return sendJson(res, 200, { ok: true, feed_mode: saved.feed_mode });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/admin/gemini/sync-trending' && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح — لصاحب البرنامج فقط' });
    return parseBody(req).then(async (body) => {
      const countries = Array.isArray(body.countries) && body.countries.length ? body.countries : ['EG', 'SA'];
      const result = await geminiService.syncTrendingReels(db, { countries });
      return sendJson(res, 200, result);
    }).catch((err) => sendJson(res, 500, { ok: false, error: err.message }));
  }

  if (pathname === '/api/admin/gemini/sync-ads' && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح — لصاحب البرنامج فقط' });
    return geminiService.syncOnlineAds(db)
      .then((result) => sendJson(res, 200, result))
      .catch((err) => sendJson(res, 500, { ok: false, error: err.message }));
  }

  if (pathname === '/api/admin/gemini/moderate-scan' && req.method === 'POST') {
    if (!isAdminAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'غير مصرح — لصاحب البرنامج فقط' });
    return geminiService.runModerationScan(db)
      .then((result) => sendJson(res, 200, { ok: true, ...result }))
      .catch((err) => sendJson(res, 500, { ok: false, error: err.message }));
  }

  // --- FULL PROFILE (users + posts + reels + ended lives + owner drafts) ---
  if (pathname === '/api/profile/full' && req.method === 'GET') {
    const targetUid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    const viewerUid = String(reqUrl.searchParams.get('viewer_id') || reqUrl.searchParams.get('my_uid') || targetUid).trim();
    if (!targetUid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
    const profile = db.getFullUserProfile(targetUid, viewerUid);
    if (!profile) return sendJson(res, 404, { ok: false, error: 'المستخدم غير موجود' });
    return sendJson(res, 200, { ok: true, ...profile });
  }

  if (pathname === '/api/visitors' && req.method === 'GET') {
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
    const visitors = db.getProfileVisitors(uid);
    return sendJson(res, 200, { ok: true, user_id: uid, count: visitors.length, visitors });
  }

  if (pathname === '/api/visitors/visit' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const profileUid = String(body.profile_user_id || body.target_uid || body.target_user_id || '').trim();
      const visitorUid = String(body.visitor_user_id || body.my_uid || body.visitor_id || '').trim();
      const source = String(body.source || 'profile').trim();
      if (!profileUid || !visitorUid) {
        return sendJson(res, 400, { ok: false, error: 'profile_user_id و visitor_user_id مطلوبان' });
      }
      const recorded = db.recordProfileVisit(profileUid, visitorUid, source);
      if (recorded) {
        const data = readData();
        if (!Array.isArray(data.profile_visitors)) data.profile_visitors = [];
        data.profile_visitors = data.profile_visitors.filter((v) => !(String(v.profile_user_id) === profileUid && String(v.visitor_user_id) === visitorUid));
        data.profile_visitors.unshift({ profile_user_id: profileUid, visitor_user_id: visitorUid, source, visited_at: new Date().toISOString() });
        writeData(data);
        emitRealtimeEvent('profile_visited', { profile_user_id: profileUid, visitor_user_id: visitorUid, source });
      }
      const visitors = db.getProfileVisitors(profileUid);
      return sendJson(res, 200, { ok: true, recorded, count: visitors.length, visitors });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/user/social-lists' && req.method === 'GET') {
    const uid = String(reqUrl.searchParams.get('user_id') || reqUrl.searchParams.get('uid') || '').trim();
    if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });
    const lists = db.getUserSocialLists(uid);
    return sendJson(res, 200, { ok: true, user_id: uid, ...lists });
  }

  if (pathname === '/api/user/follow' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const myUid = String(body.my_uid || body.follower_id || '1001').trim();
      const targetUid = String(body.target_uid || body.target_user_id || body.following_id || '').trim();
      const action = String(body.action || 'toggle').trim();
      if (!targetUid) return sendJson(res, 400, { ok: false, error: 'target_uid مطلوب' });
      const prevRel = db.getUserRelationStatus(myUid, targetUid);
      const isFollowing = db.setUserFollow(myUid, targetUid, action);
      const data = readData();
      if (!Array.isArray(data.user_follows)) data.user_follows = [];
      data.user_follows = data.user_follows.filter((f) => !(String(f.follower_id) === myUid && String(f.following_id) === targetUid));
      if (isFollowing) data.user_follows.push({ follower_id: myUid, following_id: targetUid, created_at: new Date().toISOString() });
      writeData(data);

      let followMsg = null;
      if (isFollowing && !prevRel.is_following) {
        const myUser = data.users.find((u) => String(u.id) === myUid || String(u.user_id) === myUid);
        const senderName = (myUser && (myUser.name || myUser.username)) ? String(myUser.name || myUser.username) : ('مستخدم ' + myUid);
        const senderAvatar = (myUser && myUser.avatar) ? String(myUser.avatar) : 'icons/default_avatar.jpg';
        followMsg = db.insertMessage({
          room_id: '',
          sender_id: myUid,
          sender_name: senderName,
          sender_avatar: senderAvatar,
          receiver_id: targetUid,
          msg_type: 'follow_request',
          content: 'لقد بدأ متابعتك، يمكننا أن نصبح صديقين بعد أن نبدأ متابعة بعضنا البعض',
        });
        if (followMsg) {
          emitRealtimeEvent('message_created', { message: followMsg });
        }
      }

      const newRel = db.getUserRelationStatus(myUid, targetUid);
      syncPersonalSocialToExcel([myUid, targetUid]);
      emitRealtimeEvent('user_follow_updated', {
        follower_id: myUid,
        following_id: targetUid,
        is_following: isFollowing,
        follows_me: newRel.follows_me,
        is_friend: newRel.is_friend,
      });

      return sendJson(res, 200, {
        ok: true,
        is_following: isFollowing,
        follows_me: newRel.follows_me,
        is_friend: newRel.is_friend,
        message: followMsg,
      });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/admin/users/ban' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const uid = String(body.user_id || body.id || '').trim();
      const banType = String(body.type || 'phone_ban').trim(); // phone_ban | temp_ban
      const enabled = body.enabled !== false;
      const val = Math.max(1, Number(body.duration_value || body.duration_hours || body.duration_minutes || 24));
      const unit = String(body.duration_unit || (body.duration_minutes ? 'minutes' : 'hours')).trim();
      if (!uid) return sendJson(res, 400, { ok: false, error: 'user_id مطلوب' });

      const data = readData();
      const u = data.users.find((x) => String(x.user_id || x.id) === uid);
      if (!u) return sendJson(res, 404, { ok: false, error: 'المستخدم غير موجود' });

      if (banType === 'permanent_ban') {
        u.permanent_ban = enabled;
      } else if (banType === 'phone_ban') {
        u.phone_ban = enabled;
      } else if (banType === 'temp_ban') {
        if (enabled) {
          let ms = val * 3600 * 1000;
          if (unit === 'minutes') ms = val * 60 * 1000;
          else if (unit === 'days') ms = val * 24 * 3600 * 1000;
          u.temp_ban_until = new Date(Date.now() + ms).toISOString();
          u.temp_ban_reason = String(body.reason || '').trim();
        } else {
          u.temp_ban_until = null;
          u.temp_ban_reason = '';
        }
      }
      u.updated_at = new Date().toISOString();
      writeData(data);
      try { db.updateRoomMemberAvatar(u.id, u.avatar || 'icons/default_avatar.jpg'); } catch (e) {}
      emitRealtimeEvent('profile_updated', { user_id: u.id, avatar: u.avatar, name: u.name });
      return sendJson(res, 200, { ok: true, user: u });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname === '/api/admin/rooms/delete' && req.method === 'POST') {
    return parseBody(req).then((body) => {
      const rid = String(body.id || body.room_id || '').trim();
      const data = readData();
      data.rooms = data.rooms.filter((r) => String(r.room_id) !== rid);
      data.room_settings = data.room_settings.filter((s) => String(s.room_id) !== rid);
      data.room_mic_seats = data.room_mic_seats.filter((s) => String(s.room_id) !== rid);
      writeData(data);
      emitRealtimeEvent('room_deleted', { room_id: rid });
      return sendJson(res, 200, { ok: true });
    }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
  }

  if (pathname.startsWith('/api/owner/')) {
    if (!_ownerApiHandler) {
      _ownerApiHandler = createOwnerApiHandler({
        readData, writeData, parseBody, sendJson,
        ADMIN_PASSWORD, ADMIN_TOKEN, emitRealtimeEvent
      });
    }
    const handled = _ownerApiHandler(req, res, reqUrl, pathname);
    if (handled !== false) return handled;
  }

  if (pathname === '/api/admin/login' || pathname.startsWith('/api/admin/families')) {
    const handled = handleAdminFamilyRoutes(req, res, reqUrl, pathname);
    if (handled !== false) return handled;
  }

  if (pathname.startsWith('/api/families') || pathname === '/api/family/update') {
    const handled = handleFamilyRoutes(req, res, reqUrl, pathname);
    if (handled !== false) return handled;
  }

  if (pathname.startsWith('/api/room') || pathname === '/api/create_room' || pathname === '/api/room_info') {
    const handled = handleRoomRoutes(req, res, reqUrl, pathname);
    if (handled !== false) return handled;
  }

  return serveStatic(req, res, pathname);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`البورت ${PORT} مستخدم بالفعل. قد يكون السيرفر يعمل حالياً على http://localhost:${PORT}`);
    process.exit(1);
  }
  throw err;
});

// تنظيف تلقائي كل 10 ثواني:
// 1) خروج نهائي عند انقطاع الـ Heartbeat لمدة 30 ثانية (حذف من room_members و room_mic_seats)
// 2) إنزال العضو من على المايك للجمهور بعد 60 دقيقة بدون نشاط (إفراغ room_mic_seats وتحويله audience مع بقائه في room_members)
setInterval(() => {
  try {
    const affected = db.cleanupStaleRoomMembers(30000);
    const demoted = db.demoteInactiveSeatedMembers(60 * 60 * 1000);
    if (affected.length > 0 || demoted.length > 0) {
      const data = readData();
      for (const item of affected) {
        const removedSet = new Set(item.removed_user_ids || []);
        for (const removedUid of removedSet) {
          removeUserFromRoomAndMic(data, item.room_id, removedUid);
        }
        const activeIds = new Set(db.getRoomMembers(item.room_id).map((m) => String(m.user_id)));
        data.room_members = data.room_members.filter(
          (m) => String(m.room_id) !== item.room_id || activeIds.has(String(m.user_id))
        );
        const r = data.rooms.find((x) => String(x.room_id) === item.room_id);
        if (r) r.online_count = item.online_count;
        emitRealtimeEvent('room_members_updated', { room_id: item.room_id, online_count: item.online_count });
      }
      const demotedRooms = new Set();
      for (const d of demoted) {
        clearUserMicSeat(data, d.room_id, d.user_id);
        const member = data.room_members.find(
          (m) => String(m.room_id) === d.room_id && String(m.user_id) === d.user_id
        );
        if (member) {
          member.seat_index = 0;
          member.role = 'audience';
        }
        demotedRooms.add(d.room_id);
      }
      for (const rid of demotedRooms) {
        emitRealtimeEvent('room_members_updated', { room_id: rid, online_count: db.getRoomMembersCount(rid) });
      }
      fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
    }
  } catch (e) {}
}, 10000);

// Daily morning Gemini trending & online ads scheduler (checks every 15 minutes)
async function runDailyGeminiMorningJob() {
  try {
    const cfg = db.getGeminiConfig();
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const lastDay = String(cfg.last_trending_sync || '').slice(0, 10);
    if (lastDay !== todayStr && now.getHours() >= (Number(cfg.daily_trending_hour) || 7)) {
      await geminiService.syncTrendingReels(db, { countries: ['EG', 'SA'] });
      await geminiService.syncOnlineAds(db);
      await geminiService.runModerationScan(db);
    }
  } catch (e) {}
}
setInterval(runDailyGeminiMorningJob, 15 * 60 * 1000);

server.listen(PORT, '0.0.0.0', () => {
  try {
    db.cleanupStaleRoomMembers(30000);
    // Ensure initial online trending/ads exist if never synced so page is active from day 1
    const cfg = db.getGeminiConfig();
    if (!cfg.last_trending_sync) {
      setTimeout(() => { runDailyGeminiMorningJob(); }, 2000);
    }
  } catch (e) {}
  console.log('==============================================');
  console.log(`  Running on http://localhost:${PORT}`);
  console.log('  تم تشغيل سيرفر Voice Chat (Node.js) بنجاح!');
  console.log(`  الغرف: http://localhost:${PORT}/rooms.html`);
  console.log(`  لوحة التحكم: http://localhost:${PORT}/dashboard.html`);
  console.log(`  ملف البيانات: ${DATA_FILE}`);
  console.log('==============================================');
});
