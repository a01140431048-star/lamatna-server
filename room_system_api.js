const fs = require('fs');
const path = require('path');
const { execFile, execFileSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = path.join(__dirname, 'database.db');
const SYNC_SCRIPT = path.join(__dirname, 'sync_table_xlsx.py');
const ROOM_TASKS_XLSX = path.join(__dirname, 'rooms', 'room_tasks.xlsx');
const ROOM_DASHBOARD_XLSX = path.join(__dirname, 'rooms', 'room_dashboard.xlsx');
const PERSONAL_DAILY_XLSX = path.join(__dirname, 'rooms', 'personal_daily_tasks.xlsx');
const db = new DatabaseSync(DB_PATH);
let lastSelfExcelWriteMs = 0;
let lastSelfDashExcelWriteMs = 0;
let lastSelfPersonalExcelWriteMs = 0;

function ensureRoomTasksSchema() {
  const cols = db.prepare('PRAGMA table_info(room_tasks)').all().map((c) => c.name);
  const additions = [
    ['task_type', "TEXT NOT NULL DEFAULT 'daily'"],
    ['room_created_at', "TEXT NOT NULL DEFAULT ''"],
    ['counter_active', 'INTEGER NOT NULL DEFAULT 1'],
    ['daily_progress', 'INTEGER NOT NULL DEFAULT 0'],
    ['daily_updated_at', "TEXT NOT NULL DEFAULT ''"],
    ['weekly_progress', 'INTEGER NOT NULL DEFAULT 0'],
    ['weekly_updated_at', "TEXT NOT NULL DEFAULT ''"],
    ['yesterday_progress', 'INTEGER NOT NULL DEFAULT 0'],
    ['yesterday_date', "TEXT NOT NULL DEFAULT ''"],
    ['is_completed', 'INTEGER NOT NULL DEFAULT 0'],
    ['owner_id', "TEXT NOT NULL DEFAULT ''"],
    ['owner_balance_before', 'INTEGER NOT NULL DEFAULT 0'],
    ['owner_balance_after', 'INTEGER NOT NULL DEFAULT 0'],
    ['reward_paid_at', "TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [name, def] of additions) {
    if (!cols.includes(name)) {
      db.exec(`ALTER TABLE room_tasks ADD COLUMN ${name} ${def}`);
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS room_task_cycle_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      cycle_start_day TEXT NOT NULL DEFAULT 'tuesday',
      cycle_start_day_num INTEGER NOT NULL DEFAULT 2,
      cycle_start_at TEXT NOT NULL DEFAULT '',
      cycle_end_at TEXT NOT NULL DEFAULT '',
      unified_across_all_rooms INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT ''
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS room_dashboard (
      room_id TEXT PRIMARY KEY,
      room_created_at TEXT NOT NULL DEFAULT '',
      visitors INTEGER NOT NULL DEFAULT 0,
      active_users INTEGER NOT NULL DEFAULT 0,
      avg_stay_time REAL NOT NULL DEFAULT 0,
      speakers INTEGER NOT NULL DEFAULT 0,
      total_gifts INTEGER NOT NULL DEFAULT 0,
      gift_senders INTEGER NOT NULL DEFAULT 0,
      avg_update_time REAL NOT NULL DEFAULT 0,
      last_7_days INTEGER NOT NULL DEFAULT 0,
      last_30_days INTEGER NOT NULL DEFAULT 0,
      parties_count INTEGER NOT NULL DEFAULT 0,
      challenges_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT ''
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS personal_daily_tasks (
      task_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      task_key TEXT NOT NULL,
      task_name TEXT NOT NULL,
      task_target INTEGER NOT NULL DEFAULT 1,
      task_reward_coins INTEGER NOT NULL DEFAULT 0,
      progress INTEGER NOT NULL DEFAULT 0,
      is_completed INTEGER NOT NULL DEFAULT 0,
      task_status TEXT NOT NULL DEFAULT 'قيد التنفيذ',
      reset_at TEXT NOT NULL DEFAULT '00:00',
      daily_date TEXT NOT NULL DEFAULT '',
      daily_updated_at TEXT NOT NULL DEFAULT '',
      yesterday_progress INTEGER NOT NULL DEFAULT 0,
      yesterday_date TEXT NOT NULL DEFAULT '',
      balance_before INTEGER NOT NULL DEFAULT 0,
      balance_after INTEGER NOT NULL DEFAULT 0,
      reward_paid_at TEXT NOT NULL DEFAULT 'instantly'
    )
  `);
  const pCols = db.prepare('PRAGMA table_info(personal_daily_tasks)').all().map((c) => c.name);
  for (const [n, d] of [
    ['balance_before', 'INTEGER NOT NULL DEFAULT 0'],
    ['balance_after', 'INTEGER NOT NULL DEFAULT 0'],
    ['reward_paid_at', "TEXT NOT NULL DEFAULT 'instantly'"],
    ['popup_location', "TEXT NOT NULL DEFAULT ''"],
    ['reward_claimed', 'INTEGER NOT NULL DEFAULT 0'],
    ['claimed_steps', 'INTEGER NOT NULL DEFAULT 0']
  ]) {
    if (!pCols.includes(n)) db.exec(`ALTER TABLE personal_daily_tasks ADD COLUMN ${n} ${d}`);
  }
}
ensureRoomTasksSchema();

function syncExcelAsync(tableName) {
  try {
    execFile('python', [SYNC_SCRIPT, tableName], { windowsHide: true }, () => {
      if (tableName === 'room_tasks' && fs.existsSync(ROOM_TASKS_XLSX)) {
        try { lastSelfExcelWriteMs = fs.statSync(ROOM_TASKS_XLSX).mtimeMs; } catch (_) {}
      }
    });
  } catch (_) {}
}

function syncRoomTasksExcelNow() {
  try {
    execFileSync('python', [SYNC_SCRIPT, 'room_tasks'], { windowsHide: true, timeout: 10000 });
    if (fs.existsSync(ROOM_TASKS_XLSX)) {
      lastSelfExcelWriteMs = fs.statSync(ROOM_TASKS_XLSX).mtimeMs;
    }
  } catch (_) {}
}

function importRoomTasksFromExcelIfNewer() {
  try {
    if (!fs.existsSync(ROOM_TASKS_XLSX)) return;
    const mtime = fs.statSync(ROOM_TASKS_XLSX).mtimeMs;
    if (lastSelfExcelWriteMs === 0) {
      lastSelfExcelWriteMs = mtime;
      return;
    }
    if (mtime > lastSelfExcelWriteMs + 500) {
      execFileSync('python', [SYNC_SCRIPT, 'import_room_tasks'], { windowsHide: true, timeout: 10000 });
      lastSelfExcelWriteMs = mtime;
    }
  } catch (_) {}
}

function syncRoomDashboardExcelNow() {
  try {
    execFileSync('python', [SYNC_SCRIPT, 'room_dashboard'], { windowsHide: true, timeout: 10000 });
    if (fs.existsSync(ROOM_DASHBOARD_XLSX)) {
      lastSelfDashExcelWriteMs = fs.statSync(ROOM_DASHBOARD_XLSX).mtimeMs;
    }
  } catch (_) {}
}

function importRoomDashboardFromExcelIfNewer() {
  try {
    if (!fs.existsSync(ROOM_DASHBOARD_XLSX)) return;
    const mtime = fs.statSync(ROOM_DASHBOARD_XLSX).mtimeMs;
    if (lastSelfDashExcelWriteMs === 0) {
      lastSelfDashExcelWriteMs = mtime;
      return;
    }
    if (mtime > lastSelfDashExcelWriteMs + 500) {
      execFileSync('python', [SYNC_SCRIPT, 'import_room_dashboard'], { windowsHide: true, timeout: 10000 });
      lastSelfDashExcelWriteMs = mtime;
    }
  } catch (_) {}
}

function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function todayStr(dateObj) {
  const d = dateObj instanceof Date ? dateObj : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getNextMidnightInfo() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return {
    reset_at: '00:00',
    daily_date: todayStr(now),
    next_reset_at: next.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    ms_until_reset: Math.max(0, next.getTime() - now.getTime()),
  };
}

function syncPersonalDailyExcelNow() {
  try {
    execFileSync('python', [SYNC_SCRIPT, 'personal_daily_tasks'], { windowsHide: true, timeout: 10000 });
    if (fs.existsSync(PERSONAL_DAILY_XLSX)) {
      lastSelfPersonalExcelWriteMs = fs.statSync(PERSONAL_DAILY_XLSX).mtimeMs;
    }
  } catch (_) {}
}

function importPersonalDailyFromExcelIfNewer() {
  try {
    if (!fs.existsSync(PERSONAL_DAILY_XLSX)) return;
    const mtime = fs.statSync(PERSONAL_DAILY_XLSX).mtimeMs;
    if (lastSelfPersonalExcelWriteMs === 0) {
      lastSelfPersonalExcelWriteMs = mtime;
      return;
    }
    if (mtime > lastSelfPersonalExcelWriteMs + 500) {
      execFileSync('python', [SYNC_SCRIPT, 'import_personal_daily_tasks'], { windowsHide: true, timeout: 10000 });
      lastSelfPersonalExcelWriteMs = mtime;
    }
  } catch (_) {}
}

function getOrCreateProfile(roomId, userId) {
  const rid = String(roomId);
  const uid = String(userId);
  let prof = db.prepare('SELECT * FROM room_member_profiles WHERE room_id = ? AND user_id = ?').get(rid, uid);
  if (prof) return prof;
  const u = db.prepare('SELECT id, name, avatar FROM users WHERE id = ?').get(uid) || {};
  const ts = nowIso();
  db.prepare(`
    INSERT OR IGNORE INTO room_member_profiles
    (room_id, user_id, support_total, support_today, support_last_7_days, support_last_30_days,
     qimma_level, qimma_active, name, avatar, bio, level, joined_at, enter_count)
    VALUES (?, ?, 0, 0, 0, 0, 0, 0, ?, ?, '', 1, ?, 1)
  `).run(rid, uid, u.name || uid, u.avatar || 'icons/rooms.png', ts);
  syncExcelAsync('room_member_profiles');
  return db.prepare('SELECT * FROM room_member_profiles WHERE room_id = ? AND user_id = ?').get(rid, uid);
}

function getRoomPeople(roomId) {
  const rid = String(roomId);
  const members = db.prepare('SELECT room_id, user_id, role, joined_at FROM room_members WHERE room_id = ?').all(rid);
  const followers = db.prepare('SELECT room_id, user_id, followed_at FROM room_followers WHERE room_id = ?').all(rid);
  const visitors = db.prepare('SELECT room_id, user_id, visited_at, stay_time FROM room_visitors WHERE room_id = ? ORDER BY visited_at DESC LIMIT 100').all(rid);
  const supporters = db.prepare('SELECT room_id, user_id, SUM(support_amount) as support_amount, MAX(support_date) as support_date FROM room_supporters WHERE room_id = ? GROUP BY user_id ORDER BY support_amount DESC').all(rid);
  const profiles = db.prepare('SELECT * FROM room_member_profiles WHERE room_id = ?').all(rid);
  const profMap = {};
  for (const p of profiles) profMap[String(p.user_id)] = p;

  const enrich = (row, roleLabel) => {
    const uid = String(row.user_id);
    const p = profMap[uid] || getOrCreateProfile(rid, uid);
    return {
      ...row,
      role: row.role || roleLabel,
      name: (p && p.name) || uid,
      avatar: (p && p.avatar) || 'icons/rooms.png',
      qimma_level: (p && p.qimma_level) || 0,
      qimma_active: !!(p && p.qimma_active),
      support_total: (p && p.support_total) || 0,
      support_today: (p && p.support_today) || 0,
      support_last_7_days: (p && p.support_last_7_days) || 0,
      support_last_30_days: (p && p.support_last_30_days) || 0,
      profile: p,
    };
  };

  const roleOrder = ['المالك', 'مشرف فائق', 'مشرف', 'مدير الدعوات', 'عضو'];
  const grouped = {
    'المالك': [],
    'مشرف فائق': [],
    'مشرف': [],
    'مدير الدعوات': [],
    'عضو': [],
    'متابعين': followers.map((f) => enrich(f, 'متابع')),
    'زوار': visitors.map((v) => enrich(v, 'زائر')),
    'داعمين': supporters.map((s) => enrich(s, 'داعم')),
  };

  for (const m of members) {
    const r = roleOrder.includes(m.role) ? m.role : 'عضو';
    grouped[r].push(enrich(m, r));
  }

  return { ok: true, room_id: rid, grouped };
}

function setMemberRole(roomId, userId, role) {
  const rid = String(roomId);
  const uid = String(userId);
  const allowed = ['المالك', 'مشرف فائق', 'مشرف', 'مدير الدعوات', 'عضو'];
  const finalRole = allowed.includes(role) ? role : 'عضو';
  const existing = db.prepare('SELECT room_id FROM room_members WHERE room_id = ? AND user_id = ?').get(rid, uid);
  const ts = nowIso();
  if (existing) {
    db.prepare('UPDATE room_members SET role = ? WHERE room_id = ? AND user_id = ?').run(finalRole, rid, uid);
  } else {
    const prof = getOrCreateProfile(rid, uid);
    db.prepare('INSERT INTO room_members (room_id, user_id, userName, avatar, role, joined_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(rid, uid, prof.name || uid, prof.avatar || 'icons/rooms.png', finalRole, ts, Date.now());
  }
  syncExcelAsync('room_members');
  return { ok: true, room_id: rid, user_id: uid, role: finalRole };
}

function sendFollowersInvite(roomId, message) {
  const rid = String(roomId);
  const msg = String(message || '').trim();
  if (!msg) return { ok: false, error: 'يرجى كتابة نص الرسالة' };
  const followers = db.prepare('SELECT user_id FROM room_followers WHERE room_id = ?').all(rid);
  const ts = nowIso();
  const stmt = db.prepare('INSERT INTO room_followers_invites (room_id, user_id, message, sent_at) VALUES (?, ?, ?, ?)');
  if (followers.length === 0) {
    stmt.run(rid, 'all_followers', msg, ts);
  } else {
    for (const f of followers) stmt.run(rid, String(f.user_id), msg, ts);
  }
  syncExcelAsync('room_followers_invites');
  return { ok: true, room_id: rid, count: followers.length, message: msg, sent_at: ts };
}

function getOverview(roomId) {
  const rid = String(roomId);
  const stats = db.prepare('SELECT * FROM room_stats WHERE room_id = ? ORDER BY date DESC LIMIT 30').all(rid);
  const topSupporters = db.prepare('SELECT * FROM room_member_profiles WHERE room_id = ? ORDER BY support_total DESC LIMIT 20').all(rid);
  return { ok: true, room_id: rid, stats, top_supporters: topSupporters };
}

const DEFAULT_ROOM_TASKS = [
  { suffix: 't1', name: 'ادخل الغرفة وشارك 1 مرة اليوم', type: 'daily', target: 1, reward: 10 },
  { suffix: 't2', name: 'وقت تواجد المضيف/المشرف على المايك 60 دقيقة اليوم', type: 'daily', target: 60, reward: 50 },
  { suffix: 't3', name: 'بلغ ذروة المتواجدين في الغرف اليوم 20 مستخدماً', type: 'daily', target: 20, reward: 30 },
  { suffix: 't4', name: 'بقاء 5 مستخدمين على المايك لمدة +1 دقيقة اليوم', type: 'daily', target: 5, reward: 50 },
  { suffix: 't5', name: '3 مستخدمون يرسلون هدايا داخل الغرفة اليوم', type: 'daily', target: 3, reward: 100 },
  { suffix: 'w1', name: 'ماس الغرفة الأسبوعى (باستثناء هدايا مالك الغرفة)', type: 'weekly', target: 200000, reward: 4000 },
  { suffix: 'w2', name: 'تواجد المالك على الميكروفون أسبوعياً', type: 'weekly', target: 180, reward: 6200 },
  { suffix: 'w3', name: 'مستخدمو الميكروفون الفعالون أسبوعياً', type: 'weekly', target: 10, reward: 13800 },
  { suffix: 'w4', name: 'مقدمو الهدايا أسبوعياً', type: 'weekly', target: 5, reward: 20000 },
];

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function getRoomCreatedAt(roomId, fallbackCreatedAt) {
  const rid = String(roomId);
  if (fallbackCreatedAt) return String(fallbackCreatedAt);
  try {
    const r = db.prepare('SELECT created_at FROM rooms WHERE id = ?').get(rid);
    if (r && r.created_at) return String(r.created_at);
  } catch (_) {}
  return nowIso();
}

function getCycleWindow() {
  // دورة موحدة لجميع الغرف: تبدأ كل يوم ثلاثاء الساعة 00:00:00 وتنتهي الثلاثاء التالي 00:00:00
  const now = new Date();
  const day = now.getDay(); // 0=الأحد, 1=الإثنين, 2=الثلاثاء
  const daysSinceTuesday = (day - 2 + 7) % 7;
  const cycleStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysSinceTuesday, 0, 0, 0, 0);
  const cycleEnd = new Date(cycleStart.getTime() + WEEK_MS);
  const cycleStartIso = cycleStart.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const cycleEndIso = cycleEnd.toISOString().replace(/\.\d{3}Z$/, 'Z');
  try {
    db.prepare(`
      INSERT INTO room_task_cycle_config (id, cycle_start_day, cycle_start_day_num, cycle_start_at, cycle_end_at, unified_across_all_rooms, updated_at)
      VALUES (1, 'tuesday', 2, ?, ?, 1, ?)
      ON CONFLICT(id) DO UPDATE SET
        cycle_start_day='tuesday',
        cycle_start_day_num=2,
        cycle_start_at=excluded.cycle_start_at,
        cycle_end_at=excluded.cycle_end_at,
        unified_across_all_rooms=1,
        updated_at=excluded.updated_at
    `).run(cycleStartIso, cycleEndIso, nowIso());
  } catch (_) {}
  return {
    cycle_start_day: 'tuesday',
    cycle_start_day_num: 2,
    unified: true,
    cycle_start_at: cycleStartIso,
    cycle_end_at: cycleEndIso,
  };
}

function unifyAllRoomsCycle() {
  const cycle = getCycleWindow();
  const res = db.prepare(`
    UPDATE room_tasks
    SET weekly_updated_at = ?, counter_active = 1
    WHERE weekly_updated_at != ? OR counter_active != 1
  `).run(cycle.cycle_start_at, cycle.cycle_start_at);
  if (res.changes > 0) {
    syncRoomTasksExcelNow();
  }
  return { ok: true, ...cycle, updated_rows: res.changes };
}
unifyAllRoomsCycle();

function getRoomOwnerId(roomId) {
  const rid = String(roomId);
  try {
    const r = db.prepare('SELECT owner_id FROM rooms WHERE id = ?').get(rid);
    if (r && r.owner_id) return String(r.owner_id);
  } catch (_) {}
  try {
    const m = db.prepare("SELECT user_id FROM room_members WHERE room_id = ? AND role IN ('المالك', 'owner') LIMIT 1").get(rid);
    if (m && m.user_id) return String(m.user_id);
  } catch (_) {}
  return '';
}

function payTaskRewardToOwner(taskRow) {
  if (!taskRow) return false;
  const isComp = Number(taskRow.is_completed || 0) === 1;
  const reward = Math.max(0, Math.floor(Number(taskRow.task_reward_coins || 0)));
  const paidStr = String(taskRow.reward_paid_at || '').trim();
  const alreadyPaid = paidStr !== '' && paidStr !== 'end_of_week';
  if (!isComp || reward <= 0 || alreadyPaid) {
    return false;
  }
  const rid = String(taskRow.room_id);
  const ownerId = getRoomOwnerId(rid) || String(taskRow.owner_id || '');
  if (!ownerId) return false;
  let user = db.prepare('SELECT id, coins FROM users WHERE id = ?').get(ownerId);
  if (!user) {
    db.prepare("INSERT OR IGNORE INTO users (id, name, coins, data) VALUES (?, ?, 0, '{}')").run(ownerId, ownerId);
    user = db.prepare('SELECT id, coins FROM users WHERE id = ?').get(ownerId) || { id: ownerId, coins: 0 };
  }
  const before = Number(user.coins || 0);
  const after = before + reward;
  const paidAt = 'end_of_week | ' + nowIso();
  db.prepare('UPDATE users SET coins = ? WHERE id = ?').run(after, ownerId);
  db.prepare(`
    UPDATE room_tasks
    SET owner_id = ?, owner_balance_before = ?, owner_balance_after = ?, reward_paid_at = ?, task_status = 'مكتمل ومصروف'
    WHERE task_id = ?
  `).run(ownerId, before, after, paidAt, taskRow.task_id);
  try {
    db.prepare('INSERT INTO bank (from_user_id, to_user_id, diamonds, coins, room_id, gift_name, created_at) VALUES (?, ?, 0, ?, ?, ?, ?)')
      .run('system_room_tasks', ownerId, reward, rid, String(taskRow.task_name || 'مهمة غرفة'), nowIso());
  } catch (_) {}
  return true;
}

function settleWeeklyRoomTaskRewards(roomId) {
  const rid = String(roomId);
  const rows = db.prepare('SELECT * FROM room_tasks WHERE room_id = ? AND is_completed = 1').all(rid);
  let settledCount = 0;
  let totalCoins = 0;
  for (const row of rows) {
    if (payTaskRewardToOwner(row)) {
      settledCount += 1;
      totalCoins += Number(row.task_reward_coins || 0);
    }
  }
  if (settledCount > 0) syncRoomTasksExcelNow();
  return { ok: true, room_id: rid, settled_count: settledCount, total_coins_paid: totalCoins };
}

function ensureRoomTasks(roomId, createdAt) {
  const rid = String(roomId);
  const created = getRoomCreatedAt(rid, createdAt);
  const ownerId = getRoomOwnerId(rid);
  const today = todayStr();
  const cycle = getCycleWindow();
  let changed = false;

  for (const t of DEFAULT_ROOM_TASKS) {
    const tid = `${rid}_${t.suffix}`;
    const existing = db.prepare('SELECT * FROM room_tasks WHERE task_id = ?').get(tid);
    if (!existing) {
      db.prepare(`
        INSERT INTO room_tasks (
          task_id, room_id, task_name, task_type, task_target, task_reward_coins, task_status,
          room_created_at, counter_active, daily_progress, daily_updated_at,
          weekly_progress, weekly_updated_at, yesterday_progress, yesterday_date, is_completed,
          owner_id, owner_balance_before, owner_balance_after, reward_paid_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'قيد التنفيذ', ?, 1, 0, ?, 0, ?, 0, '', 0, ?, 0, 0, '')
      `).run(tid, rid, t.name, t.type, t.target, t.reward, created, today, cycle.cycle_start_at, ownerId);
      changed = true;
    } else {
      const updates = [];
      const params = [];
      if (existing.task_name !== t.name) { updates.push('task_name = ?'); params.push(t.name); }
      if (existing.task_type !== t.type) { updates.push('task_type = ?'); params.push(t.type); }
      if (Number(existing.task_reward_coins || 0) === 0 && t.reward > 0) { updates.push('task_reward_coins = ?'); params.push(t.reward); }
      if (ownerId && existing.owner_id !== ownerId) { updates.push('owner_id = ?'); params.push(ownerId); }
      if (!existing.room_created_at) { updates.push('room_created_at = ?'); params.push(created); }
      if (!existing.counter_active) { updates.push('counter_active = 1'); }
      if (!existing.daily_updated_at) { updates.push('daily_updated_at = ?'); params.push(today); }
      if (!existing.weekly_updated_at) { updates.push('weekly_updated_at = ?'); params.push(cycle.cycle_start_at); }
      if (!existing.reward_paid_at) { updates.push("reward_paid_at = 'end_of_week'"); }
      if (updates.length > 0) {
        params.push(tid);
        db.prepare(`UPDATE room_tasks SET ${updates.join(', ')} WHERE task_id = ?`).run(...params);
        changed = true;
      }
    }
  }

  // Daily & weekly rollover
  const rows = db.prepare('SELECT * FROM room_tasks WHERE room_id = ?').all(rid);
  for (const row of rows) {
    const dailyDate = String(row.daily_updated_at || '').slice(0, 10);
    if (dailyDate && dailyDate < today) {
      const prevProg = Number(row.daily_progress || 0);
      db.prepare(`
        UPDATE room_tasks
        SET yesterday_progress = ?, yesterday_date = ?, daily_progress = 0, daily_updated_at = ?,
            is_completed = CASE WHEN task_type = 'daily' THEN 0 ELSE is_completed END,
            reward_paid_at = CASE WHEN task_type = 'daily' THEN '' ELSE reward_paid_at END,
            task_status = CASE WHEN task_type = 'daily' THEN 'قيد التنفيذ' ELSE task_status END
        WHERE task_id = ?
      `).run(prevProg, dailyDate, today, row.task_id);
      changed = true;
    }
    const wkUpdated = String(row.weekly_updated_at || '');
    if (wkUpdated && Date.parse(wkUpdated) < Date.parse(cycle.cycle_start_at)) {
      // صرف مكافآت الأسبوع المنتهي لصاحب الغرفة فقط قبل تصفير الأسبوع الجديد
      settleWeeklyRoomTaskRewards(rid);
      db.prepare(`
        UPDATE room_tasks
        SET weekly_progress = 0, weekly_updated_at = ?,
            is_completed = CASE WHEN task_type = 'weekly' THEN 0 ELSE is_completed END,
            reward_paid_at = 'end_of_week',
            task_status = CASE WHEN task_type = 'weekly' THEN 'قيد التنفيذ' ELSE task_status END
        WHERE task_id = ?
      `).run(cycle.cycle_start_at, row.task_id);
      changed = true;
    }
  }

  if (changed) {
    syncRoomTasksExcelNow();
  }
  return { created, cycle };
}

function getTasksAndBoxes(roomId) {
  const rid = String(roomId);
  importRoomTasksFromExcelIfNewer();
  const { created, cycle } = ensureRoomTasks(rid);
  const tasks = db.prepare('SELECT * FROM room_tasks WHERE room_id = ? ORDER BY task_id ASC').all(rid);
  const boxes = db.prepare('SELECT * FROM room_task_boxes WHERE room_id = ? ORDER BY target_amount ASC').all(rid);
  return {
    ok: true,
    room_id: rid,
    room_created_at: created,
    counter_active: true,
    cycle_start_day: cycle.cycle_start_day,
    cycle_start_day_num: cycle.cycle_start_day_num,
    unified: true,
    cycle_start_at: cycle.cycle_start_at,
    cycle_end_at: cycle.cycle_end_at,
    tasks,
    boxes,
  };
}

function recordTaskProgress(roomId, body = {}) {
  const rid = String(roomId);
  importRoomTasksFromExcelIfNewer();
  const { created, cycle } = ensureRoomTasks(rid);
  const today = todayStr();
  const eventMap = {
    enter_share: ['t1'],
    host_mic_minutes: ['t2', 'w2'],
    owner_mic_minutes: ['t2', 'w2'],
    peak_users: ['t3'],
    mic_stay_users: ['t4', 'w3'],
    active_mic_users: ['w3'],
    gift_senders: ['t5', 'w4'],
    weekly_gifters: ['w4'],
    weekly_diamonds: ['w1'],
  };
  const eventType = String(body.event || body.event_type || '').trim();
  const directTaskId = String(body.task_id || '').trim();
  const mode = String(body.mode || (eventType === 'peak_users' ? 'max' : 'inc'));
  const amount = Math.max(0, Number(body.amount ?? body.delta ?? 1));
  const suffixes = directTaskId
    ? [directTaskId.replace(`${rid}_`, '')]
    : (eventMap[eventType] || []);

  if (suffixes.length === 0) {
    return { ok: false, error: 'نوع الحدث غير معروف' };
  }

  const updatedTasks = [];
  for (const suf of suffixes) {
    const tid = `${rid}_${suf}`;
    const row = db.prepare('SELECT * FROM room_tasks WHERE task_id = ?').get(tid);
    if (!row) continue;
    const target = Math.max(1, Number(row.task_target || 1));
    let dailyProg = Number(row.daily_progress || 0);
    let weeklyProg = Number(row.weekly_progress || 0);

    if (mode === 'set') {
      if (row.task_type === 'daily') dailyProg = amount;
      weeklyProg = amount;
    } else if (mode === 'max') {
      if (row.task_type === 'daily') dailyProg = Math.max(dailyProg, amount);
      weeklyProg = Math.max(weeklyProg, amount);
    } else {
      if (row.task_type === 'daily') dailyProg += amount;
      weeklyProg += amount;
    }

    const activeProg = row.task_type === 'weekly' ? weeklyProg : dailyProg;
    const isComp = activeProg >= target ? 1 : 0;
    const status = isComp ? 'مكتمل (يصرف نهاية الأسبوع)' : 'قيد التنفيذ';

    db.prepare(`
      UPDATE room_tasks
      SET daily_progress = ?, daily_updated_at = ?,
          weekly_progress = ?, weekly_updated_at = ?,
          is_completed = ?, task_status = ?, counter_active = 1,
          reward_paid_at = CASE WHEN reward_paid_at = '' THEN 'end_of_week' ELSE reward_paid_at END
      WHERE task_id = ?
    `).run(dailyProg, today, weeklyProg, cycle.cycle_start_at, isComp, status, tid);
    updatedTasks.push(db.prepare('SELECT * FROM room_tasks WHERE task_id = ?').get(tid));
  }

  if (updatedTasks.length > 0) {
    syncRoomTasksExcelNow();
  }
  return {
    ok: true,
    room_id: rid,
    room_created_at: created,
    cycle_end_at: cycle.cycle_end_at,
    updated: updatedTasks,
  };
}

function getParties(roomId) {
  const rid = String(roomId);
  const parties = db.prepare('SELECT * FROM room_parties WHERE room_id = ? ORDER BY party_time DESC').all(rid);
  return { ok: true, room_id: rid, parties };
}

function createParty(roomId, body) {
  const rid = String(roomId);
  const partyName = String(body.party_name || '').trim();
  const partyTime = String(body.party_time || nowIso()).trim();
  const partyStatus = String(body.party_status || 'مجدولة').trim();
  if (!partyName) return { ok: false, error: 'يرجى إدخال اسم الحفلة' };
  const partyId = `p_${rid}_${Date.now()}`;
  db.prepare('INSERT INTO room_parties (party_id, room_id, party_name, party_time, party_status) VALUES (?, ?, ?, ?, ?)')
    .run(partyId, rid, partyName, partyTime, partyStatus);
  syncExcelAsync('room_parties');
  return { ok: true, party: { party_id: partyId, room_id: rid, party_name: partyName, party_time: partyTime, party_status: partyStatus } };
}

function getSupportCards(roomId) {
  const rid = String(roomId);
  const cards = db.prepare('SELECT * FROM support_cards WHERE room_id = ? ORDER BY support_date DESC').all(rid);
  return { ok: true, room_id: rid, cards };
}

function createSupportCard(roomId, body) {
  const rid = String(roomId);
  const supporterId = String(body.supporter_id || '').trim();
  const supportAmount = Number(body.support_amount || 0);
  const reward = String(body.reward || '').trim();
  if (!supporterId) return { ok: false, error: 'يرجى إدخال معرف الداعم' };
  const cardId = `sc_${rid}_${Date.now()}`;
  const supportDate = todayStr();
  db.prepare('INSERT INTO support_cards (card_id, room_id, supporter_id, support_amount, reward, support_date) VALUES (?, ?, ?, ?, ?, ?)')
    .run(cardId, rid, supporterId, supportAmount, reward, supportDate);
  syncExcelAsync('support_cards');
  return { ok: true, card: { card_id: cardId, room_id: rid, supporter_id: supporterId, support_amount: supportAmount, reward, support_date: supportDate } };
}

function getChallenges(roomId) {
  const rid = String(roomId);
  const challenges = db.prepare('SELECT * FROM room_challenges WHERE room_id_1 = ? OR room_id_2 = ? ORDER BY challenge_time DESC').all(rid, rid);
  return { ok: true, room_id: rid, challenges };
}

function createChallenge(roomId, body) {
  const rid = String(roomId);
  const room2 = String(body.room_id_2 || '').trim();
  if (!room2) return { ok: false, error: 'يرجى إدخال رقم الغرفة المنافسة' };
  const challengeId = `ch_${rid}_${Date.now()}`;
  const challengeTime = String(body.challenge_time || nowIso());
  const winner = String(body.challenge_winner || '');
  db.prepare('INSERT INTO room_challenges (challenge_id, room_id_1, room_id_2, challenge_time, challenge_winner) VALUES (?, ?, ?, ?, ?)')
    .run(challengeId, rid, room2, challengeTime, winner);
  syncExcelAsync('room_challenges');
  return { ok: true, challenge: { challenge_id: challengeId, room_id_1: rid, room_id_2: room2, challenge_time: challengeTime, challenge_winner: winner } };
}

function getRoomLock(roomId) {
  const rid = String(roomId);
  const r = db.prepare('SELECT id, is_locked, lock_password, lock_approval, auto_lock, auto_lock_after FROM rooms WHERE id = ?').get(rid);
  if (!r) return { ok: false, error: 'الغرفة غير موجودة' };
  return {
    ok: true,
    room_id: rid,
    is_locked: !!r.is_locked,
    has_password: !!(r.lock_password && String(r.lock_password).length > 0),
    lock_approval: !!r.lock_approval,
    auto_lock: !!r.auto_lock,
    auto_lock_after: Number(r.auto_lock_after || 0),
  };
}

function updateRoomLock(roomId, body) {
  const rid = String(roomId);
  const isLocked = body.is_locked ? 1 : 0;
  const lockPassword = body.lock_password !== undefined ? String(body.lock_password) : undefined;
  const lockApproval = body.lock_approval ? 1 : 0;
  const autoLock = body.auto_lock ? 1 : 0;
  const autoLockAfter = Math.max(0, Number(body.auto_lock_after || 0));
  if (lockPassword !== undefined) {
    db.prepare('UPDATE rooms SET is_locked = ?, lock_password = ?, lock_approval = ?, auto_lock = ?, auto_lock_after = ? WHERE id = ?')
      .run(isLocked, lockPassword, lockApproval, autoLock, autoLockAfter, rid);
  } else {
    db.prepare('UPDATE rooms SET is_locked = ?, lock_approval = ?, auto_lock = ?, auto_lock_after = ? WHERE id = ?')
      .run(isLocked, lockApproval, autoLock, autoLockAfter, rid);
  }
  return getRoomLock(rid);
}

function verifyRoomLockPassword(roomId, password) {
  const rid = String(roomId);
  const r = db.prepare('SELECT is_locked, lock_password, lock_approval FROM rooms WHERE id = ?').get(rid);
  if (!r) return { ok: false, error: 'الغرفة غير موجودة' };
  if (!r.is_locked) return { ok: true, unlocked: true };
  if (r.lock_password && String(r.lock_password) !== String(password || '')) {
    return { ok: false, error: 'كلمة المرور غير صحيحة' };
  }
  if (r.lock_approval) {
    return { ok: true, unlocked: true, requires_approval: true };
  }
  return { ok: true, unlocked: true };
}

function ensureRoomDashboard(roomId, createdAt) {
  const rid = String(roomId);
  const existing = db.prepare('SELECT * FROM room_dashboard WHERE room_id = ?').get(rid);
  if (existing) return existing;
  const created = getRoomCreatedAt(rid, createdAt);
  const ts = nowIso();
  db.prepare(`
    INSERT INTO room_dashboard (
      room_id, room_created_at, visitors, active_users, avg_stay_time, speakers,
      total_gifts, gift_senders, avg_update_time, last_7_days, last_30_days,
      parties_count, challenges_count, updated_at
    ) VALUES (?, ?, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ?)
  `).run(rid, created, ts);
  syncRoomDashboardExcelNow();
  return db.prepare('SELECT * FROM room_dashboard WHERE room_id = ?').get(rid);
}

function getRoomDashboard(roomId) {
  const rid = String(roomId);
  importRoomDashboardFromExcelIfNewer();
  const row = ensureRoomDashboard(rid);
  return { ok: true, room_id: rid, dashboard: row };
}

function recordDashboardEvent(roomId, body = {}) {
  const rid = String(roomId);
  importRoomDashboardFromExcelIfNewer();
  ensureRoomDashboard(rid);
  const row = db.prepare('SELECT * FROM room_dashboard WHERE room_id = ?').get(rid);
  const event = String(body.event || body.event_type || '').trim();
  const amount = Math.max(0, Number(body.amount ?? body.delta ?? 1));
  const mode = String(body.mode || 'inc');
  const allowedCols = [
    'visitors', 'active_users', 'avg_stay_time', 'speakers',
    'total_gifts', 'gift_senders', 'avg_update_time',
    'last_7_days', 'last_30_days', 'parties_count', 'challenges_count',
  ];
  const eventMap = {
    visitor_enter: ['visitors', 'last_7_days', 'last_30_days'],
    active_user: ['active_users'],
    stay_time: ['avg_stay_time'],
    speaker: ['speakers'],
    gift: ['total_gifts', 'last_7_days', 'last_30_days'],
    gift_sender: ['gift_senders'],
    update_time: ['avg_update_time'],
    party: ['parties_count'],
    challenge: ['challenges_count'],
  };
  let cols = [];
  if (body.metric && allowedCols.includes(String(body.metric))) {
    cols = [String(body.metric)];
  } else if (eventMap[event]) {
    cols = eventMap[event];
  } else {
    return { ok: false, error: 'نوع حدث لوحة التحكم غير معروف' };
  }
  const updates = {};
  for (const c of cols) {
    const cur = Number(row[c] || 0);
    updates[c] = mode === 'set' ? amount : (cur + amount);
  }
  if (event === 'gift' && body.senders) {
    updates.gift_senders = Number(row.gift_senders || 0) + Number(body.senders || 1);
  }
  const setSql = Object.keys(updates).map((k) => `${k} = ?`).join(', ');
  const vals = [...Object.values(updates), nowIso(), rid];
  db.prepare(`UPDATE room_dashboard SET ${setSql}, updated_at = ? WHERE room_id = ?`).run(...vals);
  syncRoomDashboardExcelNow();
  return { ok: true, room_id: rid, dashboard: db.prepare('SELECT * FROM room_dashboard WHERE room_id = ?').get(rid) };
}

const PERSONAL_DAILY_TASKS = [
  { key: 'daily_checkin', name: 'التسجيل الدخول اليومي', target: 1, reward: 80, popup_location: 'profile' },
  { key: 'chat_1_girl', name: 'بادر لبدء محادثة مع فتاة واحدة', target: 1, reward: 20, popup_location: 'messages' },
  { key: 'chat_5_girls', name: 'بادر لبدء محادثة مع خمس فتيات', target: 5, reward: 40, popup_location: 'messages', reward_per_step: true },
  { key: 'intimacy_30', name: 'مستوى الألفة مع فتاة واحدة 30', target: 30, reward: 100, popup_location: 'messages' },
  { key: 'send_gifts_chat', name: 'أرسل هدايا أثناء الدردشة 1 لـ 1', target: 1, reward: 80, popup_location: 'room' },
  { key: 'room_stay_5m', name: 'ادخل غرفة الدردشة ابقى فيها 5 دقايق', target: 5, reward: 80, popup_location: 'room' },
  { key: 'send_gifts_room', name: 'أرسل هدية داخل غرفة الدردشة مرة واحدة', target: 1, reward: 80, popup_location: 'room' },
  { key: 'voice_intro', name: 'أضف ملف تعريفي صوتي', target: 1, reward: 200, popup_location: 'profile' },
];

function ensurePersonalDailyTasks(userId, dateOverride) {
  const uid = String(userId || '1001');
  const today = dateOverride || todayStr();
  const ts = nowIso();
  let changed = false;

  for (const t of PERSONAL_DAILY_TASKS) {
    const tid = `${uid}_${t.key}`;
    const existing = db.prepare('SELECT * FROM personal_daily_tasks WHERE task_id = ?').get(tid);
    if (!existing) {
      db.prepare(`
        INSERT INTO personal_daily_tasks (
          task_id, user_id, task_key, task_name, task_target, task_reward_coins,
          progress, is_completed, task_status, reset_at, daily_date, daily_updated_at,
          yesterday_progress, yesterday_date, balance_before, balance_after, reward_paid_at,
          popup_location, reward_claimed, claimed_steps
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 'قيد التنفيذ', '00:00', ?, ?, 0, '', 0, 0, 'instantly', ?, 0, 0)
      `).run(tid, uid, t.key, t.name, t.target, t.reward, today, ts, t.popup_location);
      changed = true;
    } else if (String(existing.daily_date || '') < today) {
      db.prepare(`
        UPDATE personal_daily_tasks
        SET yesterday_progress = ?, yesterday_date = ?, progress = 0, is_completed = 0,
            task_status = 'قيد التنفيذ', reset_at = '00:00', daily_date = ?, daily_updated_at = ?,
            balance_before = 0, balance_after = 0, reward_paid_at = 'instantly',
            task_name = ?, task_target = ?, task_reward_coins = ?, popup_location = ?,
            reward_claimed = 0, claimed_steps = 0
        WHERE task_id = ?
      `).run(Number(existing.progress || 0), String(existing.daily_date || ''), today, ts, t.name, t.target, t.reward, t.popup_location, tid);
      changed = true;
    } else if (String(existing.popup_location || '') !== t.popup_location || Number(existing.task_reward_coins || 0) !== t.reward || String(existing.task_name || '') !== t.name) {
      db.prepare(`
        UPDATE personal_daily_tasks
        SET task_name = ?, task_target = ?, task_reward_coins = ?, popup_location = ?, reset_at = '00:00'
        WHERE task_id = ?
      `).run(t.name, t.target, t.reward, t.popup_location, tid);
      changed = true;
    }
  }
  if (changed) syncPersonalDailyExcelNow();
  return db.prepare('SELECT * FROM personal_daily_tasks WHERE user_id = ? ORDER BY task_id ASC').all(uid);
}

function getPersonalDailyTasks(userId) {
  const uid = String(userId || '1001');
  importPersonalDailyFromExcelIfNewer();
  const tasks = ensurePersonalDailyTasks(uid);
  const info = getNextMidnightInfo();
  return { ok: true, user_id: uid, ...info, tasks };
}

function recordPersonalDailyProgress(userId, body = {}) {
  const uid = String(userId || '1001');
  importPersonalDailyFromExcelIfNewer();
  ensurePersonalDailyTasks(uid);
  const key = String(body.task_key || body.key || '').trim();
  const tid = body.task_id ? String(body.task_id) : `${uid}_${key}`;
  const row = db.prepare('SELECT * FROM personal_daily_tasks WHERE task_id = ?').get(tid);
  if (!row) return { ok: false, error: 'المهمة غير موجودة' };
  const taskDef = PERSONAL_DAILY_TASKS.find((x) => x.key === row.task_key) || {};
  const prevProg = Number(row.progress || 0);
  const amount = Math.max(0, Number(body.amount ?? body.delta ?? 1));
  const mode = String(body.mode || 'inc');
  const nextProg = mode === 'set' ? amount : (prevProg + amount);
  const target = Math.max(1, Number(row.task_target || 1));
  const wasCompleted = Number(row.is_completed || 0) === 1;
  const isCompleted = nextProg >= target ? 1 : 0;
  const status = isCompleted ? 'مكتمل' : 'قيد التنفيذ';
  const ts = nowIso();

  db.prepare(`
    UPDATE personal_daily_tasks
    SET progress = ?, is_completed = ?, task_status = ?, reset_at = '00:00', daily_date = ?, daily_updated_at = ?
    WHERE task_id = ?
  `).run(nextProg, isCompleted, status, todayStr(), ts, tid);

  let coinsCredited = 0;
  if (taskDef.reward_per_step) {
    const prevSteps = Math.min(target, Math.max(0, prevProg));
    const nextSteps = Math.min(target, Math.max(0, nextProg));
    const deltaSteps = Math.max(0, nextSteps - prevSteps);
    if (deltaSteps > 0) {
      coinsCredited = deltaSteps * Number(row.task_reward_coins || 40);
    }
  } else if (isCompleted && !wasCompleted && Number(row.task_reward_coins || 0) > 0) {
    coinsCredited = Number(row.task_reward_coins || 0);
  }

  let newBalance = null;
  if (coinsCredited > 0) {
    let u = db.prepare('SELECT id, coins FROM users WHERE id = ?').get(uid);
    if (!u) {
      db.prepare("INSERT OR IGNORE INTO users (id, name, coins, data) VALUES (?, ?, 0, '{}')").run(uid, uid);
      u = { id: uid, coins: 0 };
    }
    const before = Number(u.coins || 0);
    const after = before + coinsCredited;
    newBalance = after;
    db.prepare('UPDATE users SET coins = ? WHERE id = ?').run(after, uid);
    db.prepare(`
      UPDATE personal_daily_tasks
      SET balance_before = ?, balance_after = ?, reward_paid_at = ?, task_status = ?
      WHERE task_id = ?
    `).run(before, after, 'instantly | ' + ts, isCompleted ? 'مكتمل ومصروف فوراً' : 'مصروف جزئياً فوراً', tid);
  }
  syncPersonalDailyExcelNow();
  const updatedTask = db.prepare('SELECT * FROM personal_daily_tasks WHERE task_id = ?').get(tid);
  return { ok: true, user_id: uid, coins_credited: coinsCredited, new_balance: newBalance, task: updatedTask };
}

function claimPersonalDailyReward(userId, taskKey) {
  const uid = String(userId || '1001');
  const key = String(taskKey || '').trim();
  const tid = `${uid}_${key}`;
  const row = db.prepare('SELECT * FROM personal_daily_tasks WHERE task_id = ?').get(tid);
  if (!row) return { ok: false, error: 'المهمة غير موجودة' };
  const prog = Number(row.progress || 0);
  db.prepare(`
    UPDATE personal_daily_tasks
    SET reward_claimed = 1, claimed_steps = ?
    WHERE task_id = ?
  `).run(prog, tid);
  syncPersonalDailyExcelNow();
  const u = db.prepare('SELECT coins FROM users WHERE id = ?').get(uid);
  return {
    ok: true,
    user_id: uid,
    coins: u ? Number(u.coins || 0) : null,
    task: db.prepare('SELECT * FROM personal_daily_tasks WHERE task_id = ?').get(tid)
  };
}

function runMidnightDailyReset(newDateOverride) {
  const newDate = newDateOverride || todayStr();
  const ts = nowIso();
  const pRes = db.prepare(`
    UPDATE personal_daily_tasks
    SET yesterday_progress = progress, yesterday_date = daily_date,
        progress = 0, is_completed = 0, reward_claimed = 0, claimed_steps = 0, task_status = 'قيد التنفيذ',
        reset_at = '00:00', daily_date = ?, daily_updated_at = ?
    WHERE daily_date != ?
  `).run(newDate, ts, newDate);
  const rRes = db.prepare(`
    UPDATE room_tasks
    SET yesterday_progress = daily_progress, yesterday_date = daily_updated_at,
        daily_progress = 0, daily_updated_at = ?,
        is_completed = CASE WHEN task_type = 'daily' THEN 0 ELSE is_completed END,
        reward_paid_at = CASE WHEN task_type = 'daily' THEN '' ELSE reward_paid_at END,
        task_status = CASE WHEN task_type = 'daily' THEN 'قيد التنفيذ' ELSE task_status END
    WHERE task_type = 'daily' AND daily_updated_at != ?
  `).run(newDate, newDate);
  if (pRes.changes > 0) syncPersonalDailyExcelNow();
  if (rRes.changes > 0) syncRoomTasksExcelNow();
  return {
    ok: true,
    reset_at: '00:00',
    daily_date: newDate,
    daily_updated_at: ts,
    personal_reset_count: pRes.changes,
    room_daily_reset_count: rRes.changes,
  };
}

let midnightTimer = null;
function scheduleMidnightReset() {
  if (midnightTimer) clearTimeout(midnightTimer);
  const info = getNextMidnightInfo();
  const delay = Math.max(1000, info.ms_until_reset + 50);
  midnightTimer = setTimeout(() => {
    try { runMidnightDailyReset(); } catch (_) {}
    scheduleMidnightReset();
  }, delay);
  if (midnightTimer.unref) midnightTimer.unref();
}
scheduleMidnightReset();

module.exports = {
  getOrCreateProfile,
  getRoomPeople,
  setMemberRole,
  sendFollowersInvite,
  getOverview,
  ensureRoomDashboard,
  getRoomDashboard,
  recordDashboardEvent,
  ensurePersonalDailyTasks,
  getPersonalDailyTasks,
  recordPersonalDailyProgress,
  claimPersonalDailyReward,
  settleWeeklyRoomTaskRewards,
  runMidnightDailyReset,
  getCycleWindow,
  unifyAllRoomsCycle,
  ensureRoomTasks,
  getTasksAndBoxes,
  recordTaskProgress,
  getParties,
  createParty,
  getSupportCards,
  createSupportCard,
  getChallenges,
  createChallenge,
  getRoomLock,
  updateRoomLock,
  verifyRoomLockPassword,
};
