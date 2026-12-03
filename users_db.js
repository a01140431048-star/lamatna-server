/**
 * users_db.js - Users CRUD & active session management backed by SQLite.
 */
module.exports = function createUsersDb(db, parseRowData) {
  function getUsers() {
    const rows = db.prepare('SELECT data FROM users ORDER BY created_at ASC').all();
    return rows.map(parseRowData).filter(Boolean);
  }

  function getUserById(id) {
    const row = db.prepare('SELECT data FROM users WHERE id = ?').get(String(id));
    return parseRowData(row);
  }

  function upsertUser(user) {
    const now = new Date().toISOString();
    const id = String(user.id || user.user_id);
    const peakLevel = Math.max(0, Math.min(16, Number(user.peak_level ?? user.vip_level ?? user.vip ?? 0) || 0));
    const myRoomId = String(user.my_room_id || user.private_room_id || '');
    const activeSessionToken = String(user.active_session_token || user.auth_token || '');
    const sessionUpdatedAt = String(user.session_updated_at || '');
    const profileCompleted = (user.profile_completed === 0 || user.profile_completed === false || user.profile_completed === '0') ? 0 : 1;
    const resolvedAvatar = (!user.avatar && profileCompleted === 0) ? 'icons/default_new_avatar.png' : String(user.avatar || '');
    const full = {
      ...user,
      id,
      avatar: resolvedAvatar,
      my_room_id: myRoomId,
      active_session_token: activeSessionToken,
      session_updated_at: sessionUpdatedAt,
      profile_completed: profileCompleted,
      peak_level: peakLevel,
      vip_level: peakLevel,
      vip: peakLevel,
      version: Number(user.version || 1),
      updated_at: user.updated_at || now,
      created_at: user.created_at || now
    };
    db.prepare(`
      INSERT INTO users (id, name, avatar, bio, dob, gender, country_code, coins, peak_level, my_room_id, active_session_token, session_updated_at, profile_completed, created_at, updated_at, data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        avatar = excluded.avatar,
        bio = excluded.bio,
        dob = excluded.dob,
        gender = excluded.gender,
        country_code = excluded.country_code,
        coins = excluded.coins,
        peak_level = excluded.peak_level,
        my_room_id = excluded.my_room_id,
        active_session_token = excluded.active_session_token,
        session_updated_at = excluded.session_updated_at,
        profile_completed = excluded.profile_completed,
        updated_at = excluded.updated_at,
        data = excluded.data
    `).run(
      id,
      String(full.name || ''),
      String(full.avatar || ''),
      String(full.bio || ''),
      String(full.dob || ''),
      String(full.gender || ''),
      String(full.country_code || 'EG'),
      Number(full.coins || 0),
      peakLevel,
      myRoomId,
      activeSessionToken,
      sessionUpdatedAt,
      profileCompleted,
      String(full.created_at),
      now,
      JSON.stringify(full)
    );
    return full;
  }

  function setUserActiveSession(userId, sessionToken, deviceInfo = '', ipAddress = '', instanceId = '') {
    const uid = String(userId || '').trim();
    const tok = String(sessionToken || '').trim();
    const inst = String(instanceId || '').trim();
    if (!uid || !tok) return null;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO user_sessions (user_id, session_token, active_instance_id, device_info, ip_address, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        session_token = excluded.session_token,
        active_instance_id = excluded.active_instance_id,
        device_info = excluded.device_info,
        ip_address = excluded.ip_address,
        updated_at = excluded.updated_at
    `).run(uid, tok, inst, String(deviceInfo || ''), String(ipAddress || ''), now, now);

    db.prepare(`
      UPDATE users
      SET active_session_token = ?, session_updated_at = ?, updated_at = ?
      WHERE id = ?
    `).run(tok, now, now, uid);

    return { user_id: uid, session_token: tok, active_instance_id: inst, updated_at: now };
  }

  function getUserActiveSession(userId) {
    const uid = String(userId || '').trim();
    if (!uid) return null;
    const row = db.prepare('SELECT user_id, session_token, active_instance_id, device_info, ip_address, created_at, updated_at FROM user_sessions WHERE user_id = ?').get(uid);
    if (row && row.session_token) return row;
    const uRow = db.prepare('SELECT active_session_token, session_updated_at FROM users WHERE id = ?').get(uid);
    if (uRow && uRow.active_session_token) {
      return { user_id: uid, session_token: uRow.active_session_token, active_instance_id: '', updated_at: uRow.session_updated_at || '' };
    }
    return null;
  }

  function claimUserSessionInstance(userId, sessionToken, instanceId) {
    const uid = String(userId || '').trim();
    const tok = String(sessionToken || '').trim();
    const inst = String(instanceId || '').trim();
    if (!uid || !tok || !inst) return { ok: false };
    const sess = getUserActiveSession(uid);
    if (!sess || !sess.session_token || String(sess.session_token) !== tok) {
      return { ok: false };
    }
    const previousInstanceId = String(sess.active_instance_id || '');
    const now = new Date().toISOString();
    db.prepare('UPDATE user_sessions SET active_instance_id = ?, updated_at = ? WHERE user_id = ?').run(inst, now, uid);
    return { ok: true, previous_instance_id: previousInstanceId, instance_id: inst };
  }

  function verifyUserSession(userId, sessionToken, instanceId = '') {
    const uid = String(userId || '').trim();
    const tok = String(sessionToken || '').trim();
    const inst = String(instanceId || '').trim();
    if (!uid || !tok) return false;
    const sess = getUserActiveSession(uid);
    if (!sess || !sess.session_token) return false;
    if (String(sess.session_token) !== tok) return false;
    if (inst && sess.active_instance_id && String(sess.active_instance_id) !== inst) {
      return false;
    }
    return true;
  }

  function clearUserActiveSession(userId, sessionToken = '') {
    const uid = String(userId || '').trim();
    const tok = String(sessionToken || '').trim();
    if (!uid) return false;
    if (tok) {
      const sess = getUserActiveSession(uid);
      if (sess && sess.session_token && String(sess.session_token) !== tok) {
        return false;
      }
    }
    db.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(uid);
    db.prepare("UPDATE users SET active_session_token = '', session_updated_at = ? WHERE id = ?").run(new Date().toISOString(), uid);
    return true;
  }

  function deleteUser(id) {
    const info = db.prepare('DELETE FROM users WHERE id = ?').run(String(id));
    return info.changes > 0;
  }

  return {
    getUsers,
    getUserById,
    upsertUser,
    setUserActiveSession,
    getUserActiveSession,
    claimUserSessionInstance,
    verifyUserSession,
    clearUserActiveSession,
    deleteUser,
  };
};
