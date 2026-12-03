const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const BASE_DIR = __dirname;
const USERS_DIR = path.join(BASE_DIR, 'users');
const OWNER_DIR = path.join(BASE_DIR, 'owner');
const OWNER_LOGS_PATH = path.join(OWNER_DIR, 'owner_logs.json');
const USER_INCOME_PATH = path.join(OWNER_DIR, 'user_income.json');
const OWNER_ADS_PATH = path.join(OWNER_DIR, 'owner_ads.json');
const OWNER_FLAGS_PATH = path.join(OWNER_DIR, 'owner_flags.json');
const EXCEL_SYNC_SCRIPT = path.join(BASE_DIR, 'owner_excel_sync.py');

const OWNER_PASSWORD = process.env.OWNER_PASSWORD || 'owner_master_998877';
const OWNER_TOKEN = crypto.createHash('sha256').update('voice_chat_owner_' + OWNER_PASSWORD).digest('hex');

function ensureOwnerDir() {
  if (!fs.existsSync(OWNER_DIR)) fs.mkdirSync(OWNER_DIR, { recursive: true });
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (e) {
    return fallback;
  }
}

function writeJsonSafe(filePath, obj) {
  ensureOwnerDir();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf8');
}

function triggerExcelSync() {
  try {
    execFile('python', [EXCEL_SYNC_SCRIPT], { cwd: BASE_DIR }, () => {});
  } catch (e) {}
}

function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
}

function appendOwnerLog({ owner_id = 'Owner1', action, target_user_id = '', amount = '0', old_balance = 0, new_balance = 0, reason = '' }) {
  const logs = readJsonSafe(OWNER_LOGS_PATH, []);
  const entry = {
    owner_id,
    action,
    target_user_id: String(target_user_id || ''),
    amount: String(amount ?? '0'),
    old_balance: old_balance ?? 0,
    new_balance: new_balance ?? 0,
    reason: String(reason || ''),
    date: `${todayStr()} ${new Date().toTimeString().slice(0, 8)}`,
  };
  logs.unshift(entry);
  if (logs.length > 2000) logs.length = 2000;
  writeJsonSafe(OWNER_LOGS_PATH, logs);
  triggerExcelSync();
  return entry;
}

function getAllUserIds(data) {
  const ids = new Set();
  if (fs.existsSync(USERS_DIR)) {
    for (const name of fs.readdirSync(USERS_DIR)) {
      const p = path.join(USERS_DIR, name, 'docs', 'profile_public.json');
      if (fs.existsSync(p)) ids.add(name);
    }
  }
  for (const u of (data.users || [])) {
    const uid = String(u.user_id || u.id || '').trim();
    if (uid) ids.add(uid);
  }
  return Array.from(ids);
}

