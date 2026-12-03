/**
 * ============================================================
 * محرك وقاعدة بيانات المحفظة والكوينزات الموحدة (Unified Coins Wallet Engine)
 * التطبيق: حلوه لمتنا
 * الملف: coins_db.js
 * ============================================================
 * يوحد إدارة وحساب رصيد الكوينزات لجميع العمليات في التطبيق:
 * 1. عمليات الشحن والإيداع (Recharge & Deposit)
 * 2. عمليات السحب والرهان في جميع الألعاب (الأسد والنمر، الصاروخ، الروليت)
 * 3. عمليات أرباح ومكاسب الألعاب (Game Profits / Wins)
 * 4. عمليات إرسال وتوزيع الهدايا (Gifts Sending & Distribution)
 * 5. عمليات الشراء من المتجر ومتجر VIP (Store Purchases)
 * 6. مكافآت وجوائز المهام وسحب الحظ (Tasks & Lucky Draw)
 * 7. المزامنة الفورية مع التخزين المحلي (localStorage) وقاعدة البيانات (SQL/API)
 * ============================================================
 */

(function(window) {
  'use strict';

  // المفتاح الموحد الأساسي للرصيد
  var PRIMARY_COINS_KEY = 'app_user_coins';
  var TRANSACTIONS_KEY = 'app_wallet_transactions';
  var DEFAULT_INITIAL_BALANCE = 2000000; // 2 مليون كوينز افتراضي للمستخدم

  // المفاتيح القديمة لمزامنتها بالكامل مع الرصيد الموحد
  var LEGACY_KEYS = [
    'me_coins',
    'lion_coins',
    'rocket3_bal',
    'roulette_bal'
  ];

  var listeners = [];

  /**
   * جلب الرصيد الحالي من التخزين مع فحص المفاتيح وتوحيدها
   */
  function readCurrentBalance() {
    try {
      var val = localStorage.getItem(PRIMARY_COINS_KEY);
      if (val !== null && val !== undefined && !isNaN(parseInt(val, 10))) {
        return Math.max(0, parseInt(val, 10));
      }

      // في حال عدم وجود المفتاح الرئيسي، نفحص المفاتيح القديمة لاختيار أعلى رصيد
      var highest = DEFAULT_INITIAL_BALANCE;
      for (var i = 0; i < LEGACY_KEYS.length; i++) {
        var legVal = localStorage.getItem(LEGACY_KEYS[i]);
        if (legVal !== null && !isNaN(parseInt(legVal, 10))) {
          var parsed = parseInt(legVal, 10);
          if (parsed > highest) highest = parsed;
        }
      }

      // فحص me_user
      try {
        var meUser = JSON.parse(localStorage.getItem('me_user') || 'null');
        if (meUser && typeof meUser.coins === 'number' && meUser.coins > highest) {
          highest = meUser.coins;
        }
      } catch (_) {}

      // حفظ القيمة الموحدة
      writeCurrentBalance(highest, false);
      return highest;
    } catch (e) {
      return DEFAULT_INITIAL_BALANCE;
    }
  }

  /**
   * كتابة الرصيد وتحديث جميع المفاتيح لضمان التوافق التام
   */
  function writeCurrentBalance(amount, notify) {
    amount = Math.max(0, Math.floor(amount));
    try {
      localStorage.setItem(PRIMARY_COINS_KEY, amount.toString());

      // مزامنة جميع المفاتيح القديمة
      for (var i = 0; i < LEGACY_KEYS.length; i++) {
        localStorage.setItem(LEGACY_KEYS[i], amount.toString());
      }

      // تحديث كائن me_user
      try {
        var meUser = JSON.parse(localStorage.getItem('me_user') || '{}');
        meUser.coins = amount;
        localStorage.setItem('me_user', JSON.stringify(meUser));
      } catch (_) {}
    } catch (e) {}

    if (notify !== false) {
      notifyListeners(amount);
    }
  }

  /**
   * إشعار المشتركين بتغير الرصيد
   */
  function notifyListeners(amount) {
    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i](amount);
      } catch (err) {
        console.error('Error in CoinsWallet listener:', err);
      }
    }
  }

  /**
   * تسجيل المعاملة في سجل المعاملات المحلي وقاعدة البيانات
   */
  function recordTransaction(type, amount, balanceAfter, reason, metadata) {
    try {
      var txs = JSON.parse(localStorage.getItem(TRANSACTIONS_KEY) || '[]');
      var tx = {
        id: 'tx_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        type: type, // 'deposit', 'withdraw', 'game_win', 'game_bet', 'gift_send', 'store_buy', 'recharge', 'task_reward'
        amount: amount,
        balance_after: balanceAfter,
        reason: reason || '',
        metadata: metadata || {},
        timestamp: new Date().toISOString()
      };
      txs.unshift(tx);
      // الاحتفاظ بآخر 100 معاملة
      if (txs.length > 100) txs = txs.slice(0, 100);
      localStorage.setItem(TRANSACTIONS_KEY, JSON.stringify(txs));

      // إشعار نظام المهام اليومية الأوتوماتيكي عند إرسال الهدايا
      try {
        if (type === 'gift_send' || (reason && reason.indexOf('هدية') !== -1)) {
          var isRoom = metadata && (metadata.room_id || metadata.in_room);
          if (window.TasksDB && typeof window.TasksDB.recordUserAction === 'function') {
            window.TasksDB.recordUserAction('send_gift', { in_room: !!isRoom, amount: amount });
          } else {
            var gKey = isRoom ? 'app_daily_room_gifts_count' : 'app_daily_chat_gifts_count';
            var curG = parseInt(localStorage.getItem(gKey) || '0', 10);
            localStorage.setItem(gKey, String(curG + 1));
            localStorage.setItem('app_user_action_event', JSON.stringify({ action: 'send_gift', in_room: !!isRoom, time: Date.now() }));
          }
        }
      } catch(_) {}

      // إرسال المعاملة للسيرفر وقاعدة البيانات إن أمكن
      syncTransactionToServer(tx);
    } catch (e) {}
  }

  /**
   * مزامنة المعاملة مع السيرفر و SQL
   */
  function syncTransactionToServer(tx) {
    if (typeof fetch === 'function') {
      try {
        fetch(((typeof location!=='undefined'&&location.protocol&&location.protocol.indexOf('http')===0)?location.origin:'http://localhost:3000')+'/api/wallet/transaction', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(tx)
        }).catch(function() {
          // في حال عدم توفر السيرفر حالياً يتم الاحتفاظ بها محلياً
        });
      } catch (_) {}
    }
  }

  // كائن المحفظة الرئيسي
  var CoinsWallet = {
    /**
     * جلب رصيد الكوينزات الموحد الحالي
     */
    getBalance: function() {
      return readCurrentBalance();
    },

    /**
     * التحقق من كفاية الرصيد
     */
    hasEnough: function(amount) {
      amount = Math.max(0, Math.floor(Number(amount) || 0));
      return readCurrentBalance() >= amount;
    },

    /**
     * إيداع / شحن / ربح كوينزات
     * @param {number} amount المبلغ المراد إيداعه
     * @param {string} reason سبب الإيداع (recharge, game_win, task_reward, lucky_draw, etc.)
     * @param {object} metadata تفاصيل إضافية
     * @returns {number} الرصيد الجديد
     */
    deposit: function(amount, reason, metadata) {
      amount = Math.max(0, Math.floor(Number(amount) || 0));
      if (amount <= 0) return readCurrentBalance();

      var current = readCurrentBalance();
      var newBal = current + amount;
      writeCurrentBalance(newBal, true);
      recordTransaction('deposit', amount, newBal, reason || 'إيداع كوينز', metadata);
      return newBal;
    },

    /**
     * سحب / خصم / رهان / شراء كوينزات
     * @param {number} amount المبلغ المراد خصمه
     * @param {string} reason سبب الخصم (game_bet, gift_send, store_purchase, etc.)
     * @param {object} metadata تفاصيل إضافية
     * @returns {boolean} هل تمت العملية بنجاح أم لا
     */
    withdraw: function(amount, reason, metadata) {
      amount = Math.max(0, Math.floor(Number(amount) || 0));
      if (amount <= 0) return true;

      var current = readCurrentBalance();
      if (current < amount) {
        return false; // رصيد غير كافٍ
      }

      var newBal = current - amount;
      writeCurrentBalance(newBal, true);
      recordTransaction('withdraw', -amount, newBal, reason || 'سحب / خصم كوينز', metadata);
      return true;
    },

    /**
     * تعيين الرصيد مباشرة
     */
    setBalance: function(amount, reason) {
      amount = Math.max(0, Math.floor(Number(amount) || 0));
      var current = readCurrentBalance();
      var diff = amount - current;
      writeCurrentBalance(amount, true);
      recordTransaction(diff >= 0 ? 'deposit' : 'withdraw', diff, amount, reason || 'تحديث مباشر للرصيد');
      return amount;
    },

    /**
     * الاشتراك في أحداث تغير الرصيد
     */
    onChange: function(callback) {
      if (typeof callback === 'function') {
        listeners.push(callback);
        // استدعاء فوري بالرصيد الحالي
        try {
          callback(readCurrentBalance());
        } catch (_) {}
      }
      return function unsubscribe() {
        var idx = listeners.indexOf(callback);
        if (idx !== -1) listeners.splice(idx, 1);
      };
    },

    /**
     * تنسيق الأرقام مع فواصل الألوف (e.g. 2,000,000)
     */
    format: function(num) {
      if (num === null || num === undefined) num = readCurrentBalance();
      num = Math.floor(Number(num) || 0);
      return num.toLocaleString('en-US');
    },

    /**
     * تنسيق مختصر (e.g. 2M, 500K)
     */
    formatShort: function(num) {
      if (num === null || num === undefined) num = readCurrentBalance();
      num = Math.floor(Number(num) || 0);
      if (num >= 1000000) {
        var m = (num / 1000000).toFixed(1);
        return (m.endsWith('.0') ? m.slice(0, -2) : m) + 'M';
      }
      if (num >= 1000) {
        var k = (num / 1000).toFixed(1);
        return (k.endsWith('.0') ? k.slice(0, -2) : k) + 'K';
      }
      return num.toString();
    },

    /**
     * جلب سجل المعاملات
     */
    getHistory: function() {
      try {
        return JSON.parse(localStorage.getItem(TRANSACTIONS_KEY) || '[]');
      } catch (e) {
        return [];
      }
    },

    /**
     * مزامنة الرصيد مع السيرفر
     */
    syncFromServer: function() {
      if (typeof fetch !== 'function') return Promise.resolve(readCurrentBalance());
      return fetch(((typeof location!=='undefined'&&location.protocol&&location.protocol.indexOf('http')===0)?location.origin:'http://localhost:3000')+'/api/wallet/balance')
        .then(function(res) { return res.json(); })
        .then(function(data) {
          if (data && typeof data.coins === 'number') {
            writeCurrentBalance(data.coins, true);
            return data.coins;
          }
          return readCurrentBalance();
        })
        .catch(function() {
          return readCurrentBalance();
        });
    }
  };

  // الاستماع لتغيرات localStorage من النوافذ أو التبويبات الأخرى
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('storage', function(e) {
    if (e.key === PRIMARY_COINS_KEY || e.key === 'me_coins' || e.key === 'me_user') {
      var current = readCurrentBalance();
      notifyListeners(current);
    }
    });
  }

  // التصدير على النطاق العام window
  window.CoinsWallet = CoinsWallet;
  window.CoinsDB = CoinsWallet;

  // توحيد فوري عند التحميل الأولي
  readCurrentBalance();

  /**
   * ============================================================
   * المحرك العام للبرنامج بالكامل (Universal Multi-Room & Global App Engine)
   * 1. GlobalIntimacyDB: الألفة بين أي مستخدمين في البرنامج كله (جميع الغرف والشات والبروفايل)
   * 2. GlobalConnectDB: الكونيكت والعلاقات (CP / شريك / صداقة / حارس) في البرنامج كله
   * 3. GlobalUserStatsDB: الثروة، الـ VIP، الشحن، والهدايا للمستخدم في البرنامج كله
   * 4. AppRoomsEngine: نظام الغرف العام المتعدد (غرفة 1، 2، 3، ... 100) مع عزل عداد الدعم والإعدادات لكل غرفة
   * ============================================================
   */

  function getActiveUserIdentity() {
    var uid = '1001';
    var uname = 'أحمد';
    var uavatar = 'icons/Untitled-1.png';
    try {
      var me = JSON.parse(localStorage.getItem('me_user') || 'null');
      if (me && me.id) uid = String(me.id);
      if (me && me.name) uname = me.name;
      if (me && me.avatar) uavatar = me.avatar;
    } catch (_) {}
    uid = String(localStorage.getItem('user_id') || uid);
    uname = localStorage.getItem('user_name') || localStorage.getItem('profile_username') || uname;
    uavatar = localStorage.getItem('user_avatar') || localStorage.getItem('my_avatar') || uavatar;
    return { id: String(uid), name: String(uname), avatar: String(uavatar) };
  }

  // ------------------------------------------------------------
  // 1. GlobalIntimacyDB - الألفة العالمية بين أي مستخدمين في التطبيق كله
  // ------------------------------------------------------------
  var INTIMACY_PAIRS_KEY = 'app_global_intimacy_pairs';

  function makeUserPairKey(userA, userB) {
    var a = String(userA || '').trim() || '1001';
    var b = String(userB || '').trim() || '1001';
    return a < b ? (a + '__' + b) : (b + '__' + a);
  }

  var GlobalIntimacyDB = {
    getAllPairs: function() {
      try {
        return JSON.parse(localStorage.getItem(INTIMACY_PAIRS_KEY) || '{}') || {};
      } catch (_) {
        return {};
      }
    },

    saveAllPairs: function(map) {
      try {
        localStorage.setItem(INTIMACY_PAIRS_KEY, JSON.stringify(map || {}));
      } catch (_) {}
    },

    calculateLevelInfo: function(points) {
      var pts = Math.max(0, Math.floor(Number(points) || 0));
      var level = pts > 0 ? (Math.floor(pts / 100) + 1) : 1;
      var currentTierBase = (level - 1) * 100;
      var nextLevelPoints = level * 100;
      var progressPct = pts > 0 ? Math.min(100, Math.floor(((pts - currentTierBase) / 100) * 100)) : 0;
      var title = 'معرفة جديدة';
      if (level >= 50) title = 'توأم الروح الأبدي 💞';
      else if (level >= 30) title = 'عهد الوفاء 💎';
      else if (level >= 20) title = 'شريكان مقربان 👑';
      else if (level >= 10) title = 'ألفة متوهجة 🔥';
      else if (level >= 5) title = 'صداقة دافئة 💖';
      else if (pts > 0) title = 'بداية الألفة ✨';
      return {
        points: pts,
        level: level,
        nextLevelPoints: nextLevelPoints,
        progressPct: progressPct,
        title: title
      };
    },

    getIntimacy: function(userA, userB, targetNameOptional) {
      var me = getActiveUserIdentity();
      var a = String(userA || me.id);
      var b = String(userB || '');
      if (!b || a === b) {
        return this.calculateLevelInfo(0);
      }

      var map = this.getAllPairs();
      var pKey = makeUserPairKey(a, b);
      var entry = map[pKey];
      var bestPoints = (entry && typeof entry.points === 'number') ? entry.points : 0;

      // فحص المفاتيح المتوافقة في الشات والغرف لتوحيد أعلى رصيد ألفة مسجل
      var legacyCandidates = [
        localStorage.getItem('affinity_score_' + a + '_' + b),
        localStorage.getItem('affinity_score_' + b + '_' + a)
      ];
      if (a === me.id) {
        legacyCandidates.push(localStorage.getItem('user_intimacy_' + b));
      } else if (b === me.id) {
        legacyCandidates.push(localStorage.getItem('user_intimacy_' + a));
      }
      if (targetNameOptional) {
        legacyCandidates.push(localStorage.getItem('user_intimacy_name_' + String(targetNameOptional).trim()));
      }

      for (var i = 0; i < legacyCandidates.length; i++) {
        var val = parseInt(legacyCandidates[i], 10);
        if (!isNaN(val) && val > bestPoints) {
          bestPoints = val;
        }
      }

      if (bestPoints > 0 && (!entry || entry.points !== bestPoints)) {
        this.setIntimacy(a, b, bestPoints, targetNameOptional);
      }

      return this.calculateLevelInfo(bestPoints);
    },

    setIntimacy: function(userA, userB, points, targetNameOptional) {
      var me = getActiveUserIdentity();
      var a = String(userA || me.id);
      var b = String(userB || '');
      if (!b) return this.calculateLevelInfo(0);

      var pts = Math.max(0, Math.floor(Number(points) || 0));
      var info = this.calculateLevelInfo(pts);
      var map = this.getAllPairs();
      var pKey = makeUserPairKey(a, b);

      map[pKey] = {
        userA: a,
        userB: b,
        points: pts,
        level: info.level,
        updatedAt: Date.now()
      };
      this.saveAllPairs(map);

      try {
        localStorage.setItem('affinity_score_' + a + '_' + b, String(pts));
        localStorage.setItem('affinity_score_' + b + '_' + a, String(pts));
        if (a === me.id) {
          localStorage.setItem('user_intimacy_' + b, String(pts));
        }
        if (b === me.id) {
          localStorage.setItem('user_intimacy_' + a, String(pts));
        }
        if (targetNameOptional) {
          localStorage.setItem('user_intimacy_name_' + String(targetNameOptional).trim(), String(pts));
        }

        var maxLvl = parseInt(localStorage.getItem('app_max_intimacy_level') || '1', 10);
        if (info.level > maxLvl) {
          localStorage.setItem('app_max_intimacy_level', String(info.level));
        }
      } catch (_) {}

      // تحديث مستوى الألفة داخل أي كونيكت نشط بين الطرفين
      if (window.GlobalConnectDB && typeof window.GlobalConnectDB.syncIntimacyToConnect === 'function') {
        window.GlobalConnectDB.syncIntimacyToConnect(a, b, info);
      }

      return info;
    },

    addIntimacy: function(userA, userB, deltaPoints, metadata) {
      var me = getActiveUserIdentity();
      var a = String(userA || me.id);
      var b = String(userB || '');
      if (!b || a === b) return this.calculateLevelInfo(0);

      var addPts = Math.max(1, Math.floor(Number(deltaPoints) || 1));
      var targetName = metadata && metadata.targetName ? metadata.targetName : '';
      var current = this.getIntimacy(a, b, targetName);
      var updated = this.setIntimacy(a, b, current.points + addPts, targetName);

      try {
        window.dispatchEvent(new CustomEvent('global_intimacy_updated', {
          detail: {
            userA: a,
            userB: b,
            points: updated.points,
            level: updated.level,
            added: addPts,
            metadata: metadata || {}
          }
        }));
      } catch (_) {}

      return updated;
    }
  };

  // ------------------------------------------------------------
  // 2. GlobalConnectDB - الكونيكت والعلاقات في البرنامج كله
  // ------------------------------------------------------------
  var GLOBAL_CONNECTS_KEY = 'app_global_connects_v1';

  var CONNECT_TYPES_META = {
    cp: { type: 'cp', label: 'CP الحبيب', badge: '💍 CP', icon: '💍', color: '#ec4899' },
    partner: { type: 'partner', label: 'الشريك', badge: '👑 شريك', icon: '👑', color: '#f59e0b' },
    friend: { type: 'friend', label: 'الصداقة المقربة', badge: '🤝 صديق مقرب', icon: '🤝', color: '#3b82f6' },
    guardian: { type: 'guardian', label: 'الحارس', badge: '🛡️ الحارس', icon: '🛡️', color: '#8b5cf6' }
  };

  var GlobalConnectDB = {
    TYPES: CONNECT_TYPES_META,

    getAllConnects: function() {
      var list = [];
      try {
        list = JSON.parse(localStorage.getItem(GLOBAL_CONNECTS_KEY) || '[]');
        if (!Array.isArray(list)) list = [];
      } catch (_) {
        list = [];
      }

      // استيراد أي علاقات محفوظة في profile_relations_<uid> لضمان التزامن التام
      try {
        var me = getActiveUserIdentity();
        var profRels = JSON.parse(localStorage.getItem('profile_relations_' + me.id) || 'null');
        if (Array.isArray(profRels) && profRels.length > 0) {
          var changed = false;
          for (var i = 0; i < profRels.length; i++) {
            var r = profRels[i];
            if (!r) continue;
            var partnerId = String(r.partner_id || r.user_id || r.id || (2001 + i));
            var exists = list.some(function(c) {
              return (c.userAId === me.id && c.userBId === partnerId) || (c.userAId === partnerId && c.userBId === me.id);
            });
            if (!exists) {
              var cType = (r.type === 'cp' || r.type === 'friend' || r.type === 'partner' || r.type === 'guardian') ? r.type : 'cp';
              list.push({
                id: 'conn_' + makeUserPairKey(me.id, partnerId),
                pairKey: makeUserPairKey(me.id, partnerId),
                type: cType,
                label: (CONNECT_TYPES_META[cType] && CONNECT_TYPES_META[cType].label) || 'CP الحبيب',
                userAId: me.id,
                userAName: me.name,
                userAAvatar: me.avatar,
                userBId: partnerId,
                userBName: r.partner_name || 'شريك الروح',
                userBAvatar: r.partner_avatar || 'icons/Untitled-1.png',
                level: parseInt(r.level, 10) || 1,
                points: parseInt(r.points, 10) || 100,
                createdAt: Date.now()
              });
              changed = true;
            }
          }
          if (changed) {
            localStorage.setItem(GLOBAL_CONNECTS_KEY, JSON.stringify(list));
          }
        }
      } catch (_) {}

      return list;
    },

    saveAllConnects: function(list) {
      try {
        localStorage.setItem(GLOBAL_CONNECTS_KEY, JSON.stringify(list || []));
      } catch (_) {}
    },

    getPairConnect: function(userAId, userBId) {
      var a = String(userAId || '');
      var b = String(userBId || '');
      if (!a || !b || a === b) return null;
      var pKey = makeUserPairKey(a, b);
      var list = this.getAllConnects();
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c && (c.pairKey === pKey || (c.userAId === a && c.userBId === b) || (c.userAId === b && c.userBId === a))) {
          var intInfo = GlobalIntimacyDB.getIntimacy(a, b);
          c.points = Math.max(c.points || 0, intInfo.points || 0);
          c.level = Math.max(c.level || 1, intInfo.level || 1);
          return c;
        }
      }
      return null;
    },

    getUserConnects: function(userId) {
      var uid = String(userId || getActiveUserIdentity().id);
      var list = this.getAllConnects();
      var res = [];
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (!c) continue;
        if (String(c.userAId) === uid || String(c.userBId) === uid) {
          var isA = String(c.userAId) === uid;
          var partnerId = isA ? String(c.userBId) : String(c.userAId);
          var partnerName = isA ? c.userBName : c.userAName;
          var partnerAvatar = isA ? c.userBAvatar : c.userAAvatar;
          var intInfo = GlobalIntimacyDB.getIntimacy(uid, partnerId, partnerName);
          var typeMeta = CONNECT_TYPES_META[c.type] || CONNECT_TYPES_META.cp;
          res.push({
            id: c.id,
            pairKey: c.pairKey,
            type: c.type || 'cp',
            label: c.label || typeMeta.label,
            badge: typeMeta.badge,
            icon: typeMeta.icon,
            color: typeMeta.color,
            userId: uid,
            partner_id: partnerId,
            partner_name: partnerName || ('مستخدم ' + partnerId),
            partner_avatar: partnerAvatar || 'icons/Untitled-1.png',
            points: Math.max(c.points || 0, intInfo.points || 0),
            level: Math.max(c.level || 1, intInfo.level || 1),
            createdAt: c.createdAt || Date.now()
          });
        }
      }
      return res;
    },

    setConnect: function(userAObj, userBObj, connectType) {
      var me = getActiveUserIdentity();
      var aId = String((userAObj && userAObj.id) || me.id);
      var aName = (userAObj && userAObj.name) || me.name;
      var aAvatar = (userAObj && userAObj.avatar) || me.avatar;

      var bId = String((userBObj && userBObj.id) || '');
      var bName = (userBObj && userBObj.name) || ('مستخدم ' + bId);
      var bAvatar = (userBObj && userBObj.avatar) || 'icons/Untitled-1.png';

      if (!bId || aId === bId) return null;

      var cType = (connectType && CONNECT_TYPES_META[connectType]) ? connectType : 'cp';
      var typeMeta = CONNECT_TYPES_META[cType];
      var pKey = makeUserPairKey(aId, bId);
      var intInfo = GlobalIntimacyDB.getIntimacy(aId, bId, bName);
      if (intInfo.points < 100) {
        intInfo = GlobalIntimacyDB.setIntimacy(aId, bId, 100, bName);
      }

      var list = this.getAllConnects();
      var foundIdx = -1;
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].pairKey === pKey) {
          foundIdx = i;
          break;
        }
      }

      var record = {
        id: 'conn_' + pKey,
        pairKey: pKey,
        type: cType,
        label: typeMeta.label,
        userAId: aId,
        userAName: aName,
        userAAvatar: aAvatar,
        userBId: bId,
        userBName: bName,
        userBAvatar: bAvatar,
        points: intInfo.points,
        level: intInfo.level,
        updatedAt: Date.now(),
        createdAt: foundIdx !== -1 ? (list[foundIdx].createdAt || Date.now()) : Date.now()
      };

      if (foundIdx !== -1) {
        list[foundIdx] = record;
      } else {
        list.unshift(record);
      }
      this.saveAllConnects(list);

      // مزامنة profile_relations_<uid> لكلا الطرفين ليظهر الكونيكت في profile.html والشات والغرف
      this.syncProfileRelationsForUser(aId);
      this.syncProfileRelationsForUser(bId);

      try {
        window.dispatchEvent(new CustomEvent('global_connect_updated', { detail: record }));
      } catch (_) {}

      return record;
    },

    removeConnect: function(userAId, userBId) {
      var a = String(userAId || getActiveUserIdentity().id);
      var b = String(userBId || '');
      if (!b) return false;
      var pKey = makeUserPairKey(a, b);
      var list = this.getAllConnects().filter(function(c) {
        return c && c.pairKey !== pKey;
      });
      this.saveAllConnects(list);
      this.syncProfileRelationsForUser(a);
      this.syncProfileRelationsForUser(b);
      return true;
    },

    syncIntimacyToConnect: function(userAId, userBId, intInfo) {
      var pKey = makeUserPairKey(userAId, userBId);
      var list = this.getAllConnects();
      var changed = false;
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].pairKey === pKey) {
          list[i].points = intInfo.points;
          list[i].level = intInfo.level;
          changed = true;
        }
      }
      if (changed) {
        this.saveAllConnects(list);
        this.syncProfileRelationsForUser(userAId);
        this.syncProfileRelationsForUser(userBId);
      }
    },

    syncProfileRelationsForUser: function(userId) {
      try {
        var uid = String(userId || '');
        if (!uid) return;
        var connects = this.getUserConnects(uid);
        var formatted = connects.map(function(c) {
          return {
            type: c.type,
            partner_id: c.partner_id,
            partner_name: c.partner_name,
            partner_avatar: c.partner_avatar,
            level: c.level,
            points: c.points
          };
        });
        localStorage.setItem('profile_relations_' + uid, JSON.stringify(formatted));
      } catch (_) {}
    },

    /**
     * نافذة الكونيكت العالمية (تعمل في أي غرفة أو محادثة أو بروفايل في البرنامج كله)
     */
    openConnectModal: function(targetUser, onUpdatedCallback) {
      var self = this;
      var me = getActiveUserIdentity();
      var tId = String((targetUser && targetUser.id) || '');
      var tName = (targetUser && targetUser.name) || ('مستخدم ' + tId);
      var tAvatar = (targetUser && (targetUser.avatar || targetUser.img)) || 'icons/Untitled-1.png';

      if (!tId || tId === me.id) return;

      var existingModal = document.getElementById('globalAppConnectModal');
      if (existingModal) existingModal.remove();

      var currentPair = self.getPairConnect(me.id, tId);
      var intInfo = GlobalIntimacyDB.getIntimacy(me.id, tId, tName);

      var overlay = document.createElement('div');
      overlay.id = 'globalAppConnectModal';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:999999;background:rgba(0,0,0,0.75);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;direction:rtl;font-family:inherit;';

      var card = document.createElement('div');
      card.style.cssText = 'width:100%;max-width:360px;background:linear-gradient(165deg,#1e1b4b,#0f172a);border:1.5px solid rgba(236,72,153,0.45);border-radius:24px;padding:20px 18px;color:#fff;box-shadow:0 20px 50px rgba(0,0,0,0.7);text-align:center;position:relative;';

      var typesHtml = '';
      var typeKeys = ['cp', 'partner', 'friend', 'guardian'];
      for (var i = 0; i < typeKeys.length; i++) {
        var tk = typeKeys[i];
        var tm = CONNECT_TYPES_META[tk];
        var isSel = currentPair && currentPair.type === tk;
        typesHtml += '<button type="button" data-conn-type="' + tk + '" style="display:flex;align-items:center;justify-content:space-between;width:100%;padding:11px 14px;margin-bottom:8px;border-radius:14px;border:1.5px solid ' + (isSel ? tm.color : 'rgba(255,255,255,0.14)') + ';background:' + (isSel ? 'rgba(236,72,153,0.18)' : 'rgba(255,255,255,0.05)') + ';color:#fff;font-weight:800;font-size:13px;cursor:pointer;">' +
          '<span>' + tm.icon + ' ' + tm.label + '</span>' +
          '<span style="font-size:11px;padding:3px 10px;border-radius:99px;background:' + tm.color + ';color:#fff;">' + (isSel ? 'مفعّل حالياً ✓' : 'تفعيل الكونيكت') + '</span>' +
        '</button>';
      }

      card.innerHTML =
        '<button type="button" id="closeGlobalConnectModalBtn" style="position:absolute;top:12px;left:12px;width:30px;height:30px;border-radius:50%;border:none;background:rgba(255,255,255,0.1);color:#fff;font-size:16px;cursor:pointer;">✕</button>' +
        '<div style="font-size:16px;font-weight:900;color:#fbcfe8;margin-bottom:4px;">💞 نظام الكونيكت العام</div>' +
        '<div style="font-size:11px;color:rgba(255,255,255,0.7);margin-bottom:14px;">الكونيكت والألفة يعملان في البرنامج كله وجميع الغرف</div>' +
        '<div style="display:flex;align-items:center;justify-content:center;gap:14px;margin-bottom:14px;">' +
          '<div style="text-align:center;">' +
            '<img src="' + me.avatar + '" onerror="this.src=\'icons/Untitled-1.png\'" style="width:54px;height:54px;border-radius:50%;object-fit:cover;border:2px solid #f472b6;">' +
            '<div style="font-size:11px;font-weight:800;margin-top:4px;max-width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + me.name + '</div>' +
          '</div>' +
          '<div style="display:flex;flex-direction:column;align-items:center;">' +
            '<span style="font-size:22px;">' + (currentPair ? (CONNECT_TYPES_META[currentPair.type] ? CONNECT_TYPES_META[currentPair.type].icon : '💍') : '💖') + '</span>' +
            '<span style="font-size:10px;font-weight:900;color:#f9a8d4;">Lv.' + intInfo.level + ' (' + intInfo.points + ' ألفة)</span>' +
          '</div>' +
          '<div style="text-align:center;">' +
            '<img src="' + tAvatar + '" onerror="this.src=\'icons/Untitled-1.png\'" style="width:54px;height:54px;border-radius:50%;object-fit:cover;border:2px solid #38bdf8;">' +
            '<div style="font-size:11px;font-weight:800;margin-top:4px;max-width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + tName + '</div>' +
          '</div>' +
        '</div>' +
        '<div id="globalConnectTypesList" style="margin-bottom:10px;">' + typesHtml + '</div>' +
        (currentPair ? '<button type="button" id="removeGlobalConnectBtn" style="width:100%;padding:9px;border-radius:12px;border:1px solid rgba(239,68,68,0.5);background:rgba(239,68,68,0.15);color:#fca5a5;font-weight:800;font-size:12px;cursor:pointer;">إلغاء الكونيكت الحالي</button>' : '');

      overlay.appendChild(card);
      document.body.appendChild(overlay);

      var closeBtn = card.querySelector('#closeGlobalConnectModalBtn');
      if (closeBtn) {
        closeBtn.onclick = function() { overlay.remove(); };
      }
      overlay.onclick = function(e) {
        if (e.target === overlay) overlay.remove();
      };

      var typeBtns = card.querySelectorAll('[data-conn-type]');
      for (var b = 0; b < typeBtns.length; b++) {
        typeBtns[b].onclick = function() {
          var chosenType = this.getAttribute('data-conn-type');
          var rec = self.setConnect(
            { id: me.id, name: me.name, avatar: me.avatar },
            { id: tId, name: tName, avatar: tAvatar },
            chosenType
          );
          overlay.remove();
          if (typeof onUpdatedCallback === 'function') {
            onUpdatedCallback(rec);
          }
        };
      }

      var remBtn = card.querySelector('#removeGlobalConnectBtn');
      if (remBtn) {
        remBtn.onclick = function() {
          self.removeConnect(me.id, tId);
          overlay.remove();
          if (typeof onUpdatedCallback === 'function') {
            onUpdatedCallback(null);
          }
        };
      }
    }
  };

  // ------------------------------------------------------------
  // 3. GlobalUserStatsDB - الثروة، الـ VIP، الشحن، والهدايا في البرنامج كله
  // ------------------------------------------------------------
  var GLOBAL_USER_STATS_KEY = 'app_global_user_stats_v1';

  function computeWealthOrAttractionLevel(points) {
    var pts = Math.max(0, Math.floor(Number(points) || 0));
    if (window.LevelDB && typeof window.LevelDB.calculateLevel === 'function' && window.LevelDB.WEALTH_THRESHOLDS) {
      return window.LevelDB.calculateLevel(pts, window.LevelDB.WEALTH_THRESHOLDS).level;
    }
    if (pts <= 0) return 1;
    return Math.min(100, Math.floor(Math.sqrt(pts / 250)) + 1);
  }

  function computeGlobalVipLevel(points) {
    var pts = Math.max(0, Math.floor(Number(points) || 0));
    if (window.LevelDB && typeof window.LevelDB.calculateLevel === 'function' && window.LevelDB.VIP_THRESHOLDS) {
      return window.LevelDB.calculateLevel(pts, window.LevelDB.VIP_THRESHOLDS).level;
    }
    if (pts >= 500000) return 8;
    if (pts >= 200000) return 7;
    if (pts >= 100000) return 6;
    if (pts >= 50000) return 5;
    if (pts >= 20000) return 4;
    if (pts >= 10000) return 3;
    if (pts >= 3000) return 2;
    if (pts >= 500) return 1;
    return 0;
  }

  var GlobalUserStatsDB = {
    getAllUsers: function() {
      try {
        return JSON.parse(localStorage.getItem(GLOBAL_USER_STATS_KEY) || '{}') || {};
      } catch (_) {
        return {};
      }
    },

    saveAllUsers: function(map) {
      try {
        localStorage.setItem(GLOBAL_USER_STATS_KEY, JSON.stringify(map || {}));
      } catch (_) {}
    },

    getUserStats: function(userId, fallbackUserObj) {
      var me = getActiveUserIdentity();
      var uid = String(userId || me.id);
      var isMe = (uid === me.id);
      var all = this.getAllUsers();
      var rec = all[uid] || {};

      var wealthPts = Number(rec.wealthPoints || 0);
      var attractionPts = Number(rec.attractionPoints || 0);
      var vipPts = Number(rec.vipPoints || 0);
      var vipLvl = Number(rec.vipLevel || 0);
      var svipLvl = Number(rec.svipLevel || 0);

      if (isMe) {
        if (window.LevelDB && typeof window.LevelDB.getUserData === 'function') {
          var lData = window.LevelDB.getUserData();
          wealthPts = Math.max(wealthPts, Number(lData.wealth_points || 0));
          attractionPts = Math.max(attractionPts, Number(lData.attraction_points || 0));
          vipPts = Math.max(vipPts, Number(lData.vip_points || 0));
          vipLvl = Math.max(vipLvl, Number(lData.vip_level || 0));
        }
        var storedVip = parseInt(localStorage.getItem('my_vip_level') || localStorage.getItem('user_vip_level') || '0', 10);
        if (!isNaN(storedVip) && storedVip > vipLvl) vipLvl = storedVip;
        var storedSvip = parseInt(localStorage.getItem('my_svip_level') || localStorage.getItem('user_svip_level') || '0', 10);
        if (!isNaN(storedSvip) && storedSvip > svipLvl) svipLvl = storedSvip;
      } else if (fallbackUserObj) {
        if (fallbackUserObj.vipLevel && fallbackUserObj.vipLevel > vipLvl) vipLvl = Number(fallbackUserObj.vipLevel);
        if (fallbackUserObj.svipLevel && fallbackUserObj.svipLevel > svipLvl) svipLvl = Number(fallbackUserObj.svipLevel);
      }

      var wealthLvl = Math.max(Number(rec.wealthLevel || 1), computeWealthOrAttractionLevel(wealthPts));
      var attractionLvl = Math.max(Number(rec.attractionLevel || 1), computeWealthOrAttractionLevel(attractionPts));
      var computedVip = computeGlobalVipLevel(vipPts);
      if (computedVip > vipLvl) vipLvl = computedVip;

      var giftsReceived = this.getReceivedGiftsList(uid);
      var totalGiftCount = Number(rec.giftsReceivedCount || 0);
      var wallSum = 0;
      for (var i = 0; i < giftsReceived.length; i++) {
        wallSum += Number(giftsReceived[i].count || 1);
      }
      if (wallSum > totalGiftCount) totalGiftCount = wallSum;

      return {
        userId: uid,
        name: rec.name || (fallbackUserObj && fallbackUserObj.name) || (isMe ? me.name : ('مستخدم ' + uid)),
        avatar: rec.avatar || (fallbackUserObj && fallbackUserObj.avatar) || (isMe ? me.avatar : 'icons/Untitled-1.png'),
        wealthPoints: wealthPts,
        wealthLevel: wealthLvl,
        attractionPoints: attractionPts,
        attractionLevel: attractionLvl,
        vipPoints: vipPts,
        vipLevel: vipLvl,
        svipLevel: svipLvl,
        giftsReceivedCount: totalGiftCount,
        giftsSentCount: Number(rec.giftsSentCount || 0),
        coinsBalance: isMe ? readCurrentBalance() : Number(rec.coinsBalance || 0)
      };
    },

    getReceivedGiftsList: function(userId) {
      var uid = String(userId || getActiveUserIdentity().id);
      try {
        var list = JSON.parse(localStorage.getItem('user_received_gifts_' + uid) || '[]');
        return Array.isArray(list) ? list : [];
      } catch (_) {
        return [];
      }
    },

    /**
     * تسجيل إرسال هدية في البرنامج كله (تزيد الثروة والـ VIP للمرسل، والجاذبية وحائط الهدايا للمستلم، والألفة بينهما عالمياً)
     * أما عداد الدعم فيزيد فقط للغرفة المحددة إذا كانت العملية داخل غرفة
     */
    recordGlobalGiftTransfer: function(opts) {
      opts = opts || {};
      var me = getActiveUserIdentity();
      var senderId = String(opts.senderId || me.id);
      var senderName = opts.senderName || me.name;
      var senderAvatar = opts.senderAvatar || me.avatar;
      var receiverId = String(opts.receiverId || '');
      var receiverName = opts.receiverName || '';
      var receiverAvatar = opts.receiverAvatar || '';
      var giftId = String(opts.giftId || 'gift_default');
      var giftName = opts.giftName || 'هدية';
      var giftIcon = opts.giftIcon || '🎁';
      var giftImg = opts.giftImg || '';
      var unitPrice = Math.max(0, Math.floor(Number(opts.unitPrice) || 0));
      var qty = Math.max(1, Math.floor(Number(opts.qty) || 1));
      var totalCoins = Math.max(0, Math.floor(Number(opts.totalCoins != null ? opts.totalCoins : (unitPrice * qty)) || 0));

      var all = this.getAllUsers();

      // 1. تحديث إحصائيات المرسل عالمياً (الثروة + الـ VIP في البرنامج كله)
      var sRec = all[senderId] || { userId: senderId };
      sRec.name = senderName || sRec.name;
      sRec.avatar = senderAvatar || sRec.avatar;
      sRec.wealthPoints = (Number(sRec.wealthPoints) || 0) + totalCoins;
      sRec.wealthLevel = computeWealthOrAttractionLevel(sRec.wealthPoints);
      var addedVipPts = Math.max(1, Math.floor(totalCoins / 10));
      sRec.vipPoints = (Number(sRec.vipPoints) || 0) + addedVipPts;
      sRec.vipLevel = Math.max(Number(sRec.vipLevel || 0), computeGlobalVipLevel(sRec.vipPoints));
      sRec.giftsSentCount = (Number(sRec.giftsSentCount) || 0) + qty;
      sRec.updatedAt = Date.now();
      all[senderId] = sRec;

      if (senderId === me.id && window.LevelDB) {
        try {
          if (typeof window.LevelDB.addWealthPoints === 'function' && totalCoins > 0) {
            window.LevelDB.addWealthPoints(totalCoins, 'إرسال هدية: ' + giftName);
          }
          if (typeof window.LevelDB.addVipPoints === 'function' && addedVipPts > 0) {
            window.LevelDB.addVipPoints(addedVipPts, 'نقاط VIP من إرسال هدية');
          }
        } catch (_) {}
      }

      // 2. تحديث إحصائيات المستلم عالمياً (الجاذبية + حائط الهدايا في البرنامج كله)
      if (receiverId) {
        var rRec = all[receiverId] || { userId: receiverId };
        if (receiverName) rRec.name = receiverName;
        if (receiverAvatar) rRec.avatar = receiverAvatar;
        rRec.attractionPoints = (Number(rRec.attractionPoints) || 0) + totalCoins;
        rRec.attractionLevel = computeWealthOrAttractionLevel(rRec.attractionPoints);
        rRec.giftsReceivedCount = (Number(rRec.giftsReceivedCount) || 0) + qty;
        rRec.updatedAt = Date.now();
        all[receiverId] = rRec;

        if (receiverId === me.id && window.LevelDB && typeof window.LevelDB.addAttractionPoints === 'function' && totalCoins > 0) {
          try {
            window.LevelDB.addAttractionPoints(totalCoins, 'استلام هدية: ' + giftName);
          } catch (_) {}
        }

        // تحديث حائط هدايا المستلم العالمي
        try {
          var gWallKey = 'user_received_gifts_' + receiverId;
          var gWall = JSON.parse(localStorage.getItem(gWallKey) || '[]');
          if (!Array.isArray(gWall)) gWall = [];
          var existingGift = null;
          for (var gi = 0; gi < gWall.length; gi++) {
            if (gWall[gi] && (gWall[gi].id === giftId || gWall[gi].name === giftName)) {
              existingGift = gWall[gi];
              break;
            }
          }
          if (existingGift) {
            existingGift.count = (Number(existingGift.count) || 0) + qty;
            existingGift.lastSenderId = senderId;
            existingGift.lastSenderName = senderName;
            existingGift.updatedAt = Date.now();
          } else {
            gWall.unshift({
              id: giftId,
              name: giftName,
              icon: giftIcon,
              img: giftImg,
              price: unitPrice,
              count: qty,
              lastSenderId: senderId,
              lastSenderName: senderName,
              updatedAt: Date.now()
            });
          }
          localStorage.setItem(gWallKey, JSON.stringify(gWall));
        } catch (_) {}

        // 3. زيادة الألفة العالمية بين المرسل والمستلم في البرنامج كله
        if (senderId !== receiverId) {
          var intimacyDelta = Math.max(qty * 5, Math.floor(totalCoins / 10));
          GlobalIntimacyDB.addIntimacy(senderId, receiverId, intimacyDelta, {
            targetName: receiverName,
            giftName: giftName,
            roomId: opts.roomId || null
          });
        }
      }

      this.saveAllUsers(all);
      return {
        senderStats: this.getUserStats(senderId),
        receiverStats: receiverId ? this.getUserStats(receiverId) : null
      };
    }
  };

  // ------------------------------------------------------------
  // 4. AppRoomsEngine - نظام الغرف العام المتعدد (Room 1, 2, 3 ... 100)
  // ------------------------------------------------------------
  var ROOMS_REGISTRY_KEY = 'app_rooms_registry_v1';
  var LAST_CONTEXT_ROOM_KEY = 'app_last_active_room_context';

  // المفاتيح الخاصة بإعدادات وحالة كل غرفة على حدة (يتم عزلها لكل غرفة)
  var ROOM_SCOPED_STORAGE_KEYS = [
    'room_name',
    'room_type',
    'room_logo',
    'room_cover',
    'room_backdrop',
    'room_mics_count',
    'room_mics_layout',
    'room_perm',
    'room_mic_access',
    'room_rocket',
    'room_screen_block',
    'room_challenge',
    'room_super_admins',
    'room_admins',
    'room_invite_managers',
    'room_banned_list',
    'room_kicked_list',
    'room_mics_locked_all',
    'room_locked_mics_map',
    'room_active_seats',
    'room_active_audience',
    'room_owner_id',
    'room_owner_name',
    'room_owner_avatar',
    'room_welcome_msg',
    'room_announcement',
    'room_mics',
    'room_mics_cams',
    'room_logo_img',
    'screen_block',
    'room_ban_total',
    'room_total_users_count',
    'room_active_present_users',
    'room_moderation_logs',
    'screen_shot',
    'screen_rec',
    'room_role_conditions'
  ];

  var isSwitchingRoomContext = false;

  var AppRoomsEngine = {
    /**
     * الشروط والصلاحيات القياسية المسجلة للغرفة رقم 1 (تُطبق تلقائياً على أي غرفة جديدة يتم إنشاؤها)
     */
    getDefaultRoleConditions: function() {
      return {
        owner: {
          role: 'owner',
          label: 'مالك الغرفة',
          chatIconClass: 'msg-role-owner',
          threeDotsMenu: 'full',
          canUseSettingsGear: true,
          canUsePK: true,
          showJoinButton: false,
          canTakeClosedMic: true,
          canOpenCloseMic: true,
          canInviteToMic: true,
          canPromoteSuperAdmin: true,
          canPromoteAdmin: true,
          canManageInvites: true,
          canModerateMembers: true,
          immuneToModeration: true
        },
        super_admin: {
          role: 'super_admin',
          label: 'المشرف الفائق',
          appointedBy: ['owner'],
          chatIconClass: 'msg-role-superadmin',
          threeDotsMenu: 'full',
          canUseSettingsGear: true,
          canUsePK: true,
          showJoinButton: true,
          canTakeClosedMic: true,
          canOpenCloseMic: true,
          canInviteToMic: true,
          canPromoteSuperAdmin: false,
          canPromoteAdmin: true,
          canManageInvites: true,
          canModerateMembers: true,
          cannotModerateRoles: ['owner', 'super_admin']
        },
        admin: {
          role: 'admin',
          label: 'المشرف',
          appointedBy: ['owner', 'super_admin'],
          chatIconClass: 'msg-role-admin',
          threeDotsMenu: ['clear', 'autolock', 'party'],
          canUseSettingsGear: true,
          canUsePK: true,
          showJoinButton: true,
          canTakeClosedMic: true,
          canOpenCloseMic: true,
          canInviteToMic: true,
          canPromoteSuperAdmin: false,
          canPromoteAdmin: false,
          canManageInvites: true,
          canModerateMembers: true,
          cannotModerateRoles: ['owner', 'super_admin', 'admin']
        },
        invite_manager: {
          role: 'invite_manager',
          label: 'مدير الدعوات',
          appointedBy: ['owner', 'super_admin', 'admin'],
          chatIconClass: 'msg-role-invitemanager',
          threeDotsMenu: 'none',
          canUseSettingsGear: false,
          canUsePK: false,
          showJoinButton: true,
          canTakeClosedMic: true,
          canOpenCloseMic: true,
          canInviteToMic: true,
          canPromoteSuperAdmin: false,
          canPromoteAdmin: false,
          canManageInvites: false,
          canModerateMembers: false
        },
        member: {
          role: 'member',
          label: 'مستخدم عادي',
          chatIconClass: '',
          threeDotsMenu: 'none',
          showTasksButtonInsteadOfDots: true,
          canUseSettingsGear: false,
          canUsePK: false,
          showJoinButton: true,
          canTakeClosedMic: false,
          canOpenCloseMic: false,
          canInviteToMic: false,
          canPromoteSuperAdmin: false,
          canPromoteAdmin: false,
          canManageInvites: false,
          canModerateMembers: false
        }
      };
    },
    /**
     * توحيد رقم الغرفة: الغرفة الافتراضية الحالية هي غرفة رقم 1 (وتقبل 1 و 1001 كغرفة 1)،
     * وأي غرفة أخرى (2، 3، ... 100) تحتفظ برقمها الخاص المستقل
     */
    /**
     * الخطوات الرسمية المسجلة للمستخدم الجديد في النظام (من التسجيل وحتى إنشاء غرفته الخاصة)
     */
    getNewUserOnboardingSteps: function() {
      return [
        {
          step: 1,
          key: 'register_new_user',
          title: 'تسجيل حساب المستخدم الجديد',
          description: 'يبدأ المستخدم الجديد بحالة has_room=false وبدون غرفة مملوكة مسبقاً، مع تهيئة محفظة العملات والثروة والـ VIP والألفة والكونيكت على مستوى البرنامج بالكامل.'
        },
        {
          step: 2,
          key: 'member_role_in_other_rooms',
          title: 'الدخول كعضو عادي في الغرف الأخرى',
          description: 'عند دخول المستخدم الجديد إلى الغرفة 1 أو أي غرفة لا يملكها، يدخل برتبة مستخدم عادي (member/user) مع ظهور أيقونة المهام وعزل عداد الدعم لكل غرفة.'
        },
        {
          step: 3,
          key: 'show_create_room_prompt',
          title: 'إظهار خيار إنشاء غرفتي في الرئيسية والبروفايل',
          description: 'في home2.html و profile.html يظهر للمستخدم الجديد زر (إنشاء غرفتي / ➕ اضغط لإنشاء غرفتك الخاصة) وأيقونة + في الشريط العلوي.'
        },
        {
          step: 4,
          key: 'complete_create_room_steps',
          title: 'استكمال خطوات إنشاء الغرفة في create_room.html',
          description: 'اختيار صورة الغلاف، تحديد نوع الغرفة، كتابة اسم الغرفة، اختيار شعار الترحيب، والضغط على زر (إنشاء غرفة).'
        },
        {
          step: 5,
          key: 'activate_owner_room_and_roles',
          title: 'تفعيل الغرفة الجديدة بصلاحيات المالك الكاملة',
          description: 'يتم تخصيص رقم غرفة مستقل (2، 3، ... 100) بعداد دعم = 0، وتطبيق الشروط الخمسة للرتب (مالك، مشرف فائق، مشرف، مدير دعوات، عضو)، وإجلاس المستخدم الجديد تلقائياً كمقبض أول (Owner) على المقعد رقم 1.'
        }
      ];
    },

    /**
     * تهيئة وتسجيل حالة المستخدم الجديد عند التسجيل لأول مرة أو تفعيل وضع المستخدم الجديد
     */
    initNewUser: function(userData) {
      var u = userData || {};
      var me = getActiveUserIdentity();
      var uid = String(u.user_id || u.id || me.id || '').trim();
      try {
        localStorage.setItem('is_new_registered_user', '1');
        localStorage.setItem('has_room', 'false');
        localStorage.removeItem('my_room_id');
        localStorage.removeItem('my_room_cover');
        localStorage.removeItem('my_room_online');
        if (uid && uid !== '1001') {
          localStorage.removeItem('user_owned_room_' + uid);
        }
        localStorage.setItem('current_room_user_role', 'user');
        localStorage.setItem('new_user_onboarding_steps', JSON.stringify(this.getNewUserOnboardingSteps()));
        if (uid) {
          localStorage.setItem('new_user_room_status_' + uid, 'pending_room_creation');
        }
        var savedMe = JSON.parse(localStorage.getItem('me_user') || 'null');
        if (savedMe && typeof savedMe === 'object') {
          savedMe.has_room = false;
          savedMe.my_room_id = null;
          savedMe.private_room_id = null;
          savedMe.is_new_user = true;
          localStorage.setItem('me_user', JSON.stringify(savedMe));
        }
      } catch (_) {}
      return this.getNewUserOnboardingSteps();
    },

    normalizeRoomId: function(rawId) {
      var s = String(rawId || '').trim();
      if (!s || s === 'null' || s === 'undefined') return '';
      if (s === '1' || s === '1001') return '1';
      return s;
    },

    /**
     * استخراج رقم الغرفة النشطة حالياً من الرابط (?id= أو ?room_id=) أو الجلسة
     */
    getActiveRoomId: function() {
      try {
        var params = new URLSearchParams(window.location.search || '');
        var fromUrl = params.get('id') || params.get('room_id');
        if (fromUrl) {
          var normUrl = this.normalizeRoomId(fromUrl);
          if (normUrl) return normUrl;
        }
      } catch (_) {}

      try {
        var fromSession = sessionStorage.getItem('current_active_room_id');
        if (fromSession) {
          var normSess = this.normalizeRoomId(fromSession);
          if (normSess) return normSess;
        }
      } catch (_) {}

      var fromLocal = localStorage.getItem('room_id') || localStorage.getItem('my_room_id') || '1';
      return this.normalizeRoomId(fromLocal) || '1';
    },

    getRegistry: function() {
      var reg = {};
      try {
        reg = JSON.parse(localStorage.getItem(ROOMS_REGISTRY_KEY) || '{}') || {};
      } catch (_) {
        reg = {};
      }
      if (!reg['1']) {
        reg['1'] = this.buildDefaultRoom1Record();
        this.saveRegistry(reg);
      }
      return reg;
    },

    saveRegistry: function(reg) {
      try {
        localStorage.setItem(ROOMS_REGISTRY_KEY, JSON.stringify(reg || {}));
      } catch (_) {}
    },

    buildDefaultRoom1Record: function() {
      var me = getActiveUserIdentity();
      var rName = localStorage.getItem('room_name_room_1') || localStorage.getItem('room_name') || ('غرفة ' + me.name);
      var rType = localStorage.getItem('room_type_room_1') || localStorage.getItem('room_type') || 'دردشة';
      var rLogo = localStorage.getItem('room_logo_room_1') || localStorage.getItem('room_logo') || me.avatar || 'icons/rooms.png';
      var rCover = localStorage.getItem('room_cover_room_1') || localStorage.getItem('room_cover') || rLogo;
      var rBackdrop = localStorage.getItem('room_backdrop_room_1') || localStorage.getItem('room_backdrop') || '1';
      var rMics = localStorage.getItem('room_mics_count_room_1') || localStorage.getItem('room_mics_count') || '6';
      var rLayout = localStorage.getItem('room_mics_layout_room_1') || localStorage.getItem('room_mics_layout') || 'standard';

      return {
        id: '1',
        roomId: '1',
        displayCode: '1',
        roomNumber: 1,
        name: rName,
        type: rType,
        logo: rLogo,
        cover: rCover,
        backdrop: rBackdrop,
        micsCount: parseInt(rMics, 10) || 6,
        micsLayout: rLayout,
        ownerId: '1001',
        ownerName: me.id === '1001' ? me.name : (localStorage.getItem('room_owner_name_room_1') || 'أحمد'),
        ownerAvatar: me.id === '1001' ? me.avatar : (localStorage.getItem('room_owner_avatar_room_1') || 'icons/Untitled-1.png'),
        createdAt: 1700000000000
      };
    },

    /**
     * توليد رقم الغرفة التالي تلقائياً (2، 3، 4 ... 100) عند إنشاء غرفة جديدة
     */
    getNextRoomId: function() {
      var reg = this.getRegistry();
      var maxNum = 1;
      for (var k in reg) {
        if (!Object.prototype.hasOwnProperty.call(reg, k)) continue;
        var num = parseInt(k, 10);
        if (!isNaN(num) && num !== 1001 && num > maxNum) {
          maxNum = num;
        }
        if (reg[k] && typeof reg[k].roomNumber === 'number' && reg[k].roomNumber !== 1001 && reg[k].roomNumber > maxNum) {
          maxNum = reg[k].roomNumber;
        }
      }
      return String(maxNum + 1);
    },

    /**
     * جلب بيانات أي غرفة (غرفة 1، 2، 3، 100...) أو إنشاؤها افتراضياً بنفس النظام إذا لم تكن موجودة
     */
    getRoomRecord: function(roomId, optionalSeed) {
      var normId = this.normalizeRoomId(roomId) || '1';
      var reg = this.getRegistry();
      if (reg[normId]) {
        return reg[normId];
      }

      var seed = optionalSeed || {};
      var meForSeed = getActiveUserIdentity();
      var isCreatorEnteringAsOwner = false;
      try {
        var uParams = new URLSearchParams(window.location.search || '');
        if (uParams.get('role') === 'owner' || String(localStorage.getItem('my_room_id') || '') === normId) {
          isCreatorEnteringAsOwner = true;
        }
      } catch (_) {}
      var num = parseInt(normId, 10);
      var roomNumber = !isNaN(num) ? num : (Object.keys(reg).length + 1);
      var ownerId = String(seed.ownerId || seed.owner_id || (isCreatorEnteringAsOwner ? meForSeed.id : ('owner_room_' + normId)));
      var ownerName = seed.ownerName || seed.owner_name || (isCreatorEnteringAsOwner ? meForSeed.name : ('صاحب الغرفة ' + normId));
      var ownerAvatar = seed.ownerAvatar || seed.owner_avatar || (isCreatorEnteringAsOwner ? meForSeed.avatar : 'icons/Untitled-1.png');

      var newRec = {
        id: normId,
        roomId: normId,
        displayCode: normId,
        roomNumber: roomNumber,
        name: seed.name || ('غرفة رقم ' + normId),
        type: seed.type || 'دردشة',
        logo: seed.logo || ownerAvatar || 'icons/rooms.png',
        cover: seed.cover || seed.logo || ownerAvatar || 'icons/rooms.png',
        backdrop: String(seed.backdrop || '1'),
        micsCount: parseInt(seed.micsCount || seed.mics_count || '6', 10) || 6,
        micsLayout: seed.micsLayout || 'standard',
        ownerId: ownerId,
        ownerName: ownerName,
        ownerAvatar: ownerAvatar,
        createdAt: Date.now()
      };

      reg[normId] = newRec;
      this.saveRegistry(reg);
      return newRec;
    },

    /**
     * إنشاء غرفة جديدة وحفظها في السجل العام للغرف
     */
    createRoom: function(opts) {
      opts = opts || {};
      var me = getActiveUserIdentity();
      var requestedId = opts.roomId || opts.id ? this.normalizeRoomId(opts.roomId || opts.id) : '';
      var newRoomId = requestedId || this.getNextRoomId();
      var reg = this.getRegistry();

      var ownerId = String(opts.ownerId || me.id);
      var ownerName = opts.ownerName || me.name;
      var ownerAvatar = opts.ownerAvatar || me.avatar;
      var roomName = (opts.name || '').trim() || ('غرفة ' + ownerName);
      var roomType = (opts.type || '').trim() || 'دردشة';
      var roomLogo = opts.logo || opts.cover || ownerAvatar || 'icons/rooms.png';
      var roomCover = opts.cover || roomLogo;
      var roomSlogan = (opts.slogan || opts.badge || opts.room_badge || 'مرحبا بكم فى الانضمام إلينا').trim();
      var defaultRoleRulesJson = JSON.stringify(this.getDefaultRoleConditions());
      var roomBackdrop = String(opts.backdrop || '1');
      var micsCount = parseInt(opts.micsCount || '6', 10) || 6;

      var rec = {
        id: newRoomId,
        roomId: newRoomId,
        displayCode: newRoomId,
        roomNumber: parseInt(newRoomId, 10) || (Object.keys(reg).length + 1),
        name: roomName,
        type: roomType,
        logo: roomLogo,
        cover: roomCover,
        backdrop: roomBackdrop,
        micsCount: micsCount,
        micsLayout: opts.micsLayout || 'standard',
        ownerId: ownerId,
        ownerName: ownerName,
        ownerAvatar: ownerAvatar,
        createdAt: Date.now()
      };

      reg[newRoomId] = rec;
      this.saveRegistry(reg);

      // تهيئة إعدادات الغرفة الجديدة المعزولة بحيث تبدأ بعداد دعم = 0 وقوائم مستقلة
      var defaultsMap = {
        room_name: roomName,
        room_type: roomType,
        room_logo: roomSlogan,
        room_badge: roomSlogan,
        room_logo_img: roomCover,
        room_cover: roomCover,
        room_role_conditions: defaultRoleRulesJson,
        room_backdrop: roomBackdrop,
        room_mics_count: String(micsCount),
        room_mics_layout: rec.micsLayout,
        room_perm: 'all',
        room_mic_access: 'open',
        room_rocket: '1',
        room_screen_block: 'false',
        room_challenge: 'off',
        room_super_admins: '[]',
        room_admins: '[]',
        room_invite_managers: '[]',
        room_banned_list: '[]',
        room_kicked_list: '[]',
        room_mics_locked_all: 'false',
        room_locked_mics_map: '{}',
        room_owner_id: ownerId,
        room_owner_name: ownerName,
        room_owner_avatar: ownerAvatar
      };

      for (var k in defaultsMap) {
        if (Object.prototype.hasOwnProperty.call(defaultsMap, k)) {
          localStorage.setItem(k + '_room_' + newRoomId, defaultsMap[k]);
        }
      }

      // تصفير عداد الدعم للغرفة الجديدة تماماً وتطبيق شروط المالك والرتب الخمس تلقائياً
      localStorage.removeItem('preview_role_override_room_' + newRoomId);
      localStorage.removeItem('current_room_role_' + newRoomId);
      localStorage.setItem('room_support_counts_' + newRoomId, '{}');
      localStorage.setItem('room_gift_points_' + newRoomId, '{}');
      localStorage.setItem('room_tx_log_' + newRoomId, '[]');

      // ربط الغرفة بصاحبها
      localStorage.setItem('user_owned_room_' + ownerId, newRoomId);
      localStorage.setItem('new_user_room_status_' + ownerId, 'room_created_' + newRoomId);
      if (ownerId === me.id) {
        localStorage.setItem('has_room', 'true');
        localStorage.setItem('my_room_id', newRoomId);
        localStorage.setItem('my_room_cover', roomCover);
        localStorage.setItem('my_room_online', '1');
        localStorage.setItem('current_room_user_role', 'owner');
        try {
          var meUserObj = JSON.parse(localStorage.getItem('me_user') || 'null');
          if (meUserObj && typeof meUserObj === 'object') {
            meUserObj.has_room = true;
            meUserObj.my_room_id = newRoomId;
            meUserObj.private_room_id = newRoomId;
            meUserObj.room_name = roomName;
            meUserObj.room_cover = roomCover;
            localStorage.setItem('me_user', JSON.stringify(meUserObj));
          }
        } catch (_) {}
      }

      return rec;
    },

    /**
     * التحقق مما إذا كان المستخدم الحالي هو صاحب الغرفة المحددة
     */
    isCurrentUserOwnerOf: function(roomId) {
      var normId = this.normalizeRoomId(roomId || this.getActiveRoomId()) || '1';
      var me = getActiveUserIdentity();
      var rec = this.getRoomRecord(normId);
      if (rec && String(rec.ownerId) === String(me.id)) {
        return true;
      }
      if (rec && rec.ownerName && me.name && String(rec.ownerName).trim().toLowerCase() === String(me.name).trim().toLowerCase()) {
        return true;
      }
      var myOwnedRoom = this.normalizeRoomId(localStorage.getItem('user_owned_room_' + me.id) || '');
      if (myOwnedRoom && myOwnedRoom === normId) {
        return true;
      }
      if (normId === '1' && (String(me.id) === '1001' || me.name === 'أحمد')) {
        return true;
      }
      return false;
    },

    /**
     * تحديد رتبة أي مستخدم في غرفة معينة (owner, super_admin, admin, invite_manager, member)
     * يطبق نفس شروط المالك والمشرف والمشرف الفائق ومدير الدعوات والمستخدم العادي على كل الغرف (1، 2، 3 ... 100)
     */
    getUserRoomRole: function(userObj, roomId) {
      var normId = this.normalizeRoomId(roomId || this.getActiveRoomId()) || '1';
      var rec = this.getRoomRecord(normId);
      var uid = '';
      var uname = '';
      if (typeof userObj === 'string' || typeof userObj === 'number') {
        uid = String(userObj).trim();
        uname = uid;
      } else if (userObj && typeof userObj === 'object') {
        uid = String(userObj.userId || userObj.id || '').trim();
        uname = String(userObj.name || '').trim();
      }

      var me = getActiveUserIdentity();
      var isCheckingMe = (!uid && !uname) ||
                         (uid && String(uid) === String(me.id)) ||
                         (uname && (uname === 'أنت' || uname.toLowerCase() === String(me.name || '').trim().toLowerCase()));

      if (isCheckingMe) {
        var previewOverride = localStorage.getItem('preview_role_override_room_' + normId);
        if (previewOverride) {
          return previewOverride === 'user' ? 'member' : previewOverride;
        }
        if (!uid) uid = String(me.id);
        if (!uname || uname === 'أنت') uname = String(me.name || '');
      }

      var ownerId = String(localStorage.getItem('room_owner_id_room_' + normId) || (rec && rec.ownerId) || (normId === '1' ? '1001' : ('owner_room_' + normId)));
      var ownerName = String(localStorage.getItem('room_owner_name_room_' + normId) || (rec && rec.ownerName) || (normId === '1' ? 'أحمد' : ('صاحب الغرفة ' + normId)));

      // 1. فحص مالك الغرفة (Owner) لهذه الغرفة تحديداً
      if ((uid && uid === ownerId) || (uname && ownerName && uname.toLowerCase() === ownerName.trim().toLowerCase())) {
        return 'owner';
      }
      if (isCheckingMe && this.isCurrentUserOwnerOf(normId)) {
        return 'owner';
      }

      var matchInList = function(listRaw) {
        try {
          var arr = JSON.parse(listRaw || '[]');
          if (!Array.isArray(arr)) return false;
          return arr.some(function(item) {
            if (!item) return false;
            if (typeof item === 'string' || typeof item === 'number') {
              var s = String(item).trim();
              return (uid && s === uid) || (uname && s.toLowerCase() === uname.toLowerCase());
            }
            var itemId = String(item.userId || item.id || '').trim();
            var itemName = String(item.name || '').trim();
            if (uid && itemId && itemId === uid) return true;
            if (uname && itemName && itemName.toLowerCase() === uname.toLowerCase()) return true;
            return false;
          });
        } catch (_) {
          return false;
        }
      };

      var activeId = this.normalizeRoomId(localStorage.getItem(LAST_CONTEXT_ROOM_KEY) || localStorage.getItem('room_id') || '1') || '1';
      var getListRaw = function(baseKey) {
        var scoped = localStorage.getItem(baseKey + '_room_' + normId);
        if (scoped !== null) return scoped;
        if (normId === activeId) return localStorage.getItem(baseKey) || '[]';
        return '[]';
      };

      // 2. فحص المشرف الفائق (Super Admin)
      if (matchInList(getListRaw('room_super_admins'))) {
        return 'super_admin';
      }

      // 3. فحص المشرف (Admin)
      if (matchInList(getListRaw('room_admins'))) {
        return 'admin';
      }

      // 4. فحص مدير الدعوات (Invite Manager)
      if (matchInList(getListRaw('room_invite_managers'))) {
        return 'invite_manager';
      }

      // 5. مستخدم عادي (Member)
      return 'member';
    },

    getCurrentUserRoleInRoom: function(roomId) {
      var me = getActiveUserIdentity();
      return this.getUserRoomRole({ id: me.id, userId: me.id, name: me.name }, roomId);
    },

    __legacyIsCurrentUserOwnerOf: function(roomId) {
      var normId = this.normalizeRoomId(roomId || this.getActiveRoomId()) || '1';
      var me = getActiveUserIdentity();
      var rec = this.getRoomRecord(normId);
      if (rec && String(rec.ownerId) === String(me.id)) {
        return true;
      }
      var myOwnedRoom = this.normalizeRoomId(localStorage.getItem('user_owned_room_' + me.id) || localStorage.getItem('my_room_id') || '');
      if (myOwnedRoom && myOwnedRoom === normId) {
        return true;
      }
      if (normId === '1' && (String(me.id) === '1001' || me.name === 'أحمد')) {
        return true;
      }
      return false;
    },

    /**
     * جلب إجمالي عداد الدعم الخاص بغرفة معينة فقط
     */
    getRoomSupportTotal: function(roomId) {
      var normId = this.normalizeRoomId(roomId) || '1';
      try {
        var raw = localStorage.getItem('room_support_counts_' + normId);
        if (!raw && normId === '1') {
          raw = localStorage.getItem('room_support_counts_1001');
        }
        var map = JSON.parse(raw || '{}') || {};
        var total = 0;
        for (var uid in map) {
          if (Object.prototype.hasOwnProperty.call(map, uid)) {
            total += Math.max(0, parseInt(map[uid], 10) || 0);
          }
        }
        return total;
      } catch (_) {
        return 0;
      }
    },

    /**
     * جلب جميع الغرف المتاحة (غرفة 1، 2، 3...) لعرضها في قائمة الغرف
     */
    getAllRoomsList: function() {
      var reg = this.getRegistry();
      var list = [];
      for (var id in reg) {
        if (Object.prototype.hasOwnProperty.call(reg, id) && reg[id]) {
          var r = reg[id];
          r.supportTotal = this.getRoomSupportTotal(r.roomId || id);
          list.push(r);
        }
      }
      list.sort(function(a, b) {
        return (Number(a.roomNumber) || 999) - (Number(b.roomNumber) || 999);
      });
      return list;
    },

    /**
     * حفظ إعداد معين لغرفة محددة ومزامنته مع السجل العام
     */
    saveRoomScopedKey: function(roomId, key, value) {
      var normId = this.normalizeRoomId(roomId) || '1';
      try {
        if (value === null || value === undefined) {
          localStorage.removeItem(key + '_room_' + normId);
        } else {
          localStorage.setItem(key + '_room_' + normId, String(value));
        }

        var reg = this.getRegistry();
        var rec = reg[normId] || this.getRoomRecord(normId);
        if (key === 'room_name' && value) rec.name = String(value);
        else if (key === 'room_type' && value) rec.type = String(value);
        else if (key === 'room_logo' && value) rec.logo = String(value);
        else if (key === 'room_cover' && value) rec.cover = String(value);
        else if (key === 'room_backdrop' && value) rec.backdrop = String(value);
        else if (key === 'room_mics_count' && value) rec.micsCount = parseInt(value, 10) || 6;
        else if (key === 'room_mics_layout' && value) rec.micsLayout = String(value);
        else if (key === 'room_owner_id' && value) rec.ownerId = String(value);
        else if (key === 'room_owner_name' && value) rec.ownerName = String(value);
        else if (key === 'room_owner_avatar' && value) rec.ownerAvatar = String(value);
        reg[normId] = rec;
        this.saveRegistry(reg);
      } catch (_) {}
    },

    /**
     * تفعيل سياق الغرفة (Context Switch) بحيث تعمل جميع القوائم والإعدادات والهدايا والمايكات على الغرفة النشطة تلقائياً
     */
    activateRoomContext: function(targetRoomId, optionalSeed) {
      var normTarget = this.normalizeRoomId(targetRoomId || this.getActiveRoomId()) || '1';
      isSwitchingRoomContext = true;
      try {
        var prevRoom = this.normalizeRoomId(localStorage.getItem(LAST_CONTEXT_ROOM_KEY) || '');

        // 1. إذا لم يكن للغرفة رقم 1 نسخة محفوظة بعد، نحفظ الحالة الحالية كغرفة رقم 1
        if (!localStorage.getItem('room_context_initialized_1')) {
          for (var i = 0; i < ROOM_SCOPED_STORAGE_KEYS.length; i++) {
            var k1 = ROOM_SCOPED_STORAGE_KEYS[i];
            var curVal1 = localStorage.getItem(k1);
            if (curVal1 !== null && localStorage.getItem(k1 + '_room_1') === null) {
              localStorage.setItem(k1 + '_room_1', curVal1);
            }
          }
          // توحيد بيانات عداد الدعم للغرفة 1 بين 1001 و 1
          var sup1001 = localStorage.getItem('room_support_counts_1001');
          if (sup1001 && !localStorage.getItem('room_support_counts_1')) {
            localStorage.setItem('room_support_counts_1', sup1001);
          }
          var pts1001 = localStorage.getItem('room_gift_points_1001');
          if (pts1001 && !localStorage.getItem('room_gift_points_1')) {
            localStorage.setItem('room_gift_points_1', pts1001);
          }
          var reg1001 = localStorage.getItem('room_users_registry_1001');
          if (reg1001 && !localStorage.getItem('room_users_registry_1')) {
            localStorage.setItem('room_users_registry_1', reg1001);
          }
          var tx1001 = localStorage.getItem('room_tx_log_1001');
          if (tx1001 && !localStorage.getItem('room_tx_log_1')) {
            localStorage.setItem('room_tx_log_1', tx1001);
          }
          localStorage.setItem('room_context_initialized_1', 'true');
        }

        // 2. حفظ أي تغييرات من الغرفة السابقة قبل التبديل
        if (prevRoom && prevRoom !== normTarget) {
          for (var j = 0; j < ROOM_SCOPED_STORAGE_KEYS.length; j++) {
            var kp = ROOM_SCOPED_STORAGE_KEYS[j];
            var vp = localStorage.getItem(kp);
            if (vp !== null) {
              localStorage.setItem(kp + '_room_' + prevRoom, vp);
            }
          }
        }

        // 3. التأكد من وجود سجل الغرفة المستهدفة
        var rec = this.getRoomRecord(normTarget, optionalSeed);

        // 4. تحميل إعدادات الغرفة المستهدفة إلى المفاتيح النشطة
        var fallbackDefaults = {
          room_name: rec.name || ('غرفة رقم ' + normTarget),
          room_type: rec.type || 'دردشة',
          room_logo: rec.logo || 'icons/rooms.png',
          room_cover: rec.cover || rec.logo || 'icons/rooms.png',
          room_backdrop: String(rec.backdrop || '1'),
          room_mics_count: String(rec.micsCount || 6),
          room_mics_layout: rec.micsLayout || 'standard',
          room_perm: 'all',
          room_mic_access: 'open',
          room_rocket: '1',
          room_screen_block: 'false',
          room_challenge: 'off',
          room_super_admins: '[]',
          room_admins: '[]',
          room_invite_managers: '[]',
          room_banned_list: '[]',
          room_kicked_list: '[]',
          room_mics_locked_all: 'false',
          room_locked_mics_map: '{}',
          room_owner_id: String(rec.ownerId || (normTarget === '1' ? '1001' : ('owner_room_' + normTarget))),
          room_owner_name: rec.ownerName || (normTarget === '1' ? 'أحمد' : ('صاحب الغرفة ' + normTarget)),
          room_owner_avatar: rec.ownerAvatar || 'icons/Untitled-1.png',
          room_logo_img: rec.cover || rec.logo || 'icons/rooms.png',
          room_role_conditions: JSON.stringify(this.getDefaultRoleConditions())
        };

        for (var m = 0; m < ROOM_SCOPED_STORAGE_KEYS.length; m++) {
          var kt = ROOM_SCOPED_STORAGE_KEYS[m];
          var scopedVal = localStorage.getItem(kt + '_room_' + normTarget);
          if (scopedVal !== null) {
            localStorage.setItem(kt, scopedVal);
          } else if (Object.prototype.hasOwnProperty.call(fallbackDefaults, kt)) {
            localStorage.setItem(kt, fallbackDefaults[kt]);
            localStorage.setItem(kt + '_room_' + normTarget, fallbackDefaults[kt]);
          } else {
            localStorage.removeItem(kt);
          }
        }

        localStorage.setItem('room_id', normTarget);
        localStorage.setItem(LAST_CONTEXT_ROOM_KEY, normTarget);
        try {
          sessionStorage.setItem('current_active_room_id', normTarget);
        } catch (_) {}

        return rec;
      } finally {
        isSwitchingRoomContext = false;
      }
    }
  };

  // ربط تلقائي لـ localStorage.setItem بحيث أي تعديل في إعدادات الغرفة النشطة يُحفظ فوراً في مساحة الغرفة النشطة فقط
  try {
    var origSetItem = Storage.prototype.setItem;
    if (!Storage.prototype.__roomScopedHooked) {
      Storage.prototype.setItem = function(key, value) {
        origSetItem.call(this, key, value);
        if (this === window.localStorage && !isSwitchingRoomContext) {
          if (ROOM_SCOPED_STORAGE_KEYS.indexOf(key) !== -1) {
            var activeId = AppRoomsEngine.normalizeRoomId(localStorage.getItem(LAST_CONTEXT_ROOM_KEY) || localStorage.getItem('room_id') || '1') || '1';
            isSwitchingRoomContext = true;
            try {
              AppRoomsEngine.saveRoomScopedKey(activeId, key, value);
            } finally {
              isSwitchingRoomContext = false;
            }
          }
        }
      };
      Storage.prototype.__roomScopedHooked = true;
    }
  } catch (_) {}

  window.GlobalIntimacyDB = GlobalIntimacyDB;
  window.GlobalConnectDB = GlobalConnectDB;
  window.GlobalUserStatsDB = GlobalUserStatsDB;
  window.AppRoomsEngine = AppRoomsEngine;
  window.getUserRoomRole = function(userObj, targetRoomId) {
    return AppRoomsEngine.getUserRoomRole(userObj, targetRoomId);
  };

  // تفعيل سياق الغرفة تلقائياً إذا كنا داخل صفحة غرفة أو إعداداتها
  try {
    var pathName = (window.location && window.location.pathname) ? window.location.pathname.toLowerCase() : '';
    if (pathName.indexOf('room') !== -1) {
      AppRoomsEngine.activateRoomContext();
    } else {
      // ضمان تهيئة الغرفة رقم 1 في السجل العام
      AppRoomsEngine.getRegistry();
    }
  } catch (_) {}

  // ===== ربط إعلانات AdMob Rewarded (+50 كوينز) مع CoinsWallet =====
  var ADMOB_REWARDED_CONFIG = {
    appId: 'ca-app-pub-4882808838600245~4807041795',
    adUnitId: 'ca-app-pub-4882808838600245/2747854665',
    rewardCoins: 50
  };
  var __admobInProgress = false;
  var __admobSimTimer = null;
  var __admobSimCompleted = false;

  function showAdMobNotice(msg) {
    if (typeof window.showToast === 'function') {
      try { window.showToast(msg); return; } catch (_) {}
    }
    var el = document.getElementById('coinsWalletAdToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'coinsWalletAdToast';
      el.style.cssText = 'position:fixed;bottom:84px;left:50%;transform:translateX(-50%);z-index:2147483647;background:rgba(15,12,28,0.94);color:#fff;border:1px solid rgba(255,215,0,0.45);padding:10px 16px;border-radius:14px;font-size:13px;font-weight:800;box-shadow:0 8px 28px rgba(0,0,0,0.45);direction:rtl;max-width:90vw;text-align:center;transition:opacity 0.25s ease;';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    el.style.display = 'block';
    clearTimeout(el.__hideTimer);
    el.__hideTimer = setTimeout(function() {
      el.style.opacity = '0';
      setTimeout(function() { el.style.display = 'none'; }, 250);
    }, 3200);
  }

  function resolveActiveCoinsUid() {
    try {
      var sp = new URLSearchParams(window.location.search);
      var qUid = sp.get('uid');
      if (qUid) return qUid;
    } catch (_) {}
    try {
      return sessionStorage.getItem('tab_user_id') ||
        localStorage.getItem('current_user_id') ||
        localStorage.getItem('user_id') ||
        localStorage.getItem('me_user_id') || '';
    } catch (_) {
      return '';
    }
  }

  function syncCoinsDomElements(newBalance) {
    var val = Math.max(0, Math.floor(Number(newBalance) || 0));
    var formatted = CoinsWallet.format(val);
    var ids = ['coinBalance', 'myCoinsDisplay', 'userCoins', 'gbUserCoins', 'rgbWalletBalance'];
    for (var i = 0; i < ids.length; i++) {
      var node = document.getElementById(ids[i]);
      if (node) node.textContent = formatted;
    }
  }

  function grantAdMobCoinsReward(amount) {
    var reward = Math.max(1, Number(amount) || ADMOB_REWARDED_CONFIG.rewardCoins);
    var uid = resolveActiveCoinsUid();
    if (uid && typeof fetch === 'function') {
      return fetch('/api/users/' + encodeURIComponent(uid) + '/coins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta: reward })
      }).then(function(res) {
        return res.json().then(function(data) { return { ok: res.ok, data: data }; });
      }).then(function(result) {
        if (result.ok && result.data && result.data.user && typeof result.data.user.coins !== 'undefined') {
          var updated = CoinsWallet.setBalance(result.data.user.coins, 'admob_rewarded');
          syncCoinsDomElements(updated);
          showAdMobNotice('🎉 مبروك! تم إضافة +' + reward + ' كوينز إلى رصيدك');
          return updated;
        }
        var localBal = CoinsWallet.deposit(reward, 'admob_rewarded', { adUnitId: ADMOB_REWARDED_CONFIG.adUnitId });
        syncCoinsDomElements(localBal);
        showAdMobNotice('🎉 مبروك! تم إضافة +' + reward + ' كوينز إلى رصيدك');
        return localBal;
      }).catch(function() {
        var fallbackBal = CoinsWallet.deposit(reward, 'admob_rewarded', { adUnitId: ADMOB_REWARDED_CONFIG.adUnitId });
        syncCoinsDomElements(fallbackBal);
        showAdMobNotice('🎉 مبروك! تم إضافة +' + reward + ' كوينز إلى رصيدك');
        return fallbackBal;
      });
    }
    var newBal = CoinsWallet.deposit(reward, 'admob_rewarded', { adUnitId: ADMOB_REWARDED_CONFIG.adUnitId });
    syncCoinsDomElements(newBal);
    showAdMobNotice('🎉 مبروك! تم إضافة +' + reward + ' كوينز إلى رصيدك');
    return Promise.resolve(newBal);
  }

  window.onAdMobRewardedResult = function(result) {
    __admobInProgress = false;
    var rewarded = result === true || result === 'true' || (result && (result.rewarded === true || result.completed === true));
    if (rewarded) {
      grantAdMobCoinsReward(ADMOB_REWARDED_CONFIG.rewardCoins);
    } else {
      showAdMobNotice('⚠️ تم إغلاق الإعلان قبل الانتهاء، لم تحصل على مكافأة');
    }
  };

  function ensureBrowserRewardedAdModal() {
    var modal = document.getElementById('rewardedAdSimModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'rewardedAdSimModal';
    modal.style.cssText = 'display:none;position:fixed;inset:0;z-index:2147483647;background:rgba(5,4,12,0.92);backdrop-filter:blur(8px);align-items:center;justify-content:center;padding:18px;direction:rtl;';
    modal.innerHTML =
      '<div style="width:100%;max-width:360px;background:linear-gradient(180deg,#1c1535,#0d0a1a);border:1px solid rgba(255,215,0,0.35);border-radius:20px;padding:20px;color:#fff;text-align:center;box-shadow:0 16px 48px rgba(0,0,0,0.85);">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">' +
          '<span style="font-size:12px;color:#ffd700;font-weight:700;background:rgba(255,215,0,0.12);padding:4px 10px;border-radius:999px;">AdMob Rewarded</span>' +
          '<button type="button" id="rewardedAdCloseBtn" style="background:rgba(255,255,255,0.12);border:none;color:#fff;width:30px;height:30px;border-radius:50%;cursor:pointer;font-size:16px;line-height:1;">✕</button>' +
        '</div>' +
        '<div style="height:150px;border-radius:14px;background:radial-gradient(circle at 50% 30%,rgba(255,215,0,0.25),rgba(124,92,252,0.2));border:1px dashed rgba(255,255,255,0.2);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;margin-bottom:14px;">' +
          '<div style="font-size:32px;">🎬</div>' +
          '<div style="font-size:15px;font-weight:800;">إعلان مكافأة (+50 كوينز)</div>' +
          '<div id="rewardedAdCountdownText" style="font-size:13px;color:#cbd5e1;">المكافأة متاحة بعد 5 ثوانٍ...</div>' +
        '</div>' +
        '<button type="button" id="rewardedAdClaimBtn" disabled style="width:100%;padding:12px;border-radius:12px;border:none;background:rgba(255,255,255,0.12);color:rgba(255,255,255,0.5);font-family:inherit;font-size:14px;font-weight:800;cursor:not-allowed;">انتظر انتهاء الإعلان...</button>' +
      '</div>';
    document.body.appendChild(modal);
    return modal;
  }

  function closeSimModalAndNotify() {
    if (__admobSimTimer) {
      clearInterval(__admobSimTimer);
      __admobSimTimer = null;
    }
    var modal = document.getElementById('rewardedAdSimModal');
    if (modal) modal.style.display = 'none';
    var completed = __admobSimCompleted;
    __admobSimCompleted = false;
    window.onAdMobRewardedResult(completed);
  }

  function openBrowserRewardedAdPreview() {
    var modal = ensureBrowserRewardedAdModal();
    var countdownEl = document.getElementById('rewardedAdCountdownText');
    var claimBtn = document.getElementById('rewardedAdClaimBtn');
    var closeBtn = document.getElementById('rewardedAdCloseBtn');
    if (closeBtn) closeBtn.onclick = closeSimModalAndNotify;
    if (claimBtn) claimBtn.onclick = function() { if (__admobSimCompleted) closeSimModalAndNotify(); };
    if (__admobSimTimer) {
      clearInterval(__admobSimTimer);
      __admobSimTimer = null;
    }
    __admobSimCompleted = false;
    var secondsLeft = 5;
    countdownEl.textContent = 'المكافأة متاحة بعد ' + secondsLeft + ' ثوانٍ...';
    claimBtn.disabled = true;
    claimBtn.textContent = 'انتظر انتهاء الإعلان...';
    claimBtn.style.background = 'rgba(255,255,255,0.12)';
    claimBtn.style.color = 'rgba(255,255,255,0.5)';
    claimBtn.style.cursor = 'not-allowed';
    modal.style.display = 'flex';
    __admobSimTimer = setInterval(function() {
      secondsLeft -= 1;
      if (secondsLeft > 0) {
        countdownEl.textContent = 'المكافأة متاحة بعد ' + secondsLeft + ' ثوانٍ...';
      } else {
        clearInterval(__admobSimTimer);
        __admobSimTimer = null;
        __admobSimCompleted = true;
        countdownEl.textContent = '✅ اكتمل الإعلان! يمكنك استلام المكافأة الآن';
        claimBtn.disabled = false;
        claimBtn.textContent = 'استلام +50 كوينز';
        claimBtn.style.background = 'linear-gradient(135deg,#ffd700,#ff9800)';
        claimBtn.style.color = '#1a1025';
        claimBtn.style.cursor = 'pointer';
      }
    }, 1000);
  }

  function watchRewardedAdForCoins() {
    if (__admobInProgress) return;
    __admobInProgress = true;
    if (typeof window.closeInteractiveGamesSheet === 'function') {
      try { window.closeInteractiveGamesSheet(); } catch (_) {}
    }

    if (window.AndroidAdMob && typeof window.AndroidAdMob.showRewardedAd === 'function') {
      try {
        window.AndroidAdMob.showRewardedAd(ADMOB_REWARDED_CONFIG.adUnitId, ADMOB_REWARDED_CONFIG.appId);
        return;
      } catch (err) {
        console.error('AndroidAdMob.showRewardedAd error:', err);
        window.onAdMobRewardedResult(false);
        return;
      }
    }
    if (window.Android && typeof window.Android.showRewardedAd === 'function') {
      try {
        window.Android.showRewardedAd(ADMOB_REWARDED_CONFIG.adUnitId, ADMOB_REWARDED_CONFIG.appId);
        return;
      } catch (err) {
        console.error('Android.showRewardedAd error:', err);
        window.onAdMobRewardedResult(false);
        return;
      }
    }
    openBrowserRewardedAdPreview();
  }

  window.ADMOB_REWARDED_CONFIG = ADMOB_REWARDED_CONFIG;
  window.grantAdMobCoinsReward = grantAdMobCoinsReward;
  window.watchRewardedAdForCoins = watchRewardedAdForCoins;
  window.closeRewardedAdSimModal = closeSimModalAndNotify;
  window.claimRewardedAdSimReward = function() { if (__admobSimCompleted) closeSimModalAndNotify(); };
  CoinsWallet.watchRewardedAd = watchRewardedAdForCoins;

})(typeof window !== 'undefined' ? window : this);
