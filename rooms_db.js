/**
 * rooms_db.js - Rooms CRUD & search operations backed by SQLite.
 */
module.exports = function createRoomsDb(db, parseRowData) {
  function getRooms() {
    const rows = db.prepare('SELECT data FROM rooms ORDER BY CAST(room_number AS INTEGER) ASC, created_at ASC').all();
    return rows.map(parseRowData).filter(Boolean);
  }

  function getRoomById(id) {
    const row = db.prepare('SELECT data FROM rooms WHERE id = ? OR room_id = ?').get(String(id), String(id));
    return parseRowData(row);
  }

  function searchRooms(query = '', options = {}) {
    const rawQ = String(query || '').trim();
    const cleanCode = rawQ.replace(/^#/, '').trim();
    const country = String(options.country || '').trim().toUpperCase();
    const limit = Math.max(1, Math.min(200, Number(options.limit || 50) || 50));

    const conditions = [];
    const params = [];

    if (country && country !== 'ALL') {
      conditions.push('UPPER(country_code) = ?');
      params.push(country);
    }

    if (rawQ) {
      const escaped = rawQ.replace(/[\\%_]/g, '\\$&');
      const likePattern = `%${escaped}%`;
      const escapedCode = cleanCode.replace(/[\\%_]/g, '\\$&');
      const likeCodePattern = `%${escapedCode}%`;
      conditions.push(`(
        LOWER(COALESCE(room_name, '')) LIKE LOWER(?) ESCAPE '\\'
        OR LOWER(COALESCE(title, '')) LIKE LOWER(?) ESCAPE '\\'
        OR LOWER(COALESCE(room_id, '')) LIKE LOWER(?) ESCAPE '\\'
        OR LOWER(COALESCE(id, '')) LIKE LOWER(?) ESCAPE '\\'
        OR CAST(COALESCE(room_number, '') AS TEXT) LIKE ? ESCAPE '\\'
      )`);
      params.push(likePattern, likePattern, likeCodePattern, likeCodePattern, likeCodePattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sql = rawQ
      ? `SELECT data FROM rooms ${whereClause}
         ORDER BY
           CASE
             WHEN CAST(COALESCE(room_number, '') AS TEXT) = ? OR room_id = ? OR id = ? THEN 0
             WHEN LOWER(COALESCE(room_name, '')) = LOWER(?) OR LOWER(COALESCE(title, '')) = LOWER(?) THEN 1
             ELSE 2
           END ASC,
           updated_at DESC,
           CAST(room_number AS INTEGER) ASC
         LIMIT ?`
      : `SELECT data FROM rooms ${whereClause}
         ORDER BY updated_at DESC, CAST(room_number AS INTEGER) ASC
         LIMIT ?`;

    const finalParams = rawQ
      ? [...params, cleanCode, cleanCode, cleanCode, rawQ, rawQ, limit]
      : [...params, limit];

    const rows = db.prepare(sql).all(...finalParams);
    return rows.map(parseRowData).filter(Boolean);
  }

  function upsertRoom(room) {
    const now = new Date().toISOString();
    const id = String(room.room_id || room.id);
    const full = { ...room, id, room_id: id, version: Number(room.version || 1), updated_at: room.updated_at || now, created_at: room.created_at || now };
    db.prepare(`
      INSERT INTO rooms (id, room_id, room_number, owner_id, room_name, title, room_type, country_code, cover, created_at, updated_at, data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        room_id = excluded.room_id,
        room_number = excluded.room_number,
        owner_id = excluded.owner_id,
        room_name = excluded.room_name,
        title = excluded.title,
        room_type = excluded.room_type,
        country_code = excluded.country_code,
        cover = excluded.cover,
        updated_at = excluded.updated_at,
        data = excluded.data
    `).run(
      id,
      id,
      Number(full.room_number || id) || null,
      String(full.owner_id || ''),
      String(full.room_name || full.title || ''),
      String(full.title || full.room_name || ''),
      String(full.room_type || 'voice'),
      String(full.country_code || 'EG'),
      String(full.cover || full.room_cover || 'icons/rooms.png'),
      String(full.created_at),
      now,
      JSON.stringify(full)
    );
    return full;
  }

  function deleteRoom(id) {
    const info = db.prepare('DELETE FROM rooms WHERE id = ? OR room_id = ?').run(String(id), String(id));
    return info.changes > 0;
  }

  return {
    getRooms,
    getRoomById,
    searchRooms,
    upsertRoom,
    deleteRoom,
  };
};