function buildUserRecord(uid, data, incomesMap, flagsMap, adsList) {
  const docsDir = path.join(USERS_DIR, uid, 'docs');
  const pub = readJsonSafe(path.join(docsDir, 'profile_public.json'), {});
  const priv = readJsonSafe(path.join(docsDir, 'profile_private.json'), {});
  const wal = readJsonSafe(path.join(docsDir, 'wallet_private.json'), {});
  const bans = readJsonSafe(path.join(docsDir, 'bans_private.json'), {
    user_id: uid,
    is_banned: false,
    bans: [],
    black_value: { black_points: 0, reason: '', reports_count: 0, bans_count: 0, last_update: '', admin_note: '' },
  });
  const loc = readJsonSafe(path.join(docsDir, 'location_private.json'), {});
  const dataUser = (data.users || []).find((u) => String(u.user_id || u.id) === uid) || {};
  const flags = flagsMap[uid] || {};
  const inc = incomesMap[uid] || {
    user_id: uid,
    income_gifts: 0,
    income_rooms: 0,
    income_purchases: 0,
    income_ads: 0,
    income_total_today: 0,
    income_week: 0,
    income_total_month: 0,
    income_year: 0,
    gift_share_percent: 70,
    income_frozen: false,
    income_stopped: false,
    withdrawn: 0,
    remaining: 0,
  };

  // Current room check
  const rooms = data.rooms || [];
  let currentRoom = null;
  for (const r of rooms) {
    const members = r.members || [];
    const onMic = (data.room_mic_seats || []).some((m) => String(m.room_id) === String(r.room_id) && String(m.user_id) === uid);
    if (onMic || String(r.current_user_id || '') === uid || members.some((m) => String(m.user_id || m) === uid)) {
      currentRoom = { room_id: r.room_id, room_name: r.room_name || r.name || r.room_id };
      break;
    }
  }
  if (!currentRoom && flags.current_room_id) {
    currentRoom = { room_id: flags.current_room_id, room_name: flags.current_room_name || flags.current_room_id, role: flags.role_in_room || 'member' };
  }

  // Followers & Supporters
  const follows = (data.user_follows || []);
  const followers = follows
    .filter((f) => String(f.following_id) === uid)
    .map((f) => ({ follower_id: f.follower_id, follow_date: f.created_at || f.follow_date || '' }));
  const following = follows
    .filter((f) => String(f.follower_id) === uid)
    .map((f) => ({ following_id: f.following_id, follow_date: f.created_at || f.follow_date || '' }));

  const removedSupporters = new Set(flags.removed_supporters || []);
  const supporters = (data.gifts || [])
    .filter((g) => String(g.receiver_id || g.supported_id) === uid && !removedSupporters.has(String(g.id || g.gift_id || '')))
    .map((g, idx) => ({
      id: String(g.id || g.gift_id || idx),
      supporter_id: String(g.sender_id || g.supporter_id || ''),
      gift_name: g.gift_name || g.name || 'هدية',
      gift_price: Number(g.price || g.gift_price || 0),
      diamonds_sent: Number(g.diamonds || g.diamonds_sent || g.price || 0),
      date: g.created_at || g.date || '',
    }));

  const reports = (data.user_reports || []).filter((r) => String(r.reported_id || r.target_user_id) === uid);
  const targetedAds = (adsList || []).filter((a) =>
    (a.target_type === 'user' && String(a.target_value) === uid) ||
    (a.target_type === 'country' && String(a.target_value).toLowerCase() === String(loc.country_now || pub.country || '').toLowerCase()) ||
    (a.target_type === 'city' && String(a.target_value).toLowerCase() === String(loc.city_now || '').toLowerCase())
  );

  return {
    user_id: uid,
    name: pub.name || dataUser.name || uid,
    profile_pic: pub.profile_pic || dataUser.avatar || '',
    cover_pic: pub.cover_pic || 'default_cover.jpg',
    country_flag: pub.country_flag || '',
    country: pub.country || dataUser.country || loc.country_now || '',
    bio: pub.bio || '',
    height: pub.height || '',
    weight: pub.weight || '',
    birthday: pub.birthday || '',
    nationality: pub.nationality || '',
    job: pub.job || '',
    field: pub.field || '',
    qimma: pub.qimma ?? 0,
    register_date: pub.register_date || '',
    phone: priv.phone || dataUser.phone || '',
    email: priv.email || dataUser.email || '',
    purchases: priv.purchases || [],
    address: loc.address || '',
    country_now: loc.country_now || pub.country || '',
    city_now: loc.city_now || '',
    district_now: loc.district_now || '',
    lat: loc.lat ?? '',
    lng: loc.lng ?? '',
    ip: loc.ip || '127.0.0.1',
    diamonds: Number(wal.diamonds ?? dataUser.diamonds ?? 0),
    coins: Number(wal.coins ?? dataUser.coins ?? 0),
    balance: Number(wal.balance ?? dataUser.balance ?? 0),
    charge_blocked: Boolean(flags.charge_blocked),
    withdraw_blocked: Boolean(flags.withdraw_blocked),
    income: inc,
    bans_private: bans,
    is_banned: Boolean(bans.is_banned || dataUser.permanent_ban || dataUser.phone_ban || (dataUser.temp_ban_until && String(dataUser.temp_ban_until) > new Date().toISOString())),
    followers,
    following,
    supporters,
    reports,
    current_room: currentRoom,
    role_in_room: flags.role_in_room || (currentRoom ? 'member' : 'none'),
    activity_logs: flags.activity_logs || [],
    targeted_ads: targetedAds,
    is_online: Boolean(currentRoom || flags.is_online || dataUser.is_online),
  };
}

