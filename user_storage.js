const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const BASE_DIR = __dirname;
const USERS_DIR = path.join(BASE_DIR, 'users');
const BANK_DIR = path.join(BASE_DIR, 'bank');
const EXCEL_SYNC_SCRIPT = path.join(BASE_DIR, 'excel_user_sync.py');

function formatDateSlash(isoStr) {
  const d = isoStr ? new Date(isoStr) : new Date();
  if (Number.isNaN(d.getTime())) return '2026/11/30';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
}

function formatDateTimeSlash(isoStr) {
  const d = isoStr ? new Date(isoStr) : new Date();
  if (Number.isNaN(d.getTime())) return '2026/11/30 00:00';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}/${m}/${day} ${hh}:${mm}`;
}

function getUserDirs(userId) {
  const uid = String(userId || '').trim();
  const root = path.join(USERS_DIR, uid);
  return {
    root,
    profile: path.join(root, 'profile'),
    posts: path.join(root, 'posts'),
    docs: path.join(root, 'docs'),
  };
}

function ensureDefaultImage(destPath, fallbackCandidates) {
  if (fs.existsSync(destPath)) return;
  for (const rel of fallbackCandidates) {
    const src = path.join(BASE_DIR, rel);
    if (fs.existsSync(src)) {
      try {
        fs.copyFileSync(src, destPath);
        return;
      } catch {}
    }
  }
}

function saveUserProfileImage(userId, imageInput, kind = 'profile_pic') {
  const uid = String(userId || '').trim();
  if (!uid) return '';
  const dirs = getUserDirs(uid);
  fs.mkdirSync(dirs.profile, { recursive: true });

  const baseName = kind === 'cover_pic' ? 'cover_pic' : 'profile_pic';
  const raw = String(imageInput || '').trim();
  const match = raw.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
  if (match) {
    const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    const fileName = `${baseName}.${ext === 'jpg' ? 'jpg' : ext}`;
    const dest = path.join(dirs.profile, fileName);
    fs.writeFileSync(dest, Buffer.from(match[2], 'base64'));
    return `/users/${encodeURIComponent(uid)}/profile/${fileName}?v=${Date.now()}`;
  }

  const isDefaultRef = !raw || raw === 'icons/default_avatar.jpg' || raw === 'icons/default_new_avatar.png' || raw === 'default_cover.jpg';
  if (!isDefaultRef) {
    return raw;
  }

  const defaultDest = path.join(dirs.profile, `${baseName}.jpg`);
  const candidates = kind === 'cover_pic'
    ? ['icons/default_cover.jpg', 'icons/reward_room_bg.png', 'icons/rooms.png', 'icons/default_new_avatar.png']
    : ['icons/default_new_avatar.png', 'icons/default_avatar.jpg', 'icons/me.png'];
  ensureDefaultImage(defaultDest, candidates);
  if (fs.existsSync(defaultDest)) {
    return `/users/${encodeURIComponent(uid)}/profile/${baseName}.jpg`;
  }
  return kind === 'cover_pic' ? 'default_cover.jpg' : 'icons/default_new_avatar.png';
}

function saveUserPostFiles(userId, postId, text, imageInput) {
  const uid = String(userId || '').trim();
  const pid = String(postId || 'P001').trim();
  const dirs = getUserDirs(uid);
  const postDir = path.join(dirs.posts, pid);
  fs.mkdirSync(postDir, { recursive: true });

  fs.writeFileSync(path.join(postDir, 'text.txt'), String(text || 'فاضي'), 'utf8');

  const raw = String(imageInput || '').trim();
  const match = raw.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
  if (match) {
    const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    const imgName = `image.${ext}`;
    fs.writeFileSync(path.join(postDir, imgName), Buffer.from(match[2], 'base64'));
    return `/users/${encodeURIComponent(uid)}/posts/${encodeURIComponent(pid)}/${imgName}`;
  }
  return raw || '';
}

function buildUserDocSnapshots(user) {
  const uid = String(user.user_id || user.id || '').trim();
  const regDate = formatDateSlash(user.created_at);
  const profilePic = user.avatar || `/users/${encodeURIComponent(uid)}/profile/profile_pic.jpg`;
  const coverPic = user.cover_pic || `/users/${encodeURIComponent(uid)}/profile/cover_pic.jpg`;

  const countryOnly = user.country_name || user.nationality || 'Egypt';
  const profileData = {
    user_id: uid,
    name: user.name || user.username || 'مستخدم جديد',
    cover_pic: coverPic,
    profile_pic: profilePic,
    country_flag: user.country_flag || 'Egypt',
    country: countryOnly,
    country_name: countryOnly,
    bio: user.bio || 'فاضي',
    height: user.height || 'فاضي',
    weight: user.weight || 'فاضي',
    field: user.field || user.area || 'فاضي',
    job: user.job || user.profession || 'فاضي',
    nationality: countryOnly,
    address: countryOnly,
    birthday: user.birthday || user.dob || '',
    register_date: regDate,
    qimma: Number(user.peak_level ?? user.qimma ?? 0) || 0,
    vip: Number(user.vip_level ?? user.vip ?? 0) || 0,
    svip: Number(user.svip_level ?? user.svip ?? 0) || 0,
    location_privacy: user.location_privacy || 'country_only',
  };

  const walletData = {
    user_id: uid,
    diamonds: Number(user.diamonds ?? 0) || 0,
    coins: Number(user.coins ?? 0) || 0,
    balance: Number(user.balance ?? 0) || 0,
    updated_at: new Date().toISOString(),
  };

  const levelsData = {
    user_id: uid,
    wealth_level: user.wealth_level || 'Lv0',
    wealth_points: user.wealth_points != null ? String(user.wealth_points) : '0 / 1000',
    charm_level: user.charm_level || 'Lv0',
    charm_points: user.charm_points != null ? String(user.charm_points) : '0 / 1000',
    qimma_level: Number(user.peak_level ?? 0) || 0,
    qimma_points: Number(user.peak_exp ?? 0) || 0,
  };

  return { profileData, walletData, levelsData };
}

function ensureUserStorage(user, extra = {}) {
  const uid = String(user && (user.user_id || user.id) || '').trim();
  if (!uid) return null;

  const dirs = getUserDirs(uid);
  fs.mkdirSync(dirs.profile, { recursive: true });
  fs.mkdirSync(dirs.posts, { recursive: true });
  fs.mkdirSync(dirs.docs, { recursive: true });
  fs.mkdirSync(BANK_DIR, { recursive: true });

  // Ensure default/saved profile_pic.jpg & cover_pic.jpg exist in /users/<uid>/profile/
  const profilePicPath = saveUserProfileImage(uid, user.avatar, 'profile_pic');
  const coverPicPath = saveUserProfileImage(uid, user.cover_pic, 'cover_pic');

  const mergedUser = {
    ...user,
    avatar: profilePicPath,
    cover_pic: coverPicPath,
  };

  const { profileData, walletData, levelsData } = buildUserDocSnapshots(mergedUser);
  fs.writeFileSync(path.join(dirs.docs, 'profile_data.json'), JSON.stringify(profileData, null, 2), 'utf8');
  fs.writeFileSync(path.join(dirs.docs, 'wallet_data.json'), JSON.stringify(walletData, null, 2), 'utf8');
  fs.writeFileSync(path.join(dirs.docs, 'levels_data.json'), JSON.stringify(levelsData, null, 2), 'utf8');
  fs.writeFileSync(path.join(BANK_DIR, `${uid}.json`), JSON.stringify(walletData, null, 2), 'utf8');

  const privPath = path.join(dirs.docs, 'location_private.json');
  let existingPriv = {};
  if (fs.existsSync(privPath)) {
    try { existingPriv = JSON.parse(fs.readFileSync(privPath, 'utf8')); } catch {}
  }
  const nowStr = formatDateTimeSlash();
  const privLoc = {
    user_id: uid,
    location_source: extra.location_source || existingPriv.location_source || 'Registration_Country',
    country_now: extra.country_now || extra.country || existingPriv.country_now || profileData.country,
    city_now: extra.city_now !== undefined ? extra.city_now : (extra.city !== undefined ? extra.city : (existingPriv.city_now || '')),
    district_now: extra.district_now !== undefined ? extra.district_now : (extra.district !== undefined ? extra.district : (existingPriv.district_now || '')),
    lat: extra.lat !== undefined ? extra.lat : (existingPriv.lat ?? ''),
    lng: extra.lng !== undefined ? extra.lng : (existingPriv.lng ?? ''),
    ip: extra.ip || existingPriv.ip || '',
    ip_country: extra.ip_country || existingPriv.ip_country || profileData.country,
    timezone: extra.timezone || existingPriv.timezone || '',
    distance_from_me: extra.distance_from_me !== undefined ? extra.distance_from_me : (existingPriv.distance_from_me ?? ''),
    last_open_at: extra.last_open_at || existingPriv.last_open_at || nowStr,
    last_purchase_address: extra.last_purchase_address !== undefined ? extra.last_purchase_address : (existingPriv.last_purchase_address || ''),
    last_purchase_at: extra.last_purchase_at !== undefined ? extra.last_purchase_at : (existingPriv.last_purchase_at || ''),
    location_privacy: extra.location_privacy || user.location_privacy || existingPriv.location_privacy || 'country_only',
    updated_at: nowStr,
  };
  fs.writeFileSync(privPath, JSON.stringify(privLoc, null, 2), 'utf8');

  syncUserToExcel(mergedUser, { ...extra, location_private: privLoc });
  return mergedUser;
}

function calcDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (v) => (Number(v) * Math.PI) / 180;
  const a1 = Number(lat1), o1 = Number(lng1), a2 = Number(lat2), o2 = Number(lng2);
  if (![a1, o1, a2, o2].every(Number.isFinite)) return null;
  const R = 6371;
  const dLat = toRad(a2 - a1);
  const dLng = toRad(o2 - o1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a1)) * Math.cos(toRad(a2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 10) / 10;
}

function updatePrivateLocation(uid, loc = {}) {
  const dirs = getUserDirs(uid);
  fs.mkdirSync(dirs.docs, { recursive: true });
  const privPath = path.join(dirs.docs, 'location_private.json');
  let cur = {};
  if (fs.existsSync(privPath)) {
    try { cur = JSON.parse(fs.readFileSync(privPath, 'utf8')); } catch {}
  }
  const nowStr = formatDateTimeSlash();
  const regCountry = loc.country || cur.country_now || 'Egypt';

  let source = cur.location_source || 'Registration_Country';
  let countryNow = regCountry;
  let cityNow = cur.city_now || '';
  let districtNow = cur.district_now || '';
  let latVal = cur.lat ?? '';
  let lngVal = cur.lng ?? '';
  let lastPurchaseAddr = cur.last_purchase_address || '';
  let lastPurchaseAt = cur.last_purchase_at || '';

  // Priority 1: GPS
  if (loc.permission_granted === true && loc.lat !== undefined && loc.lng !== undefined && loc.lat !== '' && loc.lng !== '') {
    source = 'GPS';
    countryNow = loc.country || regCountry;
    cityNow = loc.city || cur.city_now || '';
    districtNow = loc.district || cur.district_now || '';
    latVal = Number(loc.lat);
    lngVal = Number(loc.lng);
  } else if (loc.fb_location_consent === true && loc.fb_location && (loc.fb_location.city || loc.fb_location.country)) {
    // Priority 2a: Linked Facebook with explicit consent
    source = 'Facebook';
    countryNow = loc.fb_location.country || regCountry;
    cityNow = loc.fb_location.city || '';
    districtNow = loc.fb_location.district || '';
    latVal = '';
    lngVal = '';
  } else if (loc.purchase_address && (loc.purchase_address.city || loc.purchase_address.district || loc.purchase_address.address)) {
    // Priority 2b: In-app Purchase / Delivery Address
    source = 'Purchase_Address';
    countryNow = loc.purchase_address.country || regCountry;
    cityNow = loc.purchase_address.city || '';
    districtNow = loc.purchase_address.district || '';
    lastPurchaseAddr = loc.purchase_address.address || `${countryNow}${cityNow ? ' - ' + cityNow : ''}${districtNow ? ' - ' + districtNow : ''}`;
    lastPurchaseAt = nowStr;
    if (loc.purchase_address.lat !== undefined && loc.purchase_address.lng !== undefined) {
      latVal = Number(loc.purchase_address.lat);
      lngVal = Number(loc.purchase_address.lng);
    }
  } else if (loc.amazon_location_consent === true && loc.amazon_location && (loc.amazon_location.city || loc.amazon_location.country)) {
    // Priority 2c: Linked External Purchase Account (e.g. Amazon) with explicit consent
    source = 'Amazon_Linked';
    countryNow = loc.amazon_location.country || regCountry;
    cityNow = loc.amazon_location.city || '';
    districtNow = loc.amazon_location.district || '';
    lastPurchaseAddr = loc.amazon_location.address || `${countryNow}${cityNow ? ' - ' + cityNow : ''}`;
    lastPurchaseAt = nowStr;
  } else if (loc.permission_granted === false && !cur.city_now && !lastPurchaseAddr) {
    // Priority 3: Registration Country only
    source = 'Registration_Country';
    countryNow = regCountry;
    cityNow = '';
    districtNow = '';
    latVal = '';
    lngVal = '';
  }

  const updated = {
    user_id: String(uid),
    location_source: source,
    country_now: countryNow,
    city_now: cityNow,
    district_now: districtNow,
    lat: latVal,
    lng: lngVal,
    ip: loc.ip || cur.ip || '',
    ip_country: loc.ip_country || cur.ip_country || regCountry,
    timezone: loc.timezone || cur.timezone || '',
    distance_from_me: loc.distance_from_me !== undefined ? loc.distance_from_me : (cur.distance_from_me ?? ''),
    last_open_at: loc.is_open ? nowStr : (cur.last_open_at || nowStr),
    last_purchase_address: lastPurchaseAddr,
    last_purchase_at: lastPurchaseAt,
    location_privacy: loc.location_privacy || cur.location_privacy || 'country_only',
    updated_at: nowStr,
  };
  fs.writeFileSync(privPath, JSON.stringify(updated, null, 2), 'utf8');
  return updated;
}

function syncUserToExcel(user, extra = {}) {
  if (!fs.existsSync(EXCEL_SYNC_SCRIPT)) return;
  try {
    const payload = JSON.stringify({
      user,
      extra,
      register_date: formatDateSlash(user.created_at),
    });
    const child = spawn('python', [EXCEL_SYNC_SCRIPT, '--upsert-json'], {
      cwd: BASE_DIR,
      stdio: ['pipe', 'ignore', 'ignore'],
      windowsHide: true,
    });
    child.stdin.write(payload);
    child.stdin.end();
  } catch {}
}

module.exports = {
  getUserDirs,
  ensureUserStorage,
  saveUserProfileImage,
  saveUserPostFiles,
  syncUserToExcel,
  formatDateSlash,
  calcDistanceKm,
  updatePrivateLocation,
};
