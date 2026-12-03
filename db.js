const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = path.join(__dirname, 'database.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;

  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    room_number INTEGER,
    owner_id TEXT,
    room_name TEXT,
    title TEXT,
    room_type TEXT DEFAULT 'voice',
    country_code TEXT DEFAULT 'EG',
    cover TEXT DEFAULT 'icons/rooms.png',
    created_at TEXT,
    updated_at TEXT,
    data TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS families (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    family_number INTEGER,
    owner_id TEXT,
    name TEXT,
    type TEXT,
    description TEXT,
    avatar TEXT,
    country_id INTEGER DEFAULT 1,
    created_at TEXT,
    updated_at TEXT,
    data TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT,
    avatar TEXT,
    bio TEXT,
    dob TEXT,
    gender TEXT,
    country_code TEXT DEFAULT 'EG',
    coins INTEGER DEFAULT 0,
    peak_level INTEGER DEFAULT 1,
    my_room_id TEXT DEFAULT '',
    active_session_token TEXT DEFAULT '',
    session_updated_at TEXT DEFAULT '',
    profile_completed INTEGER DEFAULT 1,
    created_at TEXT,
    updated_at TEXT,
    data TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_sessions (
    user_id TEXT PRIMARY KEY,
    session_token TEXT NOT NULL,
    active_instance_id TEXT DEFAULT '',
    device_info TEXT DEFAULT '',
    ip_address TEXT DEFAULT '',
    created_at TEXT,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id TEXT DEFAULT '',
    family_id TEXT DEFAULT '',
    sender_id TEXT DEFAULT '',
    receiver_id TEXT DEFAULT '',
    sender_name TEXT DEFAULT '',
    content TEXT DEFAULT '',
    msg_type TEXT DEFAULT 'text',
    created_at TEXT,
    updated_at TEXT,
    data TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS room_members (
    room_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    userName TEXT DEFAULT '',
    avatar TEXT DEFAULT 'icons/default_avatar.jpg',
    role TEXT DEFAULT 'audience',
    seat_index INTEGER DEFAULT 0,
    joined_at TEXT NOT NULL,
    last_seen INTEGER NOT NULL,
    last_activity INTEGER DEFAULT 0,
    PRIMARY KEY (room_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS family_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    family_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT DEFAULT '',
    avatar TEXT DEFAULT 'icons/default_avatar.jpg',
    status TEXT DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(family_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS family_members (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT DEFAULT 'member',
    joined_at TEXT NOT NULL,
    UNIQUE(family_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS user_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id TEXT NOT NULL,
    target_user_id TEXT NOT NULL,
    note_text TEXT DEFAULT '',
    updated_at TEXT NOT NULL,
    UNIQUE(owner_user_id, target_user_id)
  );

  CREATE TABLE IF NOT EXISTS user_favorites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id TEXT NOT NULL,
    target_user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(owner_user_id, target_user_id)
  );

  CREATE TABLE IF NOT EXISTS user_follows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    follower_id TEXT NOT NULL,
    following_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(follower_id, following_id)
  );

  CREATE TABLE IF NOT EXISTS user_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    blocked_by_user_id TEXT NOT NULL,
    target_user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(blocked_by_user_id, target_user_id)
  );

  CREATE TABLE IF NOT EXISTS profile_visitors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_user_id TEXT NOT NULL,
    visitor_user_id TEXT NOT NULL,
    source TEXT DEFAULT 'profile',
    visited_at TEXT NOT NULL,
    UNIQUE(profile_user_id, visitor_user_id)
  );

  CREATE TABLE IF NOT EXISTS creative_videos (
    video_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT DEFAULT '',
    category TEXT DEFAULT 'لك',
    video_url TEXT NOT NULL,
    thumbnail_url TEXT DEFAULT '',
    views_count INTEGER NOT NULL DEFAULT 0,
    likes_count INTEGER NOT NULL DEFAULT 0,
    is_draft INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bank (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_user_id TEXT NOT NULL,
    to_user_id TEXT NOT NULL,
    diamonds INTEGER DEFAULT 0,
    coins INTEGER DEFAULT 0,
    room_id TEXT DEFAULT '',
    gift_name TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS wallet_recharges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    coins INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS wallet_exchanges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    diamonds_spent INTEGER DEFAULT 0,
    coins_received INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_reports (
    id TEXT PRIMARY KEY,
    target_user_id TEXT NOT NULL,
    reporter_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS room_activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    room_id TEXT NOT NULL,
    seat_id TEXT DEFAULT '',
    seat_index INTEGER DEFAULT 0,
    action TEXT NOT NULL,
    details TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS seat_invitations (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    room_name TEXT DEFAULT '',
    seat_index INTEGER NOT NULL,
    inviter_id TEXT NOT NULL,
    inviter_name TEXT DEFAULT '',
    target_user_id TEXT NOT NULL,
    target_user_name TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    responded_at TEXT DEFAULT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS role_invitations (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    room_name TEXT DEFAULT '',
    role TEXT NOT NULL,
    role_label TEXT DEFAULT '',
    inviter_id TEXT NOT NULL,
    inviter_name TEXT DEFAULT '',
    target_user_id TEXT NOT NULL,
    target_user_name TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    responded_at TEXT DEFAULT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS room_roles (
    room_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (room_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS emojis (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    id_person INTEGER NOT NULL,
    slug_person TEXT NOT NULL,
    id_move INTEGER DEFAULT 0,
    slug_move TEXT DEFAULT '',
    name_ar TEXT DEFAULT '',
    file_path TEXT NOT NULL,
    qimma_from INTEGER DEFAULT 1,
    qimma_to INTEGER DEFAULT 15,
    active INTEGER DEFAULT 1,
    published INTEGER DEFAULT 1,
    is_parent INTEGER DEFAULT 0,
    mic_size INTEGER DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS room_level_settings (
    room_level INTEGER PRIMARY KEY,
    mic_count INTEGER NOT NULL DEFAULT 8,
    camera_count INTEGER NOT NULL DEFAULT 2,
    seat_count INTEGER NOT NULL DEFAULT 8
  );

  CREATE TABLE IF NOT EXISTS room_backgrounds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    background_name TEXT NOT NULL,
    file_name TEXT NOT NULL,
    unlock_level INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS reels (
    reel_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    video_url TEXT NOT NULL,
    thumbnail_url TEXT DEFAULT '',
    views_count INTEGER NOT NULL DEFAULT 0,
    likes_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    is_draft INTEGER NOT NULL DEFAULT 0,
    title TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS posts (
    post_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    image_url TEXT DEFAULT '',
    video_url TEXT DEFAULT '',
    caption TEXT DEFAULT '',
    likes_count INTEGER NOT NULL DEFAULT 0,
    comments_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    is_draft INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS lives (
    live_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT DEFAULT '',
    viewers_count INTEGER NOT NULL DEFAULT 0,
    is_live INTEGER NOT NULL DEFAULT 1,
    started_at TEXT NOT NULL,
    thumbnail_url TEXT DEFAULT '',
    room_id TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS ads (
    ad_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    video_url TEXT NOT NULL,
    budget REAL NOT NULL DEFAULT 0,
    target TEXT DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    title TEXT DEFAULT '',
    thumbnail_url TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS media_comments (
    comment_id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

try {
  const rmCols = db.prepare('PRAGMA table_info(room_members)').all().map((c) => c.name);
  if (!rmCols.includes('id')) {
    db.exec('ALTER TABLE room_members ADD COLUMN id INTEGER');
    db.exec('UPDATE room_members SET id = rowid WHERE id IS NULL OR id = 0');
  }
  if (!rmCols.includes('added_by')) {
    db.exec("ALTER TABLE room_members ADD COLUMN added_by TEXT DEFAULT ''");
  }
  if (!rmCols.includes('last_activity')) {
    db.exec('ALTER TABLE room_members ADD COLUMN last_activity INTEGER DEFAULT 0');
    db.exec('UPDATE room_members SET last_activity = last_seen WHERE last_activity IS NULL OR last_activity = 0');
  }
  db.exec("UPDATE room_members SET role = 'member' WHERE role = 'audience' OR role = '' OR role IS NULL");
} catch {}

try {
  const msgCols = db.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
  if (!msgCols.includes('is_read')) {
    db.exec('ALTER TABLE messages ADD COLUMN is_read INTEGER DEFAULT 0');
  }
  if (!msgCols.includes('read_at')) {
    db.exec('ALTER TABLE messages ADD COLUMN read_at TEXT DEFAULT NULL');
  }
} catch {}

try {
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('peak_level')) {
    db.exec('ALTER TABLE users ADD COLUMN peak_level INTEGER DEFAULT 1');
  }
  if (!userCols.includes('my_room_id')) {
    db.exec("ALTER TABLE users ADD COLUMN my_room_id TEXT DEFAULT ''");
  }
  if (!userCols.includes('active_session_token')) {
    db.exec("ALTER TABLE users ADD COLUMN active_session_token TEXT DEFAULT ''");
  }
  if (!userCols.includes('session_updated_at')) {
    db.exec("ALTER TABLE users ADD COLUMN session_updated_at TEXT DEFAULT ''");
  }
  if (!userCols.includes('profile_completed')) {
    db.exec('ALTER TABLE users ADD COLUMN profile_completed INTEGER DEFAULT 1');
  }
} catch {}

try {
  const sessCols = db.prepare('PRAGMA table_info(user_sessions)').all().map((c) => c.name);
  if (!sessCols.includes('active_instance_id')) {
    db.exec("ALTER TABLE user_sessions ADD COLUMN active_instance_id TEXT DEFAULT ''");
  }
} catch {}

try {
  const emojiCols = db.prepare('PRAGMA table_info(emojis)').all().map((c) => c.name);
  if (!emojiCols.includes('mic_size')) {
    db.exec('ALTER TABLE emojis ADD COLUMN mic_size INTEGER DEFAULT NULL');
  }
} catch {}

try {
  const reelCols = db.prepare('PRAGMA table_info(reels)').all().map((c) => c.name);
  if (!reelCols.includes('source')) db.exec("ALTER TABLE reels ADD COLUMN source TEXT NOT NULL DEFAULT 'من عندنا'");
  if (!reelCols.includes('country_code')) db.exec("ALTER TABLE reels ADD COLUMN country_code TEXT DEFAULT 'EG'");
  if (!reelCols.includes('category')) db.exec("ALTER TABLE reels ADD COLUMN category TEXT DEFAULT 'general'");
  if (!reelCols.includes('ai_caption')) db.exec("ALTER TABLE reels ADD COLUMN ai_caption TEXT DEFAULT ''");
  if (!reelCols.includes('is_blocked')) db.exec('ALTER TABLE reels ADD COLUMN is_blocked INTEGER NOT NULL DEFAULT 0');
} catch {}

try {
  const adCols = db.prepare('PRAGMA table_info(ads)').all().map((c) => c.name);
  if (!adCols.includes('source')) db.exec("ALTER TABLE ads ADD COLUMN source TEXT NOT NULL DEFAULT 'إعلان خاص بنا'");
  if (!adCols.includes('views_count')) db.exec('ALTER TABLE ads ADD COLUMN views_count INTEGER NOT NULL DEFAULT 0');
  if (!adCols.includes('likes_count')) db.exec('ALTER TABLE ads ADD COLUMN likes_count INTEGER NOT NULL DEFAULT 0');
  if (!adCols.includes('category')) db.exec("ALTER TABLE ads ADD COLUMN category TEXT DEFAULT 'general'");
  if (!adCols.includes('is_blocked')) db.exec('ALTER TABLE ads ADD COLUMN is_blocked INTEGER NOT NULL DEFAULT 0');
} catch {}

try {
  const liveCols = db.prepare('PRAGMA table_info(lives)').all().map((c) => c.name);
  if (!liveCols.includes('likes_count')) db.exec('ALTER TABLE lives ADD COLUMN likes_count INTEGER NOT NULL DEFAULT 0');
  if (!liveCols.includes('is_blocked')) db.exec('ALTER TABLE lives ADD COLUMN is_blocked INTEGER NOT NULL DEFAULT 0');
} catch {}

db.exec(`
  CREATE TABLE IF NOT EXISTS gemini_user_tastes (
    user_id TEXT PRIMARY KEY,
    liked_categories TEXT DEFAULT '{}',
    watched_categories TEXT DEFAULT '{}',
    preferred_countries TEXT DEFAULT '{}',
    taste_summary TEXT DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS gemini_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action_type TEXT NOT NULL,
    user_id TEXT DEFAULT '',
    summary TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );
`);

function parseRowData(row) {
  if (!row) return null;
  try {
    return JSON.parse(row.data);
  } catch {
    return null;
  }
}

// --- Rooms CRUD (wired from rooms_db.js) ---
const {
  getRooms,
  getRoomById,
  searchRooms,
  upsertRoom,
  deleteRoom,
} = require('./rooms_db')(db, parseRowData);

// --- Families CRUD ---
function getFamilies() {
  const rows = db.prepare('SELECT data FROM families ORDER BY CAST(family_number AS INTEGER) ASC, created_at ASC').all();
  return rows.map(parseRowData).filter(Boolean);
}

function getFamilyById(id) {
  const row = db.prepare('SELECT data FROM families WHERE id = ? OR family_id = ?').get(String(id), String(id));
  return parseRowData(row);
}

function upsertFamily(family) {
  const now = new Date().toISOString();
  const id = String(family.family_id || family.id);
  const full = { ...family, id, family_id: id, updated_at: now, created_at: family.created_at || now };
  db.prepare(`
    INSERT INTO families (id, family_id, family_number, owner_id, name, type, description, avatar, country_id, created_at, updated_at, data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      family_id = excluded.family_id,
      family_number = excluded.family_number,
      owner_id = excluded.owner_id,
      name = excluded.name,
      type = excluded.type,
      description = excluded.description,
      avatar = excluded.avatar,
      country_id = excluded.country_id,
      updated_at = excluded.updated_at,
      data = excluded.data
  `).run(
    id,
    id,
    Number(full.family_number || id) || null,
    String(full.owner_id || ''),
    String(full.name || ''),
    String(full.type || ''),
    String(full.description || ''),
    String(full.avatar || ''),
    Number(full.country_id || 1),
    String(full.created_at),
    now,
    JSON.stringify(full)
  );
  return full;
}

function deleteFamily(id) {
  const info = db.prepare('DELETE FROM families WHERE id = ? OR family_id = ?').run(String(id), String(id));
  return info.changes > 0;
}

// --- Users CRUD (wired from users_db.js) ---
const {
  getUsers,
  getUserById,
  upsertUser,
  setUserActiveSession,
  getUserActiveSession,
  claimUserSessionInstance,
  verifyUserSession,
  clearUserActiveSession,
  deleteUser,
} = require('./users_db')(db, parseRowData);

// --- Messages CRUD ---
function getMessages(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.room_id) {
    clauses.push('room_id = ?');
    params.push(String(filters.room_id));
  }
  if (filters.family_id) {
    clauses.push('family_id = ?');
    params.push(String(filters.family_id));
  }
  if (filters.sender_id) {
    clauses.push('sender_id = ?');
    params.push(String(filters.sender_id));
  }
  if (filters.receiver_id) {
    clauses.push('receiver_id = ?');
    params.push(String(filters.receiver_id));
  }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  const rows = db.prepare(`SELECT id, room_id, family_id, sender_id, receiver_id, sender_name, content, msg_type, created_at, updated_at, data FROM messages ${where} ORDER BY id ASC`).all(...params);
  return rows.map((r) => {
    const parsed = parseRowData(r) || {};
    return {
      ...parsed,
      id: r.id,
      room_id: r.room_id,
      family_id: r.family_id,
      sender_id: r.sender_id,
      receiver_id: r.receiver_id,
      sender_name: r.sender_name,
      content: r.content,
      msg_type: r.msg_type,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });
}

function getMessageById(id) {
  const r = db.prepare('SELECT id, room_id, family_id, sender_id, receiver_id, sender_name, content, msg_type, created_at, updated_at, data FROM messages WHERE id = ?').get(Number(id));
  if (!r) return null;
  const parsed = parseRowData(r) || {};
  return {
    ...parsed,
    id: r.id,
    room_id: r.room_id,
    family_id: r.family_id,
    sender_id: r.sender_id,
    receiver_id: r.receiver_id,
    sender_name: r.sender_name,
    content: r.content,
    msg_type: r.msg_type,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function insertMessage(msg) {
  const now = new Date().toISOString();
  const payload = {
    room_id: String(msg.room_id || ''),
    family_id: String(msg.family_id || ''),
    sender_id: String(msg.sender_id || ''),
    receiver_id: String(msg.receiver_id || ''),
    sender_name: String(msg.sender_name || ''),
    content: String(msg.content || msg.text || ''),
    msg_type: String(msg.msg_type || msg.type || 'text'),
    created_at: msg.created_at || now,
    updated_at: now,
  };
  const info = db.prepare(`
    INSERT INTO messages (room_id, family_id, sender_id, receiver_id, sender_name, content, msg_type, is_read, created_at, updated_at, data)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).run(
    payload.room_id,
    payload.family_id,
    payload.sender_id,
    payload.receiver_id,
    payload.sender_name,
    payload.content,
    payload.msg_type,
    payload.created_at,
    payload.updated_at,
    JSON.stringify({ ...msg, ...payload })
  );
  return getMessageById(info.lastInsertRowid);
}

function updateMessage(id, patch) {
  const existing = getMessageById(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  const updated = {
    ...existing,
    ...patch,
    id: existing.id,
    content: patch.content !== undefined ? String(patch.content) : existing.content,
    updated_at: now,
  };
  db.prepare(`
    UPDATE messages SET content = ?, msg_type = ?, updated_at = ?, data = ? WHERE id = ?
  `).run(
    updated.content,
    String(updated.msg_type || 'text'),
    now,
    JSON.stringify(updated),
    Number(id)
  );
  return getMessageById(id);
}

function deleteMessage(id) {
  const info = db.prepare('DELETE FROM messages WHERE id = ?').run(Number(id));
  return info.changes > 0;
}

function getUnreadMessagesCount(userId) {
  const uid = String(userId || '').trim();
  if (!uid) return 0;
  const msgRow = db.prepare('SELECT COUNT(*) AS c FROM messages WHERE receiver_id = ? AND COALESCE(is_read, 0) = 0').get(uid);
  const roleRow = db.prepare("SELECT COUNT(*) AS c FROM role_invitations WHERE target_user_id = ? AND status = 'pending'").get(uid);
  return Number((msgRow && msgRow.c) || 0) + Number((roleRow && roleRow.c) || 0);
}

function markMessagesAsRead(userId) {
  const uid = String(userId || '').trim();
  if (!uid) return 0;
  const nowIso = new Date().toISOString();
  const info = db.prepare('UPDATE messages SET is_read = 1, read_at = ?, updated_at = ? WHERE receiver_id = ? AND COALESCE(is_read, 0) = 0').run(nowIso, nowIso, uid);
  return info.changes || 0;
}

// --- Seed & Sync with data.json ---
function seedFromDataJsonIfEmpty(dataFilePath) {
  if (!fs.existsSync(dataFilePath)) return;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(dataFilePath, 'utf8'));
  } catch {
    return;
  }
  const roomsCount = db.prepare('SELECT COUNT(*) AS c FROM rooms').get().c;
  if (roomsCount === 0 && Array.isArray(raw.rooms)) {
    for (const r of raw.rooms) upsertRoom(r);
  }
  const famCount = db.prepare('SELECT COUNT(*) AS c FROM families').get().c;
  if (famCount === 0 && Array.isArray(raw.families)) {
    for (const f of raw.families) upsertFamily(f);
  }
  const fmCount = db.prepare('SELECT COUNT(*) AS c FROM family_members').get().c;
  if (fmCount === 0 && Array.isArray(raw.family_members)) {
    for (const m of raw.family_members) {
      upsertFamilyMember(m.family_id, m.user_id, m.role || 'member', m.joined_at);
    }
  }
  const usersCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (usersCount === 0 && Array.isArray(raw.users)) {
    for (const u of raw.users) upsertUser(u);
  }
  const msgCount = db.prepare('SELECT COUNT(*) AS c FROM messages').get().c;
  if (msgCount === 0) {
    if (Array.isArray(raw.room_chat)) {
      for (const m of raw.room_chat) {
        insertMessage({
          room_id: m.room_id || '',
          sender_id: m.user_id || m.sender_id || '',
          sender_name: m.name || m.sender_name || '',
          content: m.message || m.text || m.content || '',
          msg_type: m.type || 'room_chat',
          created_at: m.created_at,
        });
      }
    }
    if (Array.isArray(raw.family_messages)) {
      for (const m of raw.family_messages) {
        insertMessage({
          family_id: m.family_id || '',
          sender_id: m.sender_id || m.user_id || '',
          sender_name: m.sender_name || '',
          content: m.text || m.content || '',
          msg_type: 'family_chat',
          created_at: m.created_at,
        });
      }
    }
  }
}

function syncCollectionsToDb(data) {
  if (Array.isArray(data.rooms)) {
    const existingIds = new Set(db.prepare('SELECT id FROM rooms').all().map((r) => r.id));
    const nextIds = new Set();
    for (const r of data.rooms) {
      const id = String(r.room_id || r.id);
      nextIds.add(id);
      upsertRoom(r);
    }
    for (const oldId of existingIds) {
      if (!nextIds.has(oldId)) deleteRoom(oldId);
    }
  }
  if (Array.isArray(data.families)) {
    const existingIds = new Set(db.prepare('SELECT id FROM families').all().map((r) => r.id));
    const nextIds = new Set();
    for (const f of data.families) {
      const id = String(f.family_id || f.id);
      nextIds.add(id);
      upsertFamily(f);
    }
    for (const oldId of existingIds) {
      if (!nextIds.has(oldId)) deleteFamily(oldId);
    }
  }
  if (Array.isArray(data.users)) {
    const existingIds = new Set(db.prepare('SELECT id FROM users').all().map((r) => r.id));
    const nextIds = new Set();
    for (const u of data.users) {
      const id = String(u.id || u.user_id);
      nextIds.add(id);
      upsertUser(u);
    }
    for (const oldId of existingIds) {
      if (!nextIds.has(oldId)) deleteUser(oldId);
    }
  }
}

// --- Room Members (Real-time Presence) ---
function updateRoomOnlineCountInDb(roomId) {
  const rid = String(roomId);
  const cnt = db.prepare('SELECT COUNT(*) AS c FROM room_members WHERE room_id = ?').get(rid).c;
  const row = db.prepare('SELECT data FROM rooms WHERE id = ? OR room_id = ?').get(rid, rid);
  if (row) {
    try {
      const r = JSON.parse(row.data);
      r.online_count = cnt;
      const now = new Date().toISOString();
      db.prepare('UPDATE rooms SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(r), now, rid);
    } catch {}
  }
  return cnt;
}

function getRoomMembersCount(roomId) {
  const cutoff = Date.now() - 30000;
  return db.prepare('SELECT COUNT(*) AS c FROM room_members WHERE room_id = ? AND last_seen >= ?').get(String(roomId), cutoff).c;
}

const VALID_ROOM_ROLES = new Set(['owner', 'super_admin', 'admin', 'invite_manager', 'member', 'guest']);
function normalizeRoomRole(role) {
  const r = String(role || '').trim();
  if (VALID_ROOM_ROLES.has(r)) return r;
  if (r === 'moderator') return 'admin';
  if (r === 'audience') return 'guest';
  return 'member';
}

function getRoomMembers(roomId) {
  const cutoff = Date.now() - 30000;
  return db.prepare(
    'SELECT COALESCE(id, rowid) AS id, room_id, user_id, userName, avatar, role, added_by, seat_index, joined_at, last_seen, last_activity FROM room_members WHERE room_id = ? AND last_seen >= ? ORDER BY joined_at ASC'
  ).all(String(roomId), cutoff).map((m) => ({ ...m, role: normalizeRoomRole(m.role) }));
}

function getAllRoomMembers(roomId) {
  const rid = String(roomId || '').trim();
  if (!rid) return [];
  return db.prepare(
    `SELECT COALESCE(rm.id, rm.rowid) AS id, rm.room_id, rm.user_id, rm.userName, rm.avatar,
            COALESCE(rr.role, rm.role) AS role, rm.added_by, rm.seat_index, rm.joined_at, rm.last_seen, rm.last_activity
     FROM room_members rm
     LEFT JOIN room_roles rr ON rr.room_id = rm.room_id AND rr.user_id = rm.user_id
     WHERE rm.room_id = ?
     ORDER BY
       CASE COALESCE(rr.role, rm.role)
         WHEN 'owner' THEN 0
         WHEN 'super_admin' THEN 1
         WHEN 'admin' THEN 2
         WHEN 'invite_manager' THEN 3
         ELSE 4
       END ASC,
       rm.joined_at ASC`
  ).all(rid).map((m) => ({ ...m, role: normalizeRoomRole(m.role) }));
}

function joinRoomMember(roomId, userId, userName = '', avatar = 'icons/default_avatar.jpg', role = 'member', seatIndex = 0, addedBy = '') {
  const rid = String(roomId);
  const uid = String(userId);
  const normRole = normalizeRoomRole(role);
  const adder = String(addedBy || uid).trim();
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const existing = db.prepare('SELECT id FROM room_members WHERE room_id = ? AND user_id = ?').get(rid, uid);
  const nextId = (existing && existing.id) ? existing.id : ((db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM room_members').get().m || 0) + 1);
  db.prepare(`
    INSERT INTO room_members (id, room_id, user_id, userName, avatar, role, added_by, seat_index, joined_at, last_seen, last_activity)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(room_id, user_id) DO UPDATE SET
      id = COALESCE(room_members.id, excluded.id),
      userName = CASE WHEN excluded.userName != '' THEN excluded.userName ELSE room_members.userName END,
      avatar = CASE WHEN excluded.avatar != '' THEN excluded.avatar ELSE room_members.avatar END,
      role = CASE WHEN excluded.role != '' THEN excluded.role ELSE room_members.role END,
      added_by = CASE WHEN room_members.added_by = '' OR room_members.added_by IS NULL THEN excluded.added_by ELSE room_members.added_by END,
      seat_index = excluded.seat_index,
      last_seen = excluded.last_seen,
      last_activity = excluded.last_activity
  `).run(nextId, rid, uid, String(userName || ''), String(avatar || 'icons/default_avatar.jpg'), normRole, adder, Number(seatIndex || 0), nowIso, nowMs, nowMs);
  return updateRoomOnlineCountInDb(rid);
}

function heartbeatRoomMember(roomId, userId) {
  const rid = String(roomId);
  const uid = String(userId);
  const nowMs = Date.now();
  const info = db.prepare('UPDATE room_members SET last_seen = ? WHERE room_id = ? AND user_id = ?').run(nowMs, rid, uid);
  return info.changes > 0;
}

function touchRoomMemberActivity(roomId, userId) {
  const rid = String(roomId);
  const uid = String(userId);
  const nowMs = Date.now();
  const info = db.prepare('UPDATE room_members SET last_activity = ?, last_seen = ? WHERE room_id = ? AND user_id = ?').run(nowMs, nowMs, rid, uid);
  return info.changes > 0;
}

function updateRoomMemberSeat(roomId, userId, seatIndex, role = null) {
  const rid = String(roomId);
  const uid = String(userId);
  const nowMs = Date.now();
  if (role !== null) {
    db.prepare('UPDATE room_members SET seat_index = ?, role = ?, last_activity = ?, last_seen = ? WHERE room_id = ? AND user_id = ?')
      .run(Number(seatIndex || 0), String(role), nowMs, nowMs, rid, uid);
  } else {
    db.prepare('UPDATE room_members SET seat_index = ?, last_activity = ?, last_seen = ? WHERE room_id = ? AND user_id = ?')
      .run(Number(seatIndex || 0), nowMs, nowMs, rid, uid);
  }
}

function updateRoomMemberAvatar(userId, avatar) {
  const uid = String(userId);
  const av = String(avatar || 'icons/default_avatar.jpg');
  db.prepare('UPDATE room_members SET avatar = ? WHERE user_id = ?').run(av, uid);
}

function leaveRoomMember(roomId, userId) {
  const rid = String(roomId);
  const uid = String(userId);
  db.prepare('DELETE FROM room_members WHERE room_id = ? AND user_id = ?').run(rid, uid);
  return updateRoomOnlineCountInDb(rid);
}

function cleanupStaleRoomMembers(maxAgeMs = 30000) {
  const cutoff = Date.now() - maxAgeMs;
  const staleRows = db.prepare('SELECT room_id, user_id FROM room_members WHERE last_seen < ?').all(cutoff);
  if (staleRows.length === 0) return [];
  db.prepare('DELETE FROM room_members WHERE last_seen < ?').run(cutoff);
  const byRoom = new Map();
  for (const r of staleRows) {
    const rid = String(r.room_id);
    if (!byRoom.has(rid)) byRoom.set(rid, []);
    byRoom.get(rid).push(String(r.user_id));
  }
  return Array.from(byRoom.entries()).map(([rid, removedIds]) => ({
    room_id: rid,
    removed_user_ids: removedIds,
    online_count: updateRoomOnlineCountInDb(rid),
  }));
}

function demoteInactiveSeatedMembers(maxIdleMs = 60 * 60 * 1000) {
  const cutoff = Date.now() - maxIdleMs;
  const idleRows = db.prepare(
    'SELECT room_id, user_id FROM room_members WHERE seat_index > 0 AND COALESCE(NULLIF(last_activity, 0), last_seen) < ?'
  ).all(cutoff);
  if (idleRows.length === 0) return [];
  db.prepare(
    "UPDATE room_members SET seat_index = 0, role = 'audience' WHERE seat_index > 0 AND COALESCE(NULLIF(last_activity, 0), last_seen) < ?"
  ).run(cutoff);
  return idleRows.map((r) => ({ room_id: String(r.room_id), user_id: String(r.user_id) }));
}

// --- Family Members & Join Requests ---
function getFamilyMemberRole(familyId, userId) {
  const fid = String(familyId);
  const uid = String(userId);
  const fam = getFamilyById(fid);
  if (fam && String(fam.owner_id) === uid) return 'owner';
  const row = db.prepare('SELECT role FROM family_members WHERE family_id = ? AND user_id = ?').get(fid, uid);
  return row ? String(row.role || 'member') : null;
}

function getFamilyMembersList(familyId) {
  return db.prepare('SELECT id, family_id, user_id, role, joined_at FROM family_members WHERE family_id = ? ORDER BY joined_at ASC').all(String(familyId));
}

function upsertFamilyMember(familyId, userId, role = 'member', joinedAt = null) {
  const fid = String(familyId);
  const uid = String(userId);
  const now = joinedAt || new Date().toISOString();
  const id = `fm_${fid}_${uid}`;
  db.prepare(`
    INSERT INTO family_members (id, family_id, user_id, role, joined_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(family_id, user_id) DO UPDATE SET role = excluded.role
  `).run(id, fid, uid, String(role || 'member'), now);
  return db.prepare('SELECT id, family_id, user_id, role, joined_at FROM family_members WHERE family_id = ? AND user_id = ?').get(fid, uid);
}

function removeFamilyMember(familyId, userId) {
  const info = db.prepare('DELETE FROM family_members WHERE family_id = ? AND user_id = ?').run(String(familyId), String(userId));
  return info.changes > 0;
}

function createFamilyRequest(familyId, userId, userName = '', avatar = 'icons/default_avatar.jpg') {
  const fid = String(familyId);
  const uid = String(userId);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO family_requests (family_id, user_id, user_name, avatar, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'pending', ?, ?)
    ON CONFLICT(family_id, user_id) DO UPDATE SET
      user_name = excluded.user_name,
      avatar = excluded.avatar,
      status = 'pending',
      updated_at = excluded.updated_at
  `).run(fid, uid, String(userName || ''), String(avatar || 'icons/default_avatar.jpg'), now, now);
  return db.prepare('SELECT * FROM family_requests WHERE family_id = ? AND user_id = ?').get(fid, uid);
}

function getFamilyRequests(familyId, status = 'pending') {
  if (status) {
    return db.prepare('SELECT * FROM family_requests WHERE family_id = ? AND status = ? ORDER BY id DESC').all(String(familyId), String(status));
  }
  return db.prepare('SELECT * FROM family_requests WHERE family_id = ? ORDER BY id DESC').all(String(familyId));
}

function respondFamilyRequest(familyId, userId, action) {
  const fid = String(familyId);
  const uid = String(userId);
  const nextStatus = action === 'accept' ? 'accepted' : 'rejected';
  const now = new Date().toISOString();
  const info = db.prepare('UPDATE family_requests SET status = ?, updated_at = ? WHERE family_id = ? AND user_id = ?').run(nextStatus, now, fid, uid);
  if (info.changes === 0) return null;
  if (nextStatus === 'accepted') {
    upsertFamilyMember(fid, uid, 'member', now);
  }
  return db.prepare('SELECT * FROM family_requests WHERE family_id = ? AND user_id = ?').get(fid, uid);
}

// --- User Profile Relations (Notes, Favorites, Follows, Blocks, Reports) ---
function getUserRelationStatus(myUid, targetUid) {
  const me = String(myUid);
  const target = String(targetUid);
  const noteRow = db.prepare('SELECT note_text FROM user_notes WHERE owner_user_id = ? AND target_user_id = ?').get(me, target);
  const favRow = db.prepare('SELECT id FROM user_favorites WHERE owner_user_id = ? AND target_user_id = ?').get(me, target);
  const followRow = db.prepare('SELECT id FROM user_follows WHERE follower_id = ? AND following_id = ?').get(me, target);
  const followsMeRow = db.prepare('SELECT id FROM user_follows WHERE follower_id = ? AND following_id = ?').get(target, me);
  const blockRow = db.prepare('SELECT id FROM user_blocks WHERE blocked_by_user_id = ? AND target_user_id = ?').get(me, target);
  const isFollowing = Boolean(followRow);
  const followsMe = Boolean(followsMeRow);
  return {
    note: noteRow ? String(noteRow.note_text || '') : '',
    is_favorite: Boolean(favRow),
    is_following: isFollowing,
    follows_me: followsMe,
    is_friend: isFollowing && followsMe,
    is_blocked: Boolean(blockRow),
  };
}

function setUserNote(myUid, targetUid, noteText) {
  const me = String(myUid);
  const target = String(targetUid);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO user_notes (owner_user_id, target_user_id, note_text, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(owner_user_id, target_user_id) DO UPDATE SET
      note_text = excluded.note_text,
      updated_at = excluded.updated_at
  `).run(me, target, String(noteText || ''), now);
  return String(noteText || '');
}

function toggleUserFavorite(myUid, targetUid, action = 'toggle') {
  const me = String(myUid);
  const target = String(targetUid);
  const exists = Boolean(db.prepare('SELECT id FROM user_favorites WHERE owner_user_id = ? AND target_user_id = ?').get(me, target));
  const shouldAdd = action === 'add' ? true : (action === 'remove' ? false : !exists);
  if (shouldAdd && !exists) {
    db.prepare('INSERT INTO user_favorites (owner_user_id, target_user_id, created_at) VALUES (?, ?, ?)').run(me, target, new Date().toISOString());
  } else if (!shouldAdd && exists) {
    db.prepare('DELETE FROM user_favorites WHERE owner_user_id = ? AND target_user_id = ?').run(me, target);
  }
  return shouldAdd;
}

function setUserFollow(myUid, targetUid, action = 'toggle') {
  const me = String(myUid);
  const target = String(targetUid);
  const exists = Boolean(db.prepare('SELECT id FROM user_follows WHERE follower_id = ? AND following_id = ?').get(me, target));
  const shouldFollow = action === 'follow' ? true : (action === 'unfollow' ? false : !exists);
  if (shouldFollow && !exists) {
    db.prepare('INSERT INTO user_follows (follower_id, following_id, created_at) VALUES (?, ?, ?)').run(me, target, new Date().toISOString());
  } else if (!shouldFollow && exists) {
    db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(me, target);
  }
  return shouldFollow;
}

function getUserSocialLists(userId) {
  const uid = String(userId || '').trim();
  if (!uid) return { following: [], followers: [], friends: [] };
  const followingIds = db.prepare('SELECT following_id, created_at FROM user_follows WHERE follower_id = ? ORDER BY created_at DESC').all(uid);
  const followerIds = db.prepare('SELECT follower_id, created_at FROM user_follows WHERE following_id = ? ORDER BY created_at DESC').all(uid);
  const followingSet = new Set(followingIds.map((r) => String(r.following_id)));
  const followerSet = new Set(followerIds.map((r) => String(r.follower_id)));

  const loadSafeUser = (id) => {
    const u = getUserById(id);
    if (!u) return { id: String(id), user_id: String(id), name: 'مستخدم ' + id, avatar: 'icons/default_avatar.jpg' };
    const { password, auth_token, ...safe } = u;
    return safe;
  };

  const following = followingIds.map((r) => ({ ...loadSafeUser(r.following_id), followed_at: r.created_at }));
  const followers = followerIds.map((r) => ({ ...loadSafeUser(r.follower_id), followed_at: r.created_at }));
  const friends = followingIds
    .filter((r) => followerSet.has(String(r.following_id)))
    .map((r) => ({ ...loadSafeUser(r.following_id), followed_at: r.created_at }));

  return {
    following,
    followers,
    friends,
    counts: {
      following: following.length,
      followers: followers.length,
      friends: friends.length,
    },
  };
}

function insertCreativeVideo({ video_id, user_id, title = '', category = 'لك', video_url, thumbnail_url = '', is_draft = 0 }) {
  const vid = String(video_id || ('vid_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7))).trim();
  const uid = String(user_id || '1001').trim();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO creative_videos (video_id, user_id, title, category, video_url, thumbnail_url, views_count, likes_count, is_draft, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?)
  `).run(vid, uid, String(title || ''), String(category || 'لك'), String(video_url || ''), String(thumbnail_url || ''), is_draft ? 1 : 0, now);
  return db.prepare('SELECT * FROM creative_videos WHERE video_id = ?').get(vid);
}

function getCreativeVideos({ limit = 20, offset = 0, category = '', q = '', draftsOnly = false, userId = '' } = {}) {
  const lim = Math.max(1, Math.min(50, Number(limit) || 20));
  const off = Math.max(0, Number(offset) || 0);
  const clauses = ['is_draft = ?'];
  const params = [draftsOnly ? 1 : 0];
  if (draftsOnly && userId) {
    clauses.push('user_id = ?');
    params.push(String(userId));
  }
  if (category && category !== 'لك' && category !== 'الكل') {
    clauses.push('category = ?');
    params.push(String(category));
  }
  if (q) {
    clauses.push('(LOWER(title) LIKE LOWER(?) OR LOWER(user_id) LIKE LOWER(?))');
    params.push(`%${q}%`, `%${q}%`);
  }
  const sql = `SELECT * FROM creative_videos WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`;
  return db.prepare(sql).all(...params, lim, off);
}

function incrementCreativeVideoView(videoId) {
  const vid = String(videoId || '').trim();
  if (!vid) return null;
  db.prepare('UPDATE creative_videos SET views_count = views_count + 1 WHERE video_id = ?').run(vid);
  return db.prepare('SELECT * FROM creative_videos WHERE video_id = ?').get(vid);
}

function incrementCreativeVideoLike(videoId) {
  const vid = String(videoId || '').trim();
  if (!vid) return null;
  db.prepare('UPDATE creative_videos SET likes_count = likes_count + 1 WHERE video_id = ?').run(vid);
  return db.prepare('SELECT * FROM creative_videos WHERE video_id = ?').get(vid);
}

function recordProfileVisit(profileUserId, visitorUserId, source = 'profile') {
  const pid = String(profileUserId || '').trim();
  const vid = String(visitorUserId || '').trim();
  if (!pid || !vid || pid === vid) return false;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO profile_visitors (profile_user_id, visitor_user_id, source, visited_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(profile_user_id, visitor_user_id) DO UPDATE SET
      source = excluded.source,
      visited_at = excluded.visited_at
  `).run(pid, vid, String(source || 'profile'), now);
  return true;
}

function getProfileVisitors(profileUserId) {
  const pid = String(profileUserId || '').trim();
  if (!pid) return [];
  const rows = db.prepare('SELECT visitor_user_id, source, visited_at FROM profile_visitors WHERE profile_user_id = ? ORDER BY visited_at DESC LIMIT 100').all(pid);
  return rows.map((r) => {
    const u = getUserById(r.visitor_user_id);
    if (!u) {
      return {
        id: String(r.visitor_user_id),
        user_id: String(r.visitor_user_id),
        name: 'مستخدم ' + r.visitor_user_id,
        avatar: 'icons/default_avatar.jpg',
        source: r.source || 'profile',
        visited_at: r.visited_at,
      };
    }
    const { password, auth_token, ...safe } = u;
    return {
      ...safe,
      source: r.source || 'profile',
      visited_at: r.visited_at,
    };
  });
}

function addUserBlock(myUid, targetUid) {
  const me = String(myUid);
  const target = String(targetUid);
  db.prepare('INSERT OR IGNORE INTO user_blocks (blocked_by_user_id, target_user_id, created_at) VALUES (?, ?, ?)').run(me, target, new Date().toISOString());
  return true;
}

function addUserReport(report) {
  db.prepare('INSERT INTO user_reports (id, target_user_id, reporter_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(String(report.id), String(report.target_user_id), String(report.reporter_id), String(report.reason), String(report.details || ''), String(report.created_at));
}

function getUserActiveRoom(userId) {
  const uid = String(userId || '').trim();
  if (!uid) return null;
  return db.prepare('SELECT * FROM room_members WHERE user_id = ? ORDER BY last_seen DESC LIMIT 1').get(uid) || null;
}

function logRoomActivity(userId, roomId, seatIndex = 0, action = '', details = '') {
  const uid = String(userId || '').trim();
  const rid = String(roomId || '').trim();
  const sIdx = Number(seatIndex || 0) || 0;
  const seatId = sIdx > 0 && rid ? `${rid}_seat_${sIdx}` : '';
  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO room_activity_logs (user_id, room_id, seat_id, seat_index, action, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(uid, rid, seatId, sIdx, String(action || ''), String(details || ''), nowIso);
  return { user_id: uid, room_id: rid, seat_id: seatId, seat_index: sIdx, action: String(action || ''), details: String(details || ''), time: nowIso };
}

function getRoomActivityLogs(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.room_id) { clauses.push('room_id = ?'); params.push(String(filters.room_id)); }
  if (filters.user_id) { clauses.push('user_id = ?'); params.push(String(filters.user_id)); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, Number(filters.limit || 50)));
  return db.prepare(`SELECT id, user_id, room_id, seat_id, seat_index, action, details, created_at AS time FROM room_activity_logs ${where} ORDER BY id DESC LIMIT ?`).all(...params, limit);
}

// --- Seat Invitations ---
function createSeatInvitation({ room_id, room_name = '', seat_index, inviter_id, inviter_name = '', target_user_id, target_user_name = '' }) {
  const rid = String(room_id || '').trim();
  const targetUid = String(target_user_id || '').trim();
  const inviterUid = String(inviter_id || '').trim();
  const sIdx = Number(seat_index || 0);
  const nowIso = new Date().toISOString();
  const id = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  db.prepare(`
    UPDATE seat_invitations
    SET status = 'superseded', updated_at = ?
    WHERE room_id = ? AND target_user_id = ? AND status = 'pending'
  `).run(nowIso, rid, targetUid);

  db.prepare(`
    INSERT INTO seat_invitations (id, room_id, room_name, seat_index, inviter_id, inviter_name, target_user_id, target_user_name, status, created_at, responded_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL, ?)
  `).run(id, rid, String(room_name || ''), sIdx, inviterUid, String(inviter_name || ''), targetUid, String(target_user_name || ''), nowIso, nowIso);

  return getSeatInvitationById(id);
}

function getSeatInvitationById(inviteId) {
  return db.prepare('SELECT * FROM seat_invitations WHERE id = ?').get(String(inviteId || '')) || null;
}

function getPendingSeatInvitationsForUser(userId, roomId = null) {
  const uid = String(userId || '').trim();
  if (!uid) return [];
  if (roomId) {
    return db.prepare(`
      SELECT * FROM seat_invitations
      WHERE target_user_id = ? AND room_id = ? AND status = 'pending'
      ORDER BY created_at DESC
    `).all(uid, String(roomId).trim());
  }
  return db.prepare(`
    SELECT * FROM seat_invitations
    WHERE target_user_id = ? AND status = 'pending'
    ORDER BY created_at DESC
  `).all(uid);
}

function respondToSeatInvitation(inviteId, userId, action) {
  const id = String(inviteId || '').trim();
  const uid = String(userId || '').trim();
  const normalized = action === 'accept' ? 'accepted' : (action === 'decline' ? 'declined' : '');
  if (!id || !uid || !normalized) return null;

  const existing = getSeatInvitationById(id);
  if (!existing || String(existing.target_user_id) !== uid) return null;
  if (existing.status !== 'pending') return existing;

  const nowIso = new Date().toISOString();
  db.prepare(`
    UPDATE seat_invitations
    SET status = ?, responded_at = ?, updated_at = ?
    WHERE id = ? AND target_user_id = ? AND status = 'pending'
  `).run(normalized, nowIso, nowIso, id, uid);

  return getSeatInvitationById(id);
}

// --- Role Invitations ---
function createRoleInvitation({ room_id, room_name = '', role, role_label = '', inviter_id, inviter_name = '', target_user_id, target_user_name = '' }) {
  const rid = String(room_id || '').trim();
  const targetUid = String(target_user_id || '').trim();
  const inviterUid = String(inviter_id || '').trim();
  const normRole = String(role || '').trim();
  const nowIso = new Date().toISOString();
  const id = `rinv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  db.prepare(`
    UPDATE role_invitations
    SET status = 'superseded', updated_at = ?
    WHERE room_id = ? AND target_user_id = ? AND status = 'pending'
  `).run(nowIso, rid, targetUid);

  db.prepare(`
    INSERT INTO role_invitations (id, room_id, room_name, role, role_label, inviter_id, inviter_name, target_user_id, target_user_name, status, created_at, responded_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL, ?)
  `).run(id, rid, String(room_name || ''), normRole, String(role_label || ''), inviterUid, String(inviter_name || ''), targetUid, String(target_user_name || ''), nowIso, nowIso);

  return getRoleInvitationById(id);
}

function getRoleInvitationById(inviteId) {
  return db.prepare('SELECT * FROM role_invitations WHERE id = ?').get(String(inviteId || '')) || null;
}

function getRoleInvitationsForUser(userId, includeAll = false) {
  const uid = String(userId || '').trim();
  if (!uid) return [];
  if (includeAll) {
    return db.prepare(`
      SELECT * FROM role_invitations
      WHERE target_user_id = ? AND status IN ('pending', 'accepted', 'declined')
      ORDER BY created_at DESC
      LIMIT 50
    `).all(uid);
  }
  return db.prepare(`
    SELECT * FROM role_invitations
    WHERE target_user_id = ? AND status = 'pending'
    ORDER BY created_at DESC
  `).all(uid);
}

function respondToRoleInvitation(inviteId, userId, action) {
  const id = String(inviteId || '').trim();
  const uid = String(userId || '').trim();
  const normalized = action === 'accept' ? 'accepted' : (action === 'decline' ? 'declined' : '');
  if (!id || !uid || !normalized) return null;

  const existing = getRoleInvitationById(id);
  if (!existing || String(existing.target_user_id) !== uid) return null;
  if (existing.status !== 'pending') return existing;

  const nowIso = new Date().toISOString();
  db.prepare(`
    UPDATE role_invitations
    SET status = ?, responded_at = ?, updated_at = ?
    WHERE id = ? AND target_user_id = ? AND status = 'pending'
  `).run(normalized, nowIso, nowIso, id, uid);

  return getRoleInvitationById(id);
}

function setRoomUserRole(roomId, userId, role, addedBy = '') {
  const rid = String(roomId || '').trim();
  const uid = String(userId || '').trim();
  const normRole = normalizeRoomRole(role);
  const adder = String(addedBy || '').trim();
  if (!rid || !uid) return null;
  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO room_roles (room_id, user_id, role, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(room_id, user_id) DO UPDATE SET
      role = excluded.role,
      updated_at = excluded.updated_at
  `).run(rid, uid, normRole, nowIso);
  try {
    if (adder) {
      db.prepare('UPDATE room_members SET role = ?, added_by = ? WHERE room_id = ? AND user_id = ?').run(normRole, adder, rid, uid);
    } else {
      db.prepare('UPDATE room_members SET role = ? WHERE room_id = ? AND user_id = ?').run(normRole, rid, uid);
    }
  } catch (e) {}
  return { room_id: rid, user_id: uid, role: normRole, added_by: adder, updated_at: nowIso };
}

function getRoomUserRole(roomId, userId) {
  const rid = String(roomId || '').trim();
  const uid = String(userId || '').trim();
  if (!rid || !uid) return null;
  const fromRoles = db.prepare('SELECT room_id, user_id, role, updated_at FROM room_roles WHERE room_id = ? AND user_id = ?').get(rid, uid);
  if (fromRoles) return fromRoles;
  const fromMembers = db.prepare('SELECT room_id, user_id, role FROM room_members WHERE room_id = ? AND user_id = ?').get(rid, uid);
  if (fromMembers && fromMembers.role) {
    return { room_id: rid, user_id: uid, role: normalizeRoomRole(fromMembers.role), updated_at: '' };
  }
  return null;
}

function getRoomRoles(roomId) {
  const rid = String(roomId || '').trim();
  if (!rid) return [];
  return db.prepare('SELECT room_id, user_id, role, updated_at FROM room_roles WHERE room_id = ?').all(rid);
}

function getInteractionNotificationsForUser(userId) {
  const uid = String(userId || '').trim();
  if (!uid) return [];
  const roleInvs = db.prepare(`
    SELECT id, 'role_invite' AS kind, room_id, room_name, role, role_label, inviter_id, inviter_name, target_user_id, target_user_name, status, created_at, responded_at
    FROM role_invitations
    WHERE target_user_id = ? AND status IN ('pending', 'accepted', 'declined')
    ORDER BY created_at DESC
    LIMIT 30
  `).all(uid);
  const seatInvs = db.prepare(`
    SELECT id, 'seat_invite' AS kind, room_id, room_name, seat_index, inviter_id, inviter_name, target_user_id, target_user_name, status, created_at, responded_at
    FROM seat_invitations
    WHERE target_user_id = ? AND status IN ('pending', 'accepted', 'declined')
    ORDER BY created_at DESC
    LIMIT 30
  `).all(uid);
  const roomMsgs = db.prepare(`
    SELECT id, 'room_message' AS kind, room_id, sender_id AS inviter_id, sender_name AS inviter_name, receiver_id AS target_user_id, content, msg_type, COALESCE(is_read, 0) AS is_read, created_at
    FROM messages
    WHERE receiver_id = ? AND room_id != '' AND msg_type NOT IN ('role_invite', 'member_invite')
    ORDER BY created_at DESC
    LIMIT 30
  `).all(uid);
  const followMsgs = db.prepare(`
    SELECT id, 'follow_request' AS kind, room_id, sender_id AS inviter_id, sender_name AS inviter_name, receiver_id AS target_user_id, content, msg_type, COALESCE(is_read, 0) AS is_read, created_at
    FROM messages
    WHERE receiver_id = ? AND msg_type = 'follow_request'
    ORDER BY created_at DESC
    LIMIT 30
  `).all(uid).map((m) => {
    const mutual = Boolean(
      db.prepare('SELECT id FROM user_follows WHERE follower_id = ? AND following_id = ?').get(uid, String(m.inviter_id || ''))
    );
    return { ...m, status: mutual ? 'accepted' : 'pending' };
  });
  const combined = [...roleInvs, ...seatInvs, ...followMsgs, ...roomMsgs].sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );
  return combined.slice(0, 50);
}

function recordBankLog({ from_user_id, to_user_id, diamonds = 0, coins = 0, room_id = '', gift_name = '' }) {
  const now = new Date().toISOString();
  const fromId = String(from_user_id || '').trim();
  const toId = String(to_user_id || '').trim();
  const dCount = Math.max(0, Math.floor(Number(diamonds) || 0));
  const cCount = Math.max(0, Math.floor(Number(coins) || 0));
  const rid = String(room_id || '').trim();
  const gName = String(gift_name || '').trim();
  const info = db.prepare(`
    INSERT INTO bank (from_user_id, to_user_id, diamonds, coins, room_id, gift_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(fromId, toId, dCount, cCount, rid, gName, now);
  return {
    id: Number(info.lastInsertRowid),
    from_user_id: fromId,
    to_user_id: toId,
    diamonds: dCount,
    coins: cCount,
    room_id: rid,
    gift_name: gName,
    created_at: now,
  };
}

function getBankLogs(limit = 100) {
  const lim = Math.max(1, Math.min(500, Number(limit) || 100));
  return db.prepare('SELECT id, from_user_id, to_user_id, diamonds, coins, room_id, gift_name, created_at FROM bank ORDER BY id DESC LIMIT ?').all(lim);
}

function recordWalletRecharge(userId, coins) {
  const now = new Date().toISOString();
  const uid = String(userId || '').trim();
  const c = Math.max(0, Math.floor(Number(coins) || 0));
  if (!uid || c <= 0) return null;
  const info = db.prepare('INSERT INTO wallet_recharges (user_id, coins, created_at) VALUES (?, ?, ?)').run(uid, c, now);
  return { id: Number(info.lastInsertRowid), user_id: uid, coins: c, created_at: now };
}

function recordDiamondExchange(userId, diamondsSpent, coinsReceived) {
  const now = new Date().toISOString();
  const uid = String(userId || '').trim();
  const d = Math.max(0, Math.floor(Number(diamondsSpent) || 0));
  const c = Math.max(0, Math.floor(Number(coinsReceived) || 0));
  if (!uid || d <= 0) return null;
  const info = db.prepare('INSERT INTO wallet_exchanges (user_id, diamonds_spent, coins_received, created_at) VALUES (?, ?, ?, ?)').run(uid, d, c, now);
  return { id: Number(info.lastInsertRowid), user_id: uid, diamonds_spent: d, coins_received: c, created_at: now };
}

function getConversionRates() {
  const defaults = {
    recharge_coins: 20000,
    recharge_diamonds: 20000,
    exchange_diamonds: 20000,
    exchange_coins: 6400,
  };
  try {
    const row = db.prepare("SELECT value FROM app_settings WHERE key = 'conversion_rates'").get();
    if (row && row.value) {
      const parsed = JSON.parse(row.value);
      return {
        recharge_coins: Math.max(1, Math.floor(Number(parsed.recharge_coins || defaults.recharge_coins))),
        recharge_diamonds: Math.max(1, Math.floor(Number(parsed.recharge_diamonds || defaults.recharge_diamonds))),
        exchange_diamonds: Math.max(1, Math.floor(Number(parsed.exchange_diamonds || defaults.exchange_diamonds))),
        exchange_coins: Math.max(1, Math.floor(Number(parsed.exchange_coins || defaults.exchange_coins))),
      };
    }
  } catch {}
  return defaults;
}

function setConversionRates(next = {}) {
  const cur = getConversionRates();
  const updated = {
    recharge_coins: Math.max(1, Math.floor(Number(next.recharge_coins ?? cur.recharge_coins))),
    recharge_diamonds: Math.max(1, Math.floor(Number(next.recharge_diamonds ?? cur.recharge_diamonds))),
    exchange_diamonds: Math.max(1, Math.floor(Number(next.exchange_diamonds ?? cur.exchange_diamonds))),
    exchange_coins: Math.max(1, Math.floor(Number(next.exchange_coins ?? cur.exchange_coins))),
  };
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES ('conversion_rates', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(JSON.stringify(updated), now);
  return updated;
}

function getOwnerWalletStats() {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const rechargedRow = db.prepare("SELECT COALESCE(SUM(coins), 0) AS total FROM wallet_recharges WHERE substr(created_at, 1, 10) = ?").get(todayPrefix);
  const todayGiftsRow = db.prepare("SELECT COALESCE(SUM(diamonds), 0) AS total FROM bank WHERE substr(created_at, 1, 10) = ?").get(todayPrefix);
  const todayExchangedRow = db.prepare("SELECT COALESCE(SUM(diamonds_spent), 0) AS total FROM wallet_exchanges WHERE substr(created_at, 1, 10) = ?").get(todayPrefix);
  const sentRow = db.prepare("SELECT COALESCE(SUM(diamonds), 0) AS diamonds_total, COALESCE(SUM(coins), 0) AS coins_total FROM bank").get();
  const exchangedRow = db.prepare("SELECT COALESCE(SUM(diamonds_spent), 0) AS diamonds_total, COALESCE(SUM(coins_received), 0) AS coins_total FROM wallet_exchanges").get();
  const totalSent = Number(sentRow ? sentRow.diamonds_total : 0);
  const totalCoinsInGifts = Number(sentRow ? sentRow.coins_total : 0);
  const totalExchanged = Number(exchangedRow ? exchangedRow.diamonds_total : 0);
  const totalCoinsFromExchange = Number(exchangedRow ? exchangedRow.coins_total : 0);
  const bankBalance = Math.max(0, totalSent - totalExchanged);
  const bankCoinsBalance = Math.max(0, totalCoinsInGifts - totalCoinsFromExchange);
  const bankProfitTotal = Math.max(0, totalExchanged - totalCoinsFromExchange);
  const rates = getConversionRates();
  return {
    today_recharged_coins: Number(rechargedRow ? rechargedRow.total : 0),
    today_diamonds_from_gifts: Number(todayGiftsRow ? todayGiftsRow.total : 0),
    today_diamonds_exchanged: Number(todayExchangedRow ? todayExchangedRow.total : 0),
    total_diamonds_sent: totalSent,
    total_diamonds_exchanged: totalExchanged,
    total_coins_from_exchange: totalCoinsFromExchange,
    bank_balance: bankBalance,
    bank_coins_balance: bankCoinsBalance,
    bank_profit_total: bankProfitTotal,
    conversion_rates: rates,
    last_10_gifts: getBankLogs(10),
    last_20_gifts: getBankLogs(20),
  };
}

function getAllEmojis() {
  return db.prepare(
    'SELECT * FROM emojis ORDER BY id_person ASC, is_parent DESC, id_move ASC, id ASC'
  ).all();
}

function getEmojiCharacters(onlyActive = true) {
  if (onlyActive) {
    return db.prepare(
      'SELECT * FROM emojis WHERE is_parent = 1 AND active = 1 AND published = 1 ORDER BY id_person ASC, id ASC'
    ).all();
  }
  return db.prepare(
    'SELECT * FROM emojis WHERE is_parent = 1 ORDER BY id_person ASC, id ASC'
  ).all();
}

function getEmojiParentBySlug(slugPerson) {
  return db.prepare(
    'SELECT * FROM emojis WHERE is_parent = 1 AND slug_person = ? LIMIT 1'
  ).get(String(slugPerson || '').trim());
}

function getEmojiMovesByPerson(slugPerson, qimma) {
  const slug = String(slugPerson || '').trim();
  const q = Number(qimma);
  if (Number.isFinite(q)) {
    return db.prepare(
      'SELECT * FROM emojis WHERE is_parent = 0 AND slug_person = ? AND active = 1 AND published = 1 AND qimma_from <= ? AND qimma_to >= ? ORDER BY id_move ASC, id ASC'
    ).all(slug, q, q);
  }
  return db.prepare(
    'SELECT * FROM emojis WHERE is_parent = 0 AND slug_person = ? AND active = 1 AND published = 1 ORDER BY id_move ASC, id ASC'
  ).all(slug);
}

function normalizeEmojiMicSize(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(32, Math.min(800, Math.round(n)));
}

function updateEmojiRow(id, fields) {
  const existing = db.prepare('SELECT * FROM emojis WHERE id = ?').get(Number(id));
  if (!existing) return null;
  const qFrom = fields.qimma_from !== undefined ? Number(fields.qimma_from) : existing.qimma_from;
  const qTo = fields.qimma_to !== undefined ? Number(fields.qimma_to) : existing.qimma_to;
  const active = fields.active !== undefined ? (Number(fields.active) ? 1 : 0) : existing.active;
  const published = fields.published !== undefined ? (Number(fields.published) ? 1 : 0) : existing.published;
  const nameAr = fields.name_ar !== undefined ? String(fields.name_ar) : existing.name_ar;
  const slugPerson = fields.slug_person !== undefined ? String(fields.slug_person).trim() : existing.slug_person;
  const slugMove = fields.slug_move !== undefined ? String(fields.slug_move).trim() : existing.slug_move;
  const filePath = fields.file_path !== undefined ? String(fields.file_path).trim() : existing.file_path;
  const micSize = fields.mic_size !== undefined ? normalizeEmojiMicSize(fields.mic_size) : (existing.mic_size ?? null);
  db.prepare(
    'UPDATE emojis SET qimma_from = ?, qimma_to = ?, active = ?, published = ?, name_ar = ?, slug_person = ?, slug_move = ?, file_path = ?, mic_size = ? WHERE id = ?'
  ).run(qFrom, qTo, active, published, nameAr, slugPerson, slugMove, filePath, micSize, Number(id));
  return db.prepare('SELECT * FROM emojis WHERE id = ?').get(Number(id));
}

function insertEmojiRow(fields) {
  const isParent = fields.is_parent ? 1 : 0;
  let idPerson = Number(fields.id_person || 0);
  if (!idPerson) {
    const maxRow = db.prepare('SELECT COALESCE(MAX(id_person), 0) AS mx FROM emojis').get();
    idPerson = Number(maxRow?.mx || 0) + 1;
  }
  const slugPerson = String(fields.slug_person || '').trim().toLowerCase().replace(/\s+/g, '_');
  const slugMove = isParent ? '' : String(fields.slug_move || '').trim().toLowerCase().replace(/\s+/g, '_');
  let idMove = isParent ? 0 : Number(fields.id_move || 0);
  if (!isParent && !idMove) {
    const maxMove = db.prepare('SELECT COALESCE(MAX(id_move), 0) AS mx FROM emojis WHERE slug_person = ?').get(slugPerson);
    idMove = Number(maxMove?.mx || 0) + 1;
  }
  const nameAr = String(fields.name_ar || slugMove || slugPerson);
  const defaultPath = isParent ? `emojis/${slugPerson}/thumb.png` : `emojis/${slugPerson}/${slugMove}.json`;
  const filePath = String(fields.file_path || defaultPath).replace(/\\/g, '/').trim();
  const qFrom = fields.qimma_from !== undefined ? Number(fields.qimma_from) : 1;
  const qTo = fields.qimma_to !== undefined ? Number(fields.qimma_to) : 15;
  const active = fields.active !== undefined ? (Number(fields.active) ? 1 : 0) : 1;
  const published = fields.published !== undefined ? (Number(fields.published) ? 1 : 0) : 1;
  const micSize = isParent ? normalizeEmojiMicSize(fields.mic_size) : null;
  const info = db.prepare(
    'INSERT INTO emojis (id_person, slug_person, id_move, slug_move, name_ar, file_path, qimma_from, qimma_to, active, published, is_parent, mic_size) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(idPerson, slugPerson, idMove, slugMove, nameAr, filePath, qFrom, qTo, active, published, isParent, micSize);
  return db.prepare('SELECT * FROM emojis WHERE id = ?').get(info.lastInsertRowid);
}

function deleteEmojiRow(id) {
  return db.prepare('DELETE FROM emojis WHERE id = ?').run(Number(id)).changes > 0;
}

function getEmojiMicSize() {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'emoji_mic_size'").get();
  const n = row ? Number(row.value) : 64;
  return Number.isFinite(n) && n >= 32 && n <= 800 ? n : 64;
}

function setEmojiMicSize(sizePx) {
  const n = Math.max(32, Math.min(800, Math.round(Number(sizePx) || 64)));
  const now = new Date().toISOString();
  db.prepare(
    "INSERT INTO app_settings (key, value, updated_at) VALUES ('emoji_mic_size', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
  ).run(String(n), now);
  return n;
}

const ALLOWED_MIC_COUNTS = [1, 2, 6, 8, 9, 10, 12, 15, 17, 20, 24, 30];

function getRoomLevelSettings() {
  return db.prepare('SELECT * FROM room_level_settings ORDER BY room_level ASC').all();
}

function getRoomLevels() {
  try {
    return db.prepare('SELECT * FROM room_levels ORDER BY level_num ASC').all();
  } catch {
    return [];
  }
}

function getRoomLevelByNum(levelNum) {
  const n = Math.max(1, Math.min(15, Math.floor(Number(String(levelNum || '1').replace(/[^0-9]/g, '')) || 1)));
  try {
    return db.prepare('SELECT * FROM room_levels WHERE level_num = ?').get(n) || null;
  } catch {
    return null;
  }
}

function getRoomLevelSetting(level) {
  const lvl = Math.max(1, Math.min(16, Math.floor(Number(level) || 1)));
  return db.prepare('SELECT * FROM room_level_settings WHERE room_level = ?').get(lvl) || {
    room_level: lvl,
    mic_count: 8,
    camera_count: 2,
    seat_count: 8,
  };
}

function upsertRoomLevelSetting(level, micCount, cameraCount, seatCount) {
  const lvl = Math.max(1, Math.min(16, Math.floor(Number(level) || 1)));
  let mc = Number(micCount || 8);
  if (!ALLOWED_MIC_COUNTS.includes(mc)) {
    mc = ALLOWED_MIC_COUNTS.reduce((prev, curr) => (Math.abs(curr - mc) < Math.abs(prev - mc) ? curr : prev), 8);
  }
  const cc = Math.max(0, Math.floor(Number(cameraCount ?? 2)));
  const sc = mc; // seat_count matches mic_count
  db.prepare(
    'INSERT INTO room_level_settings (room_level, mic_count, camera_count, seat_count) VALUES (?, ?, ?, ?) ON CONFLICT(room_level) DO UPDATE SET mic_count = excluded.mic_count, camera_count = excluded.camera_count, seat_count = excluded.seat_count'
  ).run(lvl, mc, cc, sc);
  return getRoomLevelSetting(lvl);
}

function getRoomBackgrounds(maxLevel) {
  if (maxLevel !== undefined && maxLevel !== null && Number.isFinite(Number(maxLevel))) {
    return db.prepare('SELECT * FROM room_backgrounds WHERE unlock_level <= ? ORDER BY unlock_level ASC, id ASC').all(Number(maxLevel));
  }
  return db.prepare('SELECT * FROM room_backgrounds ORDER BY unlock_level ASC, id ASC').all();
}

function insertRoomBackground(name, fileName, unlockLevel) {
  const now = new Date().toISOString();
  const lvl = Math.max(1, Math.min(100, Math.floor(Number(unlockLevel) || 1)));
  const info = db.prepare(
    'INSERT INTO room_backgrounds (background_name, file_name, unlock_level, created_at) VALUES (?, ?, ?, ?)'
  ).run(String(name || fileName), String(fileName), lvl, now);
  return db.prepare('SELECT * FROM room_backgrounds WHERE id = ?').get(info.lastInsertRowid);
}

function updateRoomBackground(id, fields) {
  const existing = db.prepare('SELECT * FROM room_backgrounds WHERE id = ?').get(Number(id));
  if (!existing) return null;
  const name = fields.background_name !== undefined ? String(fields.background_name) : existing.background_name;
  const fn = fields.file_name !== undefined ? String(fields.file_name) : existing.file_name;
  const lvl = fields.unlock_level !== undefined ? Math.max(1, Math.min(100, Math.floor(Number(fields.unlock_level) || 1))) : existing.unlock_level;
  db.prepare('UPDATE room_backgrounds SET background_name = ?, file_name = ?, unlock_level = ? WHERE id = ?').run(name, fn, lvl, Number(id));
  return db.prepare('SELECT * FROM room_backgrounds WHERE id = ?').get(Number(id));
}

function deleteRoomBackground(id) {
  return db.prepare('DELETE FROM room_backgrounds WHERE id = ?').run(Number(id)).changes > 0;
}

// ==================== 4-Table Content System: reels, posts, lives, ads ====================

function insertReel({ reel_id, user_id, video_url, thumbnail_url = '', is_draft = 0, title = '', source = 'من عندنا', country_code = 'EG', category = 'general', ai_caption = '' }) {
  const rid = String(reel_id || ('reel_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7))).trim();
  const uid = String(user_id || '1001').trim();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO reels (reel_id, user_id, video_url, thumbnail_url, views_count, likes_count, created_at, is_draft, title, source, country_code, category, ai_caption, is_blocked)
    VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, 0)
  `).run(
    rid,
    uid,
    String(video_url || ''),
    String(thumbnail_url || ''),
    now,
    is_draft ? 1 : 0,
    String(title || ''),
    String(source || 'من عندنا'),
    String(country_code || 'EG').toUpperCase(),
    String(category || 'general'),
    String(ai_caption || '')
  );
  return db.prepare('SELECT * FROM reels WHERE reel_id = ?').get(rid);
}

function getReelById(reelId) {
  return db.prepare('SELECT * FROM reels WHERE reel_id = ?').get(String(reelId || '').trim()) || null;
}

function getReels({ limit = 30, offset = 0, userId = '', draftsOnly = false, source = '', includeBlocked = false } = {}) {
  const lim = Math.max(1, Math.min(200, Number(limit) || 30));
  const off = Math.max(0, Number(offset) || 0);
  const clauses = ['is_draft = ?'];
  const params = [draftsOnly ? 1 : 0];
  if (!includeBlocked) {
    clauses.push('(is_blocked IS NULL OR is_blocked = 0)');
  }
  if (userId) {
    clauses.push('user_id = ?');
    params.push(String(userId).trim());
  }
  if (source) {
    clauses.push('source = ?');
    params.push(String(source).trim());
  }
  return db.prepare(`SELECT * FROM reels WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, lim, off);
}

function blockReel(reelId, blocked = true) {
  const rid = String(reelId || '').trim();
  if (!rid) return null;
  db.prepare('UPDATE reels SET is_blocked = ? WHERE reel_id = ?').run(blocked ? 1 : 0, rid);
  return getReelById(rid);
}

function updateReelAiCaption(reelId, aiCaption) {
  const rid = String(reelId || '').trim();
  if (!rid) return null;
  db.prepare('UPDATE reels SET ai_caption = ? WHERE reel_id = ?').run(String(aiCaption || ''), rid);
  return getReelById(rid);
}

function incrementReelView(reelId) {
  const rid = String(reelId || '').trim();
  if (!rid) return null;
  db.prepare('UPDATE reels SET views_count = views_count + 1 WHERE reel_id = ?').run(rid);
  return getReelById(rid);
}

function incrementReelLike(reelId) {
  const rid = String(reelId || '').trim();
  if (!rid) return null;
  db.prepare('UPDATE reels SET likes_count = likes_count + 1 WHERE reel_id = ?').run(rid);
  return getReelById(rid);
}

function deleteReel(reelId, userId = '') {
  const rid = String(reelId || '').trim();
  if (!rid) return null;
  const existing = getReelById(rid);
  if (!existing) return null;
  if (userId && String(existing.user_id) !== String(userId)) return false;
  db.prepare('DELETE FROM reels WHERE reel_id = ?').run(rid);
  db.prepare("DELETE FROM media_comments WHERE target_type = 'reel' AND target_id = ?").run(rid);
  return existing;
}

function insertPost({ post_id, user_id, image_url = '', video_url = '', caption = '', is_draft = 0 }) {
  const pid = String(post_id || ('post_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7))).trim();
  const uid = String(user_id || '1001').trim();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO posts (post_id, user_id, image_url, video_url, caption, likes_count, comments_count, created_at, is_draft)
    VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)
  `).run(pid, uid, String(image_url || ''), String(video_url || ''), String(caption || ''), now, is_draft ? 1 : 0);
  return db.prepare('SELECT * FROM posts WHERE post_id = ?').get(pid);
}

function getPostById(postId) {
  return db.prepare('SELECT * FROM posts WHERE post_id = ?').get(String(postId || '').trim()) || null;
}

function getPosts({ limit = 30, offset = 0, userId = '', draftsOnly = false } = {}) {
  const lim = Math.max(1, Math.min(100, Number(limit) || 30));
  const off = Math.max(0, Number(offset) || 0);
  const clauses = ['is_draft = ?'];
  const params = [draftsOnly ? 1 : 0];
  if (userId) {
    clauses.push('user_id = ?');
    params.push(String(userId).trim());
  }
  return db.prepare(`SELECT * FROM posts WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, lim, off);
}

function incrementPostLike(postId) {
  const pid = String(postId || '').trim();
  if (!pid) return null;
  db.prepare('UPDATE posts SET likes_count = likes_count + 1 WHERE post_id = ?').run(pid);
  return getPostById(pid);
}

function deletePost(postId, userId = '') {
  const pid = String(postId || '').trim();
  if (!pid) return null;
  const existing = getPostById(pid);
  if (!existing) return null;
  if (userId && String(existing.user_id) !== String(userId)) return false;
  db.prepare('DELETE FROM posts WHERE post_id = ?').run(pid);
  db.prepare("DELETE FROM media_comments WHERE target_type = 'post' AND target_id = ?").run(pid);
  return existing;
}

function startLive({ live_id, user_id, title = '', thumbnail_url = '', room_id = '', viewers_count = 1 }) {
  const lid = String(live_id || ('live_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7))).trim();
  const uid = String(user_id || '1001').trim();
  const now = new Date().toISOString();
  // End previous active lives for same user so each user has one active live
  db.prepare('UPDATE lives SET is_live = 0 WHERE user_id = ? AND is_live = 1').run(uid);
  db.prepare(`
    INSERT INTO lives (live_id, user_id, title, viewers_count, is_live, started_at, thumbnail_url, room_id)
    VALUES (?, ?, ?, ?, 1, ?, ?, ?)
  `).run(lid, uid, String(title || 'بث مباشر LIVE STAR'), Math.max(0, Number(viewers_count) || 0), now, String(thumbnail_url || ''), String(room_id || ''));
  return db.prepare('SELECT * FROM lives WHERE live_id = ?').get(lid);
}

function endLive(liveId, userId = '') {
  const lid = String(liveId || '').trim();
  if (!lid) return null;
  if (userId) {
    db.prepare('UPDATE lives SET is_live = 0 WHERE live_id = ? AND user_id = ?').run(lid, String(userId).trim());
  } else {
    db.prepare('UPDATE lives SET is_live = 0 WHERE live_id = ?').run(lid);
  }
  return db.prepare('SELECT * FROM lives WHERE live_id = ?').get(lid) || null;
}

function getLiveById(liveId) {
  return db.prepare('SELECT * FROM lives WHERE live_id = ?').get(String(liveId || '').trim()) || null;
}

function getActiveLives({ limit = 50, includeBlocked = false } = {}) {
  const lim = Math.max(1, Math.min(100, Number(limit) || 50));
  const blockClause = includeBlocked ? '' : 'AND (is_blocked IS NULL OR is_blocked = 0)';
  return db.prepare(`SELECT * FROM lives WHERE is_live = 1 ${blockClause} ORDER BY viewers_count DESC, likes_count DESC, started_at DESC LIMIT ?`).all(lim);
}

function incrementLiveLike(liveId) {
  const lid = String(liveId || '').trim();
  if (!lid) return null;
  db.prepare('UPDATE lives SET likes_count = COALESCE(likes_count, 0) + 1 WHERE live_id = ?').run(lid);
  return getLiveById(lid);
}

function blockLive(liveId, blocked = true) {
  const lid = String(liveId || '').trim();
  if (!lid) return null;
  db.prepare('UPDATE lives SET is_blocked = ?, is_live = ? WHERE live_id = ?').run(blocked ? 1 : 0, blocked ? 0 : 1, lid);
  return getLiveById(lid);
}

function getUserEndedLives(userId, { limit = 50 } = {}) {
  const uid = String(userId || '').trim();
  const lim = Math.max(1, Math.min(100, Number(limit) || 50));
  return db.prepare('SELECT * FROM lives WHERE user_id = ? AND is_live = 0 ORDER BY started_at DESC LIMIT ?').all(uid, lim);
}

function updateLiveViewers(liveId, delta = 1) {
  const lid = String(liveId || '').trim();
  if (!lid) return null;
  db.prepare('UPDATE lives SET viewers_count = MAX(0, viewers_count + ?) WHERE live_id = ?').run(Number(delta) || 0, lid);
  return getLiveById(lid);
}

function insertAd({ ad_id, user_id, video_url, budget = 0, target = '', is_active = 1, title = '', thumbnail_url = '', source = 'إعلان خاص بنا', category = 'general' }) {
  const aid = String(ad_id || ('ad_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7))).trim();
  const uid = String(user_id || '1001').trim();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO ads (ad_id, user_id, video_url, budget, target, is_active, title, thumbnail_url, created_at, source, views_count, likes_count, category, is_blocked)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 0)
  `).run(
    aid,
    uid,
    String(video_url || ''),
    Number(budget) || 0,
    String(target || ''),
    is_active ? 1 : 0,
    String(title || ''),
    String(thumbnail_url || ''),
    now,
    String(source || 'إعلان خاص بنا'),
    String(category || 'general')
  );
  return db.prepare('SELECT * FROM ads WHERE ad_id = ?').get(aid);
}

function getAdById(adId) {
  return db.prepare('SELECT * FROM ads WHERE ad_id = ?').get(String(adId || '').trim()) || null;
}

function getActiveAds({ limit = 20, source = '', includeBlocked = false } = {}) {
  const lim = Math.max(1, Math.min(100, Number(limit) || 20));
  const clauses = ['is_active = 1'];
  const params = [];
  if (!includeBlocked) clauses.push('(is_blocked IS NULL OR is_blocked = 0)');
  if (source) {
    clauses.push('source = ?');
    params.push(String(source).trim());
  }
  return db.prepare(`SELECT * FROM ads WHERE ${clauses.join(' AND ')} ORDER BY budget DESC, created_at DESC LIMIT ?`).all(...params, lim);
}

function incrementAdView(adId) {
  const aid = String(adId || '').trim();
  if (!aid) return null;
  db.prepare('UPDATE ads SET views_count = COALESCE(views_count, 0) + 1 WHERE ad_id = ?').run(aid);
  return getAdById(aid);
}

function incrementAdLike(adId) {
  const aid = String(adId || '').trim();
  if (!aid) return null;
  db.prepare('UPDATE ads SET likes_count = COALESCE(likes_count, 0) + 1 WHERE ad_id = ?').run(aid);
  return getAdById(aid);
}

function blockAd(adId, blocked = true) {
  const aid = String(adId || '').trim();
  if (!aid) return null;
  db.prepare('UPDATE ads SET is_blocked = ?, is_active = ? WHERE ad_id = ?').run(blocked ? 1 : 0, blocked ? 0 : 1, aid);
  return getAdById(aid);
}

function addMediaComment({ target_type, target_id, user_id, text }) {
  const tType = String(target_type || '').trim();
  const tId = String(target_id || '').trim();
  const uid = String(user_id || '1001').trim();
  const body = String(text || '').trim();
  if (!tType || !tId || !body) return null;
  const cid = 'cmt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO media_comments (comment_id, target_type, target_id, user_id, text, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(cid, tType, tId, uid, body, now);
  if (tType === 'post') {
    db.prepare('UPDATE posts SET comments_count = comments_count + 1 WHERE post_id = ?').run(tId);
  }
  return db.prepare('SELECT * FROM media_comments WHERE comment_id = ?').get(cid);
}

function getMediaComments(targetType, targetId) {
  const rows = db.prepare('SELECT * FROM media_comments WHERE target_type = ? AND target_id = ? ORDER BY created_at DESC LIMIT 100').all(
    String(targetType || '').trim(),
    String(targetId || '').trim()
  );
  return rows.map((c) => {
    const u = getUserById(c.user_id);
    return {
      ...c,
      user_name: (u && u.name) || ('مستخدم ' + c.user_id),
      user_avatar: (u && u.avatar) || 'icons/default_avatar.jpg',
    };
  });
}

function getUserFollowCounts(userId) {
  const uid = String(userId || '').trim();
  const followersRow = db.prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?').get(uid);
  const followingRow = db.prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE follower_id = ?').get(uid);
  return {
    followers_count: Number((followersRow && followersRow.cnt) || 0),
    following_count: Number((followingRow && followingRow.cnt) || 0),
  };
}

function getFullUserProfile(targetUserId, viewerUserId = '') {
  const uid = String(targetUserId || '').trim();
  const vid = String(viewerUserId || '').trim();
  const user = getUserById(uid);
  if (!user) return null;
  const counts = getUserFollowCounts(uid);
  const isOwner = Boolean(vid && vid === uid);
  const isFollowing = vid && !isOwner
    ? Boolean(db.prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?').get(vid, uid))
    : false;

  const userPosts = getPosts({ userId: uid, draftsOnly: false, limit: 100 });
  const userReels = getReels({ userId: uid, draftsOnly: false, limit: 100 });
  const userLives = getUserEndedLives(uid, { limit: 100 });
  const drafts = isOwner
    ? {
        posts: getPosts({ userId: uid, draftsOnly: true, limit: 50 }),
        reels: getReels({ userId: uid, draftsOnly: true, limit: 50 }),
      }
    : { posts: [], reels: [] };

  return {
    user: {
      id: String(user.id),
      name: user.name || ('مستخدم ' + user.id),
      avatar: user.avatar || 'icons/default_avatar.jpg',
      bio: user.bio || '',
      country_code: user.country_code || 'EG',
      country_flag: user.country_flag || '',
      followers_count: counts.followers_count,
      following_count: counts.following_count,
    },
    is_owner: isOwner,
    is_following: isFollowing,
    posts: userPosts,
    reels: userReels,
    lives: userLives,
    drafts,
  };
}

const DEFAULT_GEMINI_CONFIG = {
  feed_mode: 'both', // 'private_only' | 'online_only' | 'both'
  forbidden_rules: 'امسح أي فيديو أو إعلان أو لايف فيه كلام وحش، شتيمة، إيحاءات، عنف، أو صورة غير لائقة.',
  boost_rules: 'ارفع الفيديوهات ذات المشاهدات والإعجابات العالية، والتي تناسب بلد المستخدم وذوقه، وارفع اللايفات الأعلى مشاهدة.',
  demote_rules: 'نزل المحتوى المكرر أو الضعيف تفاعلياً أو غير المناسب لبلد المستخدم.',
  ad_targeting_rules: 'اختار الإعلان حسب ذوق المستخدم (أكل لمحبين الأكل، لبس لمحبين الموضة، ألعاب وتطبيقات لمحبين التقنية) وحطه بين الريلز.',
  ad_interval: 3,
  daily_trending_hour: 7,
  last_trending_sync: '',
  last_ads_sync: '',
  api_key: '',
};

function getGeminiConfig() {
  try {
    const row = db.prepare("SELECT value FROM app_settings WHERE key = 'gemini_config'").get();
    if (!row || !row.value) return { ...DEFAULT_GEMINI_CONFIG };
    const parsed = JSON.parse(row.value);
    return { ...DEFAULT_GEMINI_CONFIG, ...(parsed || {}) };
  } catch {
    return { ...DEFAULT_GEMINI_CONFIG };
  }
}

function saveGeminiConfig(patch = {}) {
  const current = getGeminiConfig();
  const next = { ...current, ...(patch || {}) };
  if (!['private_only', 'online_only', 'both'].includes(next.feed_mode)) {
    next.feed_mode = current.feed_mode || 'both';
  }
  next.ad_interval = Math.max(1, Math.min(20, Number(next.ad_interval) || 3));
  next.daily_trending_hour = Math.max(0, Math.min(23, Number(next.daily_trending_hour) || 7));
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES ('gemini_config', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(JSON.stringify(next), now);
  return next;
}

function getUserTasteProfile(userId) {
  const uid = String(userId || '').trim();
  if (!uid) return { user_id: '', liked_categories: {}, watched_categories: {}, preferred_countries: {}, taste_summary: '' };
  const row = db.prepare('SELECT * FROM gemini_user_tastes WHERE user_id = ?').get(uid);
  if (!row) {
    return { user_id: uid, liked_categories: {}, watched_categories: {}, preferred_countries: {}, taste_summary: '' };
  }
  const safeParse = (s) => {
    try { return JSON.parse(s || '{}'); } catch { return {}; }
  };
  return {
    user_id: uid,
    liked_categories: safeParse(row.liked_categories),
    watched_categories: safeParse(row.watched_categories),
    preferred_countries: safeParse(row.preferred_countries),
    taste_summary: row.taste_summary || '',
    updated_at: row.updated_at || '',
  };
}

function recordUserTasteInteraction(userId, { type = 'view', category = 'general', country_code = '' } = {}) {
  const uid = String(userId || '').trim();
  if (!uid) return null;
  const profile = getUserTasteProfile(uid);
  const cat = String(category || 'general').trim().toLowerCase() || 'general';
  const cc = String(country_code || '').trim().toUpperCase();
  if (type === 'like') {
    profile.liked_categories[cat] = (Number(profile.liked_categories[cat]) || 0) + 1;
  } else {
    profile.watched_categories[cat] = (Number(profile.watched_categories[cat]) || 0) + 1;
  }
  if (cc) {
    profile.preferred_countries[cc] = (Number(profile.preferred_countries[cc]) || 0) + (type === 'like' ? 2 : 1);
  }
  const topCats = Object.entries(profile.liked_categories)
    .concat(Object.entries(profile.watched_categories))
    .reduce((acc, [k, v]) => { acc[k] = (acc[k] || 0) + Number(v || 0); return acc; }, {});
  const sorted = Object.entries(topCats).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
  const summary = sorted.length ? `يفضل: ${sorted.join('، ')}` : '';
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO gemini_user_tastes (user_id, liked_categories, watched_categories, preferred_countries, taste_summary, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      liked_categories = excluded.liked_categories,
      watched_categories = excluded.watched_categories,
      preferred_countries = excluded.preferred_countries,
      taste_summary = excluded.taste_summary,
      updated_at = excluded.updated_at
  `).run(
    uid,
    JSON.stringify(profile.liked_categories),
    JSON.stringify(profile.watched_categories),
    JSON.stringify(profile.preferred_countries),
    summary,
    now
  );
  return getUserTasteProfile(uid);
}

function addGeminiLog(actionType, summary = '', userId = '') {
  const now = new Date().toISOString();
  db.prepare('INSERT INTO gemini_logs (action_type, user_id, summary, created_at) VALUES (?, ?, ?, ?)').run(
    String(actionType || 'info'),
    String(userId || ''),
    String(summary || ''),
    now
  );
}

function getGeminiLogs(limit = 50) {
  const lim = Math.max(1, Math.min(200, Number(limit) || 50));
  return db.prepare('SELECT * FROM gemini_logs ORDER BY id DESC LIMIT ?').all(lim);
}

module.exports = {
  DB_PATH,
  db,
  seedFromDataJsonIfEmpty,
  syncCollectionsToDb,
  getRooms,
  getRoomById,
  searchRooms,
  upsertRoom,
  deleteRoom,
  getFamilies,
  getFamilyById,
  upsertFamily,
  deleteFamily,
  getUsers,
  getUserById,
  upsertUser,
  deleteUser,
  setUserActiveSession,
  getUserActiveSession,
  claimUserSessionInstance,
  verifyUserSession,
  clearUserActiveSession,
  getMessages,
  getMessageById,
  insertMessage,
  updateMessage,
  deleteMessage,
  getUnreadMessagesCount,
  markMessagesAsRead,
  getRoomMembersCount,
  getRoomMembers,
  getAllRoomMembers,
  joinRoomMember,
  heartbeatRoomMember,
  touchRoomMemberActivity,
  updateRoomMemberSeat,
  updateRoomMemberAvatar,
  leaveRoomMember,
  getUserActiveRoom,
  logRoomActivity,
  getRoomActivityLogs,
  cleanupStaleRoomMembers,
  demoteInactiveSeatedMembers,
  getFamilyMemberRole,
  getFamilyMembersList,
  upsertFamilyMember,
  removeFamilyMember,
  createFamilyRequest,
  getFamilyRequests,
  respondFamilyRequest,
  getUserRelationStatus,
  getUserSocialLists,
  recordProfileVisit,
  getProfileVisitors,
  insertCreativeVideo,
  getCreativeVideos,
  incrementCreativeVideoView,
  incrementCreativeVideoLike,
  setUserNote,
  toggleUserFavorite,
  setUserFollow,
  addUserBlock,
  addUserReport,
  createSeatInvitation,
  getSeatInvitationById,
  getPendingSeatInvitationsForUser,
  respondToSeatInvitation,
  createRoleInvitation,
  getRoleInvitationById,
  getRoleInvitationsForUser,
  respondToRoleInvitation,
  setRoomUserRole,
  getRoomUserRole,
  getRoomRoles,
  getInteractionNotificationsForUser,
  recordBankLog,
  getBankLogs,
  recordWalletRecharge,
  recordDiamondExchange,
  getConversionRates,
  setConversionRates,
  getOwnerWalletStats,
  getAllEmojis,
  getEmojiCharacters,
  getEmojiParentBySlug,
  getEmojiMovesByPerson,
  updateEmojiRow,
  insertEmojiRow,
  deleteEmojiRow,
  getEmojiMicSize,
  setEmojiMicSize,
  ALLOWED_MIC_COUNTS,
  getRoomLevelSettings,
  getRoomLevels,
  getRoomLevelByNum,
  getRoomLevelSetting,
  upsertRoomLevelSetting,
  getRoomBackgrounds,
  insertRoomBackground,
  updateRoomBackground,
  deleteRoomBackground,
  insertReel,
  getReelById,
  getReels,
  incrementReelView,
  incrementReelLike,
  blockReel,
  updateReelAiCaption,
  deleteReel,
  insertPost,
  getPostById,
  getPosts,
  incrementPostLike,
  deletePost,
  startLive,
  endLive,
  getLiveById,
  getActiveLives,
  incrementLiveLike,
  blockLive,
  getUserEndedLives,
  updateLiveViewers,
  insertAd,
  getAdById,
  getActiveAds,
  incrementAdView,
  incrementAdLike,
  blockAd,
  addMediaComment,
  getMediaComments,
  getUserFollowCounts,
  getFullUserProfile,
  getGeminiConfig,
  saveGeminiConfig,
  getUserTasteProfile,
  recordUserTasteInteraction,
  addGeminiLog,
  getGeminiLogs,
};