function createOwnerApiHandler({ readData, writeData, parseBody, sendJson, ADMIN_PASSWORD, ADMIN_TOKEN, emitRealtimeEvent }) {
  function isOwnerAuthorized(req) {
    const hdrPass = String(req.headers['x-owner-password'] || '').trim();
    const hdrTok = String(req.headers['x-owner-token'] || '').trim();
    return hdrPass === OWNER_PASSWORD || hdrTok === OWNER_TOKEN;
  }

  function detectAdminAttempt(req, bodyPass = '') {
    const admHdrPass = String(req.headers['x-admin-password'] || '').trim();
    const admHdrTok = String(req.headers['x-admin-token'] || '').trim();
    if (admHdrPass || admHdrTok || (bodyPass && bodyPass === ADMIN_PASSWORD)) {
      return 'محاولة دخول أدمن مرفوضة على لوحة صاحب البرنامج';
    }
    return 'محاولة دخول غير مصرح بها على لوحة صاحب البرنامج';
  }

  return function handleOwnerRoutes(req, res, reqUrl, pathname) {
    if (pathname === '/api/owner/login' && req.method === 'POST') {
      return parseBody(req).then((body) => {
        const pwd = String(body.password || '').trim();
        if (pwd !== OWNER_PASSWORD) {
          const reason = detectAdminAttempt(req, pwd);
          appendOwnerLog({
            owner_id: 'UNAUTHORIZED',
            action: 'محاولة دخول مرفوضة',
            target_user_id: '-',
            amount: '0',
            reason,
          });
          return sendJson(res, 401, { ok: false, error: 'كلمة سر صاحب البرنامج غير صحيحة — تم تسجيل المحاولة' });
        }
        return sendJson(res, 200, { ok: true, token: OWNER_TOKEN, admin_token: ADMIN_TOKEN, owner_id: 'Owner1' });
      }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
    }

    if (!pathname.startsWith('/api/owner/')) return false;

    if (!isOwnerAuthorized(req)) {
      const reason = detectAdminAttempt(req);
      appendOwnerLog({
        owner_id: 'UNAUTHORIZED',
        action: 'محاولة دخول مرفوضة',
        target_user_id: '-',
        amount: '0',
        reason: `${reason} (${pathname})`,
      });
      return sendJson(res, 403, { ok: false, error: 'ممنوع الدخول — هذه اللوحة لصاحب البرنامج فقط' });
    }

    const data = readData();
    const incomes = readJsonSafe(USER_INCOME_PATH, []);
    const incomesMap = Object.fromEntries(incomes.map((i) => [String(i.user_id), i]));
    const flagsMap = readJsonSafe(OWNER_FLAGS_PATH, {});
    const adsList = readJsonSafe(OWNER_ADS_PATH, []);

    // GET /api/owner/dashboard
    if (pathname === '/api/owner/dashboard' && req.method === 'GET') {
      const allIds = getAllUserIds(data);
      const users = allIds.map((uid) => buildUserRecord(uid, data, incomesMap, flagsMap, adsList));
      const totalDiamonds = users.reduce((s, u) => s + Number(u.diamonds || 0), 0);
      const totalCoins = users.reduce((s, u) => s + Number(u.coins || 0), 0);
      const totalIncomeToday = users.reduce((s, u) => s + Number(u.income?.income_total_today || 0), 0);
      const totalIncomeWeek = users.reduce((s, u) => s + Number(u.income?.income_week || 0), 0);
      const totalIncomeMonth = users.reduce((s, u) => s + Number(u.income?.income_total_month || 0), 0);

      const topEarner = [...users].sort((a, b) => (b.income?.income_total_month || 0) - (a.income?.income_total_month || 0))[0] || null;
      const topSupporter = [...users].sort((a, b) => (b.supporters?.length || 0) - (a.supporters?.length || 0))[0] || null;
      const rooms = data.rooms || [];
      const topRoom = [...rooms].sort((a, b) => (b.online_count || 0) - (a.online_count || 0))[0] || null;

      const countryCounts = {};
      for (const u of users) {
        const c = (u.country_now || u.country || 'غير محدد').trim() || 'غير محدد';
        countryCounts[c] = (countryCounts[c] || 0) + 1;
      }

      const logs = readJsonSafe(OWNER_LOGS_PATH, []);
      return sendJson(res, 200, {
        ok: true,
        stats: {
          total_users: users.length,
          online_users: users.filter((u) => u.is_online).length,
          total_diamonds: totalDiamonds,
          total_coins: totalCoins,
          total_income_today: totalIncomeToday,
          total_income_week: totalIncomeWeek,
          total_income_month: totalIncomeMonth,
          top_earner: topEarner ? { user_id: topEarner.user_id, name: topEarner.name, month_income: topEarner.income?.income_total_month || 0 } : null,
          top_supporter: topSupporter ? { user_id: topSupporter.user_id, name: topSupporter.name, support_count: topSupporter.supporters?.length || 0 } : null,
          top_room: topRoom ? { room_id: topRoom.room_id, room_name: topRoom.room_name || topRoom.name || topRoom.room_id, online_count: topRoom.online_count || 0 } : null,
          countries: countryCounts,
        },
        recent_logs: logs.slice(0, 50),
      });
    }

    // GET /api/owner/users?q=...
    if ((pathname === '/api/owner/users' || pathname === '/api/owner/users/search') && req.method === 'GET') {
      const q = String(reqUrl.searchParams.get('q') || '').trim().toLowerCase();
      const allIds = getAllUserIds(data);
      let users = allIds.map((uid) => buildUserRecord(uid, data, incomesMap, flagsMap, adsList));
      if (q) {
        users = users.filter((u) =>
          String(u.user_id).toLowerCase().includes(q) ||
          String(u.name).toLowerCase().includes(q) ||
          String(u.phone).toLowerCase().includes(q) ||
          String(u.email).toLowerCase().includes(q) ||
          String(u.country).toLowerCase().includes(q) ||
          String(u.country_now).toLowerCase().includes(q) ||
          String(u.city_now).toLowerCase().includes(q)
        );
      }
      return sendJson(res, 200, { ok: true, count: users.length, users });
    }

    // GET /api/owner/logs
    if (pathname === '/api/owner/logs' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, logs: readJsonSafe(OWNER_LOGS_PATH, []) });
    }

    // GET /api/owner/ads & POST /api/owner/ads/create
    if (pathname === '/api/owner/ads' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, ads: adsList });
    }
    if (pathname === '/api/owner/ads/create' && req.method === 'POST') {
      return parseBody(req).then((body) => {
        const ad = {
          ad_id: 'ad_' + Date.now(),
          title: String(body.title || 'إعلان خاص').trim(),
          message: String(body.message || '').trim(),
          target_type: String(body.target_type || 'user').trim(), // user | country | city
          target_value: String(body.target_value || '').trim(),
          delivered: true,
          clicked: Boolean(body.clicked),
          created_at: new Date().toISOString(),
        };
        adsList.unshift(ad);
        writeJsonSafe(OWNER_ADS_PATH, adsList);
        appendOwnerLog({
          action: 'إنشاء إعلان موجه',
          target_user_id: `${ad.target_type}:${ad.target_value}`,
          reason: ad.title,
        });
        return sendJson(res, 200, { ok: true, ad });
      }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
    }

    // GET /api/owner/room-levels & POST /api/owner/room-levels/visibility
    const ROOM_LEVELS_VIS_PATH = path.join(OWNER_DIR, 'room_levels_visibility.json');
    if (pathname === '/api/owner/room-levels' && req.method === 'GET') {
      const cfg = readJsonSafe(ROOM_LEVELS_VIS_PATH, { levels: [], visibility_rules: {} });
      return sendJson(res, 200, { ok: true, levels: cfg.levels || [], visibility_rules: cfg.visibility_rules || {} });
    }
    if (pathname === '/api/owner/room-levels/visibility' && req.method === 'POST') {
      return parseBody(req).then((body) => {
        const key = String(body.key || '').trim();
        if (!key) return sendJson(res, 400, { ok: false, error: 'key مطلوب' });
        const cfg = readJsonSafe(ROOM_LEVELS_VIS_PATH, { levels: [], visibility_rules: {} });
        cfg.visibility_rules = cfg.visibility_rules || {};
        const cur = cfg.visibility_rules[key] || { name: key, mode: 'from', visible_from_level: 1, visible_in_levels: [], hidden_in_levels: [] };
        if (body.mode !== undefined) cur.mode = String(body.mode);
        if (body.visible_from_level !== undefined) cur.visible_from_level = Number(body.visible_from_level);
        if (body.visible_in_levels !== undefined) {
          cur.visible_in_levels = Array.isArray(body.visible_in_levels)
            ? body.visible_in_levels.map(Number).filter((n) => n >= 1 && n <= 15)
            : String(body.visible_in_levels).split(',').map((s) => Number(s.trim())).filter((n) => n >= 1 && n <= 15);
        }
        if (body.hidden_in_levels !== undefined) {
          cur.hidden_in_levels = Array.isArray(body.hidden_in_levels)
            ? body.hidden_in_levels.map(Number).filter((n) => n >= 1 && n <= 15)
            : String(body.hidden_in_levels).split(',').map((s) => Number(s.trim())).filter((n) => n >= 1 && n <= 15);
        }
        cfg.visibility_rules[key] = cur;
        writeJsonSafe(ROOM_LEVELS_VIS_PATH, cfg);
        appendOwnerLog({
          action: 'تعديل ظهور ميزة مستوى الغرفة',
          target_user_id: key,
          reason: `من ليفل: ${cur.visible_from_level} | مخفي في: ${(cur.hidden_in_levels || []).join(',')}`,
        });
        return sendJson(res, 200, { ok: true, visibility_rules: cfg.visibility_rules });
      }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
    }

    // Match /api/owner/users/:uid[/action]
    const userMatch = pathname.match(/^\/api\/owner\/users\/([^/]+)(?:\/(.+))?$/);
    if (userMatch) {
      const uid = decodeURIComponent(userMatch[1]);
      const sub = userMatch[2] || '';

      if (!sub && req.method === 'GET') {
        const user = buildUserRecord(uid, data, incomesMap, flagsMap, adsList);
        return sendJson(res, 200, { ok: true, user });
      }

      if (sub === 'profile' && req.method === 'POST') {
        return parseBody(req).then((body) => {
          const docsDir = path.join(USERS_DIR, uid, 'docs');
          const pubPath = path.join(docsDir, 'profile_public.json');
          const privPath = path.join(docsDir, 'profile_private.json');
          const locPath = path.join(docsDir, 'location_private.json');

          const pub = readJsonSafe(pubPath, { user_id: uid });
          const pubFields = ['name', 'profile_pic', 'cover_pic', 'country_flag', 'country', 'bio', 'height', 'weight', 'birthday', 'nationality', 'job', 'field'];
          for (const f of pubFields) {
            if (body[f] !== undefined) pub[f] = body[f];
          }
          writeJsonSafe(pubPath, pub);

          const priv = readJsonSafe(privPath, { user_id: uid, phone: '', email: '', purchases: [] });
          if (body.phone !== undefined) priv.phone = body.phone;
          if (body.email !== undefined) priv.email = body.email;
          writeJsonSafe(privPath, priv);

          const loc = readJsonSafe(locPath, { user_id: uid });
          for (const f of ['address', 'country_now', 'city_now', 'district_now', 'lat', 'lng', 'ip']) {
            if (body[f] !== undefined) loc[f] = body[f];
          }
          loc.updated_at = todayStr();
          writeJsonSafe(locPath, loc);

          appendOwnerLog({
            action: 'تعديل بيانات يوزر',
            target_user_id: uid,
            reason: String(body.reason || 'تحديث البيانات من لوحة صاحب البرنامج'),
          });
          return sendJson(res, 200, { ok: true, user: buildUserRecord(uid, readData(), incomesMap, flagsMap, adsList) });
        }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
      }

      if (sub === 'balance' && req.method === 'POST') {
        return parseBody(req).then((body) => {
          const docsDir = path.join(USERS_DIR, uid, 'docs');
          const walPath = path.join(docsDir, 'wallet_private.json');
          const wal = readJsonSafe(walPath, { user_id: uid, diamonds: 0, coins: 0, balance: 0, updated_at: '' });
          const currency = String(body.currency || 'diamonds'); // diamonds | coins | balance
          const mode = String(body.mode || 'add'); // add | sub | zero | flags
          const amount = Number(body.amount || 0);
          const reason = String(body.reason || '').trim() || 'تعديل رصيد من صاحب البرنامج';

          if (body.charge_blocked !== undefined || body.withdraw_blocked !== undefined) {
            flagsMap[uid] = flagsMap[uid] || {};
            if (body.charge_blocked !== undefined) flagsMap[uid].charge_blocked = Boolean(body.charge_blocked);
            if (body.withdraw_blocked !== undefined) flagsMap[uid].withdraw_blocked = Boolean(body.withdraw_blocked);
            writeJsonSafe(OWNER_FLAGS_PATH, flagsMap);
            appendOwnerLog({
              action: 'تعديل صلاحية الشحن/السحب',
              target_user_id: uid,
              reason: `شحن:${flagsMap[uid].charge_blocked ? 'موقوف' : 'مفعل'} | سحب:${flagsMap[uid].withdraw_blocked ? 'موقوف' : 'مفعل'} — ${reason}`,
            });
            return sendJson(res, 200, { ok: true, user: buildUserRecord(uid, data, incomesMap, flagsMap, adsList) });
          }

          const oldVal = Number(wal[currency] || 0);
          let newVal = oldVal;
          let amtStr = '0';
          if (mode === 'add') {
            newVal = oldVal + Math.abs(amount);
            amtStr = `+${Math.abs(amount)}`;
          } else if (mode === 'sub') {
            newVal = Math.max(0, oldVal - Math.abs(amount));
            amtStr = `-${Math.abs(amount)}`;
          } else if (mode === 'zero') {
            newVal = 0;
            amtStr = `-${oldVal}`;
          }
          wal[currency] = newVal;
          wal.updated_at = new Date().toISOString();
          writeJsonSafe(walPath, wal);

          const du = (data.users || []).find((x) => String(x.user_id || x.id) === uid);
          if (du) {
            du[currency] = newVal;
            writeData(data);
          }

          const actionLabel = mode === 'add' ? `زود ${currency === 'diamonds' ? 'ماسات' : currency === 'coins' ? 'كوينز' : 'رصيد'}`
            : mode === 'sub' ? `نقص ${currency === 'diamonds' ? 'ماسات' : currency === 'coins' ? 'كوينز' : 'رصيد'}`
            : `صفر ${currency === 'diamonds' ? 'الماسات' : currency === 'coins' ? 'الكوينز' : 'الرصيد'}`;

          appendOwnerLog({
            action: actionLabel,
            target_user_id: uid,
            amount: amtStr,
            old_balance: oldVal,
            new_balance: newVal,
            reason,
          });
          return sendJson(res, 200, { ok: true, user: buildUserRecord(uid, readData(), incomesMap, flagsMap, adsList) });
        }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
      }

      if (sub === 'income' && req.method === 'POST') {
        return parseBody(req).then((body) => {
          let rec = incomes.find((i) => String(i.user_id) === uid);
          if (!rec) {
            rec = {
              user_id: uid,
              income_gifts: 0, income_rooms: 0, income_purchases: 0, income_ads: 0,
              income_total_today: 0, income_week: 0, income_total_month: 0, income_year: 0,
              gift_share_percent: 70, income_frozen: false, income_stopped: false,
              withdrawn: 0, remaining: 0,
            };
            incomes.push(rec);
          }
          const oldShare = rec.gift_share_percent;
          if (body.gift_share_percent !== undefined) rec.gift_share_percent = Number(body.gift_share_percent);
          if (body.income_frozen !== undefined) rec.income_frozen = Boolean(body.income_frozen);
          if (body.income_stopped !== undefined) rec.income_stopped = Boolean(body.income_stopped);
          if (body.income_gifts !== undefined) rec.income_gifts = Number(body.income_gifts);
          if (body.income_rooms !== undefined) rec.income_rooms = Number(body.income_rooms);
          if (body.income_ads !== undefined) rec.income_ads = Number(body.income_ads);
          if (body.withdrawn !== undefined) rec.withdrawn = Number(body.withdrawn);
          if (body.remaining !== undefined) rec.remaining = Number(body.remaining);

          writeJsonSafe(USER_INCOME_PATH, incomes);
          incomesMap[uid] = rec;

          appendOwnerLog({
            action: 'تعديل إعدادات الدخل',
            target_user_id: uid,
            amount: `${rec.gift_share_percent}%`,
            old_balance: oldShare,
            new_balance: rec.gift_share_percent,
            reason: String(body.reason || `تجميد:${rec.income_frozen} | إيقاف:${rec.income_stopped}`),
          });
          return sendJson(res, 200, { ok: true, user: buildUserRecord(uid, data, incomesMap, flagsMap, adsList) });
        }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
      }

      if (sub === 'followers/remove' && req.method === 'POST') {
        return parseBody(req).then((body) => {
          const fid = String(body.follower_id || '').trim();
          data.user_follows = (data.user_follows || []).filter((f) => !(String(f.follower_id) === fid && String(f.following_id) === uid));
          writeData(data);
          appendOwnerLog({
            action: 'إلغاء متابعة وهمية',
            target_user_id: uid,
            reason: `إزالة المتابع ${fid}`,
          });
          return sendJson(res, 200, { ok: true, user: buildUserRecord(uid, readData(), incomesMap, flagsMap, adsList) });
        }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
      }

      if (sub === 'supporters/remove' && req.method === 'POST') {
        return parseBody(req).then((body) => {
          const sid = String(body.support_id || '').trim();
          flagsMap[uid] = flagsMap[uid] || {};
          flagsMap[uid].removed_supporters = flagsMap[uid].removed_supporters || [];
          if (sid && !flagsMap[uid].removed_supporters.includes(sid)) flagsMap[uid].removed_supporters.push(sid);
          writeJsonSafe(OWNER_FLAGS_PATH, flagsMap);
          appendOwnerLog({
            action: 'إلغاء دعم وهمي',
            target_user_id: uid,
            reason: `إزالة الدعم ${sid}`,
          });
          return sendJson(res, 200, { ok: true, user: buildUserRecord(uid, data, incomesMap, flagsMap, adsList) });
        }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
      }

      if (sub === 'ban' && req.method === 'POST') {
        return parseBody(req).then((body) => {
          const enabled = body.enabled !== false;
          const banType = String(body.ban_type || 'permanent'); // permanent | temp | phone
          const reason = String(body.reason || (enabled ? 'حظر من صاحب البرنامج' : 'فك الحظر من صاحب البرنامج')).trim();
          const docsDir = path.join(USERS_DIR, uid, 'docs');
          const bansPath = path.join(docsDir, 'bans_private.json');
          const bansObj = readJsonSafe(bansPath, {
            user_id: uid, is_banned: false, bans: [],
            black_value: { black_points: 0, reason: '', reports_count: 0, bans_count: 0, last_update: '', admin_note: '' },
          });

          bansObj.is_banned = enabled;
          if (enabled) {
            bansObj.bans.unshift({
              ban_type: banType,
              ban_duration: String(body.duration || 'دائم'),
              ban_reason: reason,
              banned_by: 'Owner1',
              ban_start: new Date().toISOString(),
              status: 'active',
            });
            bansObj.black_value.bans_count = (bansObj.black_value.bans_count || 0) + 1;
            bansObj.black_value.last_update = todayStr();
          } else {
            bansObj.bans.forEach((b) => { b.status = 'lifted'; });
          }
          writeJsonSafe(bansPath, bansObj);

          const du = (data.users || []).find((x) => String(x.user_id || x.id) === uid);
          if (du) {
            if (!enabled) {
              du.permanent_ban = false;
              du.phone_ban = false;
              du.temp_ban_until = null;
            } else if (banType === 'permanent') {
              du.permanent_ban = true;
            } else if (banType === 'phone') {
              du.phone_ban = true;
            } else {
              du.temp_ban_until = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
            }
            writeData(data);
          }

          appendOwnerLog({
            action: enabled ? 'حظر يوزر' : 'فك حظر يوزر',
            target_user_id: uid,
            reason,
          });
          return sendJson(res, 200, { ok: true, user: buildUserRecord(uid, readData(), incomesMap, flagsMap, adsList) });
        }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
      }

      if (sub === 'black-value' && req.method === 'POST') {
        return parseBody(req).then((body) => {
          const docsDir = path.join(USERS_DIR, uid, 'docs');
          const bansPath = path.join(docsDir, 'bans_private.json');
          const bansObj = readJsonSafe(bansPath, {
            user_id: uid, is_banned: false, bans: [],
            black_value: { black_points: 0, reason: '', reports_count: 0, bans_count: 0, last_update: '', admin_note: '' },
          });
          const mode = String(body.mode || 'add'); // add | zero
          const pts = Number(body.points || 0);
          const oldPts = Number(bansObj.black_value.black_points || 0);
          const newPts = mode === 'zero' ? 0 : oldPts + pts;
          bansObj.black_value.black_points = newPts;
          bansObj.black_value.reason = String(body.reason || bansObj.black_value.reason || '');
          bansObj.black_value.admin_note = String(body.admin_note || '');
          bansObj.black_value.last_update = todayStr();
          writeJsonSafe(bansPath, bansObj);

          appendOwnerLog({
            action: mode === 'zero' ? 'تصفير القيمة السودة' : 'زيادة القيمة السودة',
            target_user_id: uid,
            amount: mode === 'zero' ? `-${oldPts}` : `+${pts}`,
            old_balance: oldPts,
            new_balance: newPts,
            reason: String(body.reason || ''),
          });
          return sendJson(res, 200, { ok: true, user: buildUserRecord(uid, data, incomesMap, flagsMap, adsList) });
        }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
      }

      if (sub === 'room-action' && req.method === 'POST') {
        return parseBody(req).then((body) => {
          const act = String(body.action || '').trim(); // enter | kick | make_super_admin | remove_super_admin
          const roomId = String(body.room_id || 'R001').trim();
          flagsMap[uid] = flagsMap[uid] || {};
          flagsMap[uid].activity_logs = flagsMap[uid].activity_logs || [];

          if (act === 'enter') {
            flagsMap[uid].current_room_id = roomId;
            flagsMap[uid].current_room_name = String(body.room_name || roomId);
            flagsMap[uid].role_in_room = flagsMap[uid].role_in_room || 'member';
            flagsMap[uid].is_online = true;
          } else if (act === 'kick') {
            flagsMap[uid].current_room_id = '';
            flagsMap[uid].current_room_name = '';
            flagsMap[uid].role_in_room = 'none';
          } else if (act === 'make_super_admin') {
            flagsMap[uid].role_in_room = 'super_admin';
          } else if (act === 'remove_super_admin') {
            flagsMap[uid].role_in_room = 'member';
          }
          flagsMap[uid].activity_logs.unshift({
            user_id: uid,
            room_id: roomId,
            action: act,
            role_in_room: flagsMap[uid].role_in_room || 'member',
            joined_at: new Date().toISOString(),
            left_at: act === 'kick' ? new Date().toISOString() : '',
            stay_time: '-',
          });
          writeJsonSafe(OWNER_FLAGS_PATH, flagsMap);

          appendOwnerLog({
            action: `إجراء غرفة (${act})`,
            target_user_id: uid,
            reason: `غرفة ${roomId}`,
          });
          return sendJson(res, 200, { ok: true, user: buildUserRecord(uid, data, incomesMap, flagsMap, adsList) });
        }).catch((err) => sendJson(res, 400, { ok: false, error: err.message }));
      }
    }

    return sendJson(res, 404, { ok: false, error: 'مسار غير موجود في لوحة صاحب البرنامج' });
  };
}

module.exports = { createOwnerApiHandler };
