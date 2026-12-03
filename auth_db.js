/**
 * ============================================================
 * محرك وقاعدة بيانات نظام تسجيل الدخول والمصادقة (Auth & Session Engine)
 * متوافق تماماً مع هيكلية جدول users في hewa_database.sql و html_database.db
 * التطبيق: حلوه لمتنا
 * الملف: auth_db.js
 * ============================================================
 */

(function(window) {
  'use strict';

  var AuthDB = {
    // التحقق هل المستخدم مسجل الدخول حالياً
    isLoggedIn: function() {
      if (sessionStorage.getItem('logged_out') === '1') {
        return false;
      }
      var isLogged = sessionStorage.getItem('tab_is_logged_in') || localStorage.getItem('is_logged_in');
      var uid = sessionStorage.getItem('tab_user_id') || localStorage.getItem('user_id') || localStorage.getItem('me_user_id');
      var user = this.getCurrentUser();
      return (isLogged === 'true' || isLogged === true) && (!!uid || (user && !!user.user_id));
    },

    // جلب بيانات المستخدم المسجل الحالي من قاعدة البيانات المحلية
    getCurrentUser: function() {
      try {
        var tu = JSON.parse(sessionStorage.getItem('tab_me_user') || 'null');
        if (tu && (tu.user_id || tu.id)) return tu;
      } catch(e){}
      try {
        var u = JSON.parse(localStorage.getItem('me_user') || 'null');
        if (u && (u.user_id || u.id)) return u;
      } catch(e){}

      var uid = sessionStorage.getItem('tab_user_id') || localStorage.getItem('user_id') || localStorage.getItem('me_user_id');
      if (uid) {
        return {
          user_id: parseInt(uid, 10) || uid,
          id: parseInt(uid, 10) || uid,
          name: localStorage.getItem('me_user_name') || localStorage.getItem('profile_name') || 'المستخدم',
          username: localStorage.getItem('me_user_name') || 'المستخدم',
          avatar: localStorage.getItem('me_user_avatar') || '',
          phone: localStorage.getItem('me_phone') || '',
          gender: localStorage.getItem('me_gender') || '',
          nationality: localStorage.getItem('nationality_name') || '',
          birth_date: localStorage.getItem('birth_date') || '',
          coins: parseInt(localStorage.getItem('app_user_coins') || localStorage.getItem('coins') || '50000', 10),
          diamonds: parseInt(localStorage.getItem('diamonds') || '1200', 10),
          charge_balance: parseFloat(localStorage.getItem('charge_balance') || '1000.0'),
          vip_level: parseInt(localStorage.getItem('vip_level') || '1', 10),
          wealth_level: parseInt(localStorage.getItem('wealth_level') || '1', 10),
          charm_level: parseInt(localStorage.getItem('charm_level') || '1', 10),
          user_role: localStorage.getItem('user_role') || 'member',
          aristocracy: localStorage.getItem('aristocracy') || 'عادي',
          register_method: localStorage.getItem('register_method') || 'mobile'
        };
      }
      return null;
    },

    // حماية الصفحة: إذا لم يكن مسجل الدخول، التوجيه لصفحة login.html
    requireAuth: function(redirectTo) {
      if (!this.isLoggedIn()) {
        var target = redirectTo || window.location.pathname.split('/').pop() || 'home.html';
        window.location.href = 'login.html?redirect_to=' + encodeURIComponent(target);
        return false;
      }
      return true;
    },

    // تسجيل الدخول وحفظ الجلسة بكافة حقول قاعدة البيانات الرسمية
    login: function(userData, redirectTo) {
      if (!userData) userData = {};
      var uid = userData.user_id || userData.id || userData.userId || Math.floor(1000000 + Math.random() * 9000000).toString();
      var uName = userData.username || userData.name || 'المستخدم';
      var uAvatar = (userData.avatar && userData.avatar !== 'icons/default_avatar.jpg') ? userData.avatar : '';
      var uCoins = (userData.coins != null) ? userData.coins : 50000;
      var uDiamonds = (userData.diamonds != null) ? userData.diamonds : 1200;
      var uCharge = (userData.charge_balance != null) ? userData.charge_balance : 1000.0;
      var uVip = (userData.vip_level != null) ? userData.vip_level : 1;
      var uWealth = (userData.wealth_level != null) ? userData.wealth_level : 1;
      var uCharm = (userData.charm_level != null) ? userData.charm_level : 1;
      var uRole = userData.user_role || 'member';
      var uArist = userData.aristocracy || 'عادي';
      var uMethod = userData.register_method || 'mobile';
      var uPhone = userData.phone || '';
      var uGender = userData.gender || '';
      var uNat = userData.nationality || '';
      var uDob = userData.birth_date || userData.dob || '';

      try {
        localStorage.setItem('is_logged_in', 'true');
        if (userData.auth_token || userData.token) {
          localStorage.setItem('auth_token', String(userData.auth_token || userData.token));
        }
        localStorage.setItem('user_id', String(uid));
        localStorage.setItem('me_user_id', String(uid));
        localStorage.setItem('current_user_id', String(uid));
        localStorage.setItem('id', String(uid));
        localStorage.setItem('me_user_name', uName);
        localStorage.setItem('profile_name', uName);
        localStorage.setItem('me_user_avatar', uAvatar);
        localStorage.setItem('coins', String(uCoins));
        localStorage.setItem('me_coins', String(uCoins));
        localStorage.setItem('app_user_coins', String(uCoins));
        localStorage.setItem('diamonds', String(uDiamonds));
        localStorage.setItem('me_diamonds', String(uDiamonds));
        localStorage.setItem('charge_balance', String(uCharge));
        localStorage.setItem('vip_level', String(uVip));
        localStorage.setItem('wealth_level', String(uWealth));
        localStorage.setItem('charm_level', String(uCharm));
        localStorage.setItem('user_role', uRole);
        localStorage.setItem('aristocracy', uArist);
        localStorage.setItem('register_method', uMethod);
        if (uPhone) localStorage.setItem('me_phone', uPhone);
        localStorage.setItem('me_gender', uGender);
        localStorage.setItem('nationality_name', uNat);
        localStorage.setItem('birth_date', uDob);
        localStorage.setItem('login_timestamp', String(Date.now()));
        var uFamId = userData.family_id || null;
        var uIsFam = (userData.is_family_member != null) ? (userData.is_family_member ? 1 : 0) : (uFamId ? 1 : 0);
        localStorage.setItem('is_family_member', String(uIsFam));
        if (uFamId) {
          localStorage.setItem('family_id', String(uFamId));
          localStorage.setItem('my_family_id', String(uFamId));
        } else if (uIsFam === 0) {
          localStorage.removeItem('family_id');
          localStorage.removeItem('my_family_id');
          localStorage.removeItem('my_family');
        }
        sessionStorage.removeItem('logged_out');
        sessionStorage.setItem('tab_is_logged_in', 'true');
        sessionStorage.setItem('tab_user_id', String(uid));
        if (userData.auth_token || userData.token) {
          sessionStorage.setItem('tab_auth_token', String(userData.auth_token || userData.token));
        }

        var full = Object.assign({}, userData, {
          user_id: uid,
          id: uid,
          name: uName,
          username: uName,
          avatar: uAvatar,
          coins: uCoins,
          diamonds: uDiamonds,
          charge_balance: uCharge,
          vip_level: uVip,
          wealth_level: uWealth,
          charm_level: uCharm,
          user_role: uRole,
          aristocracy: uArist,
          register_method: uMethod,
          phone: uPhone,
          gender: uGender,
          nationality: uNat,
          birth_date: uDob
        });
        sessionStorage.setItem('tab_me_user', JSON.stringify(full));
        localStorage.setItem('me_user', JSON.stringify(full));

        if (window.CoinsWallet && typeof window.CoinsWallet.setBalance === 'function') {
          window.CoinsWallet.setBalance(uCoins, 'login_sync');
        }
      } catch(e){}

      var dest = redirectTo || 'home2.html';
      window.location.href = dest;
    },

    // تسجيل الخروج لهذه النافذة/التبويب فقط دون مسح جلسة التبويب الأحدث في نفس المتصفح
    forceLogoutTabOnly: function(reasonMsg) {
      if (window.__forceLoggingOut) return;
      window.__forceLoggingOut = true;
      try {
        if (window.agoraClient && typeof window.agoraClient.leave === 'function') {
          window.agoraClient.leave();
        }
      } catch (e) {}
      try {
        sessionStorage.setItem('logged_out', '1');
        sessionStorage.removeItem('tab_is_logged_in');
        sessionStorage.removeItem('tab_user_id');
        sessionStorage.removeItem('tab_auth_token');
        sessionStorage.removeItem('tab_me_user');
        if (reasonMsg) sessionStorage.setItem('logout_reason', String(reasonMsg));
      } catch (e) {}
      var page = (window.location.pathname.split('/').pop() || '').toLowerCase();
      if (page !== 'login.html') {
        window.location.replace('login.html?reason=session_replaced');
      }
    },

    // تنظيف الجلسة محلياً عند تسجيل الخروج الإجباري (مثلاً عند فتح الحساب من جهاز آخر)
    forceLogoutOtherDevice: function(reasonMsg) {
      if (window.__forceLoggingOut) return;
      window.__forceLoggingOut = true;
      try {
        if (window.agoraClient && typeof window.agoraClient.leave === 'function') {
          window.agoraClient.leave();
        }
      } catch (e) {}
      try {
        var tabUid = sessionStorage.getItem('tab_user_id') || '';
        sessionStorage.setItem('logged_out', '1');
        sessionStorage.removeItem('tab_is_logged_in');
        sessionStorage.removeItem('tab_user_id');
        sessionStorage.removeItem('tab_auth_token');
        sessionStorage.removeItem('tab_me_user');
        if (reasonMsg) sessionStorage.setItem('logout_reason', String(reasonMsg));
        var lsUid = localStorage.getItem('user_id') || localStorage.getItem('me_user_id') || '';
        if (!tabUid || !lsUid || String(tabUid) === String(lsUid)) {
          var savedLang = localStorage.getItem('lamatna_language');
          var savedAccs = localStorage.getItem('app_registered_users');
          var phoneAccounts = {};
          for (var i = 0; i < localStorage.length; i++) {
            var k = localStorage.key(i);
            if (k && k.indexOf('device_accounts_') === 0) {
              phoneAccounts[k] = localStorage.getItem(k);
            }
          }
          localStorage.removeItem('is_logged_in');
          localStorage.removeItem('auth_token');
          localStorage.removeItem('user_id');
          localStorage.removeItem('me_user_id');
          localStorage.removeItem('current_user_id');
          localStorage.removeItem('id');
          localStorage.removeItem('me_user');

          if (savedLang) localStorage.setItem('lamatna_language', savedLang);
          if (savedAccs) localStorage.setItem('app_registered_users', savedAccs);
          Object.keys(phoneAccounts).forEach(function(key) {
            localStorage.setItem(key, phoneAccounts[key]);
          });
        }
      } catch (e) {}
      var page = (window.location.pathname.split('/').pop() || '').toLowerCase();
      if (page !== 'login.html') {
        window.location.replace('login.html?reason=session_replaced');
      }
    },

    // تسجيل الخروج وتنظيف الجلسة
    logout: function(confirmMsg) {
      var msg = confirmMsg || 'هل أنت متأكد من رغبتك في تسجيل الخروج؟';
      if (window.confirm(msg)) {
        try {
          var uid = localStorage.getItem('user_id') || localStorage.getItem('me_user_id') || '';
          var tok = localStorage.getItem('auth_token') || '';
          if (uid && tok) {
            var base = (window.location.protocol && window.location.protocol.indexOf('http') === 0) ? window.location.origin : 'http://localhost:3000';
            fetch(base + '/api/auth/logout', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ user_id: uid, token: tok }),
              keepalive: true
            }).catch(function(){});
          }
        } catch (e) {}

        sessionStorage.setItem('logged_out', '1');
        localStorage.removeItem('is_logged_in');
        localStorage.removeItem('auth_token');
        // الاحتفاظ باللغة والحسابات المسجلة بالجهاز لتسهيل الدخول مجدداً
        var savedLang = localStorage.getItem('lamatna_language');
        var savedAccs = localStorage.getItem('app_registered_users');
        var phoneAccounts = {};
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k && k.indexOf('device_accounts_') === 0) {
            phoneAccounts[k] = localStorage.getItem(k);
          }
        }

        localStorage.removeItem('user_id');
        localStorage.removeItem('me_user_id');
        localStorage.removeItem('current_user_id');
        localStorage.removeItem('id');

        if (savedLang) localStorage.setItem('lamatna_language', savedLang);
        if (savedAccs) localStorage.setItem('app_registered_users', savedAccs);
        Object.keys(phoneAccounts).forEach(function(key){
          localStorage.setItem(key, phoneAccounts[key]);
        });

        window.location.href = 'login.html';
      }
    }
  };

  window.AuthDB = AuthDB;

  // شرط الأمان العام: لا يمكن دخول أي صفحة في المشروع قبل مطابقة التسجيل مع السيرفر وقاعدة البيانات
  (function enforceServerAuthGuard() {
    if (window.__authGuardInitialized) return;
    window.__authGuardInitialized = true;

    var page = (window.location.pathname.split('/').pop() || '').toLowerCase();
    if (!page || page === 'login.html' || page === 'admin.html' || page === 'dashboard.html') return;
    var redirectTarget = page + (window.location.search || '');
    var goLogin = function() {
      try {
        localStorage.removeItem('is_logged_in');
        localStorage.removeItem('auth_token');
      } catch (e) {}
      window.location.replace('login.html?redirect_to=' + encodeURIComponent(redirectTarget));
    };

    if (sessionStorage.getItem('logged_out') === '1') {
      window.location.replace('login.html?reason=session_replaced');
      return;
    }

    var urlUidGuard = '';
    try { urlUidGuard = new URLSearchParams(window.location.search).get('uid') || ''; } catch (e) {}
    var isLogged = (sessionStorage.getItem('tab_is_logged_in') === 'true') || (localStorage.getItem('is_logged_in') === 'true');
    var uid = sessionStorage.getItem('tab_user_id') || localStorage.getItem('user_id') || localStorage.getItem('me_user_id') || localStorage.getItem('current_user_id') || urlUidGuard || '';
    var tok = sessionStorage.getItem('tab_auth_token') || localStorage.getItem('auth_token') || '';
    if (!isLogged || !uid || !tok) {
      goLogin();
      return;
    }

    // تثبيت جلسة هذا التبويب في sessionStorage حتى لا تتأثر بتسجيل دخول حساب آخر في تبويب آخر
    try {
      sessionStorage.setItem('tab_is_logged_in', 'true');
      sessionStorage.setItem('tab_user_id', String(uid));
      sessionStorage.setItem('tab_auth_token', String(tok));
    } catch (e) {}

    var isEmbeddedIframe = false;
    try { isEmbeddedIframe = (window.self !== window.top); } catch (e) { isEmbeddedIframe = true; }

    if (!window.__lamatnaInstanceId) {
      if (isEmbeddedIframe) {
        try {
          if (window.top && window.top.__lamatnaInstanceId) {
            window.__lamatnaInstanceId = window.top.__lamatnaInstanceId;
          }
        } catch (e) {}
      }
      if (!window.__lamatnaInstanceId) {
        window.__lamatnaInstanceId = 'inst_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
      }
    }
    var instanceId = window.__lamatnaInstanceId;
    var base = (window.location.protocol && window.location.protocol.indexOf('http') === 0) ? window.location.origin : 'http://localhost:3000';

    if (!isEmbeddedIframe) {
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          var bc = new BroadcastChannel('lamatna_session_guard');
          bc.onmessage = function(ev) {
            var d = ev && ev.data;
            if (!d) return;
            if (d.type === 'check_active_user' && String(d.user_id) === String(uid)) {
              bc.postMessage({ type: 'active_user_reply', user_id: String(uid), instance_id: instanceId });
              return;
            }
            if (d.type !== 'instance_claimed') return;
            if (String(d.user_id) === String(uid) && d.instance_id && String(d.instance_id) !== String(instanceId)) {
              try { alert('⚠️ تم فتح الحساب في نافذة أخرى، سيتم تسجيل خروجك تلقائياً من هذه الجلسة.'); } catch (e) {}
              AuthDB.forceLogoutTabOnly('تم فتح الحساب في نافذة أخرى، تم تسجيل خروجك تلقائياً.');
            }
          };
          bc.postMessage({ type: 'instance_claimed', user_id: String(uid), instance_id: instanceId });
        }
      } catch (e) {}
    }

    var claimDone = isEmbeddedIframe;
    var claimPromise = isEmbeddedIframe
      ? Promise.resolve(true)
      : fetch(base + '/api/auth/session/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_id: uid, token: tok, instance_id: instanceId }),
          cache: 'no-store'
        }).then(function(r) { return r.json().then(function(d) { return { ok: r.ok, d: d }; }); })
          .then(function(res) {
            claimDone = true;
            if (!res.ok || !res.d || !res.d.ok) {
              AuthDB.forceLogoutOtherDevice((res.d && res.d.error) || 'تم تسجيل الدخول من جهاز آخر');
              return false;
            }
            return true;
          }).catch(function() { claimDone = true; return true; });

    var verifySession = function(isPeriodic) {
      if (!claimDone) return;
      if (sessionStorage.getItem('logged_out') === '1') {
        AuthDB.forceLogoutTabOnly('تم تسجيل خروجك تلقائياً');
        return;
      }
      var curIsLogged = (sessionStorage.getItem('tab_is_logged_in') === 'true') || (localStorage.getItem('is_logged_in') === 'true');
      var curUid = sessionStorage.getItem('tab_user_id') || uid;
      var curTok = sessionStorage.getItem('tab_auth_token') || tok;
      if (!curIsLogged || !curUid || !curTok) {
        goLogin();
        return;
      }
      fetch(base + '/api/auth/verify?user_id=' + encodeURIComponent(curUid) + '&token=' + encodeURIComponent(curTok) + '&instance_id=' + encodeURIComponent(instanceId), { cache: 'no-store' })
        .then(function(r) { return r.json().then(function(d) { return { ok: r.ok, status: r.status, d: d }; }); })
        .then(function(res) {
          if (!res.ok || !res.d || !res.d.valid) {
            if (res.d && res.d.code === 'SESSION_REPLACED') {
              if (isPeriodic) {
                try { alert('⚠️ ' + (res.d.error || 'تم فتح الحساب في نافذة أو جهاز آخر، سيتم تسجيل خروجك الآن.')); } catch (e) {}
              }
              if (curTok === (localStorage.getItem('auth_token') || '')) {
                AuthDB.forceLogoutTabOnly(res.d.error);
              } else {
                AuthDB.forceLogoutOtherDevice(res.d.error);
              }
              return;
            }
            goLogin();
            return;
          }
          if (res.d.user) {
            try {
              var u = res.d.user;
              if (u.name) {
                localStorage.setItem('me_user_name', u.name);
                localStorage.setItem('profile_name', u.name);
              }
              if (u.avatar) {
                localStorage.setItem('me_user_avatar', u.avatar);
                localStorage.setItem('profile_avatar', u.avatar);
              }
              if (u.peak_level != null) {
                localStorage.setItem('peak_level', String(u.peak_level));
                localStorage.setItem('vip_level', String(u.peak_level));
              }
              localStorage.setItem('me_user', JSON.stringify(u));
              sessionStorage.setItem('tab_me_user', JSON.stringify(u));
            } catch (e) {}
            if (page !== 'edit.html' && (u.profile_completed === 0 || u.profile_completed === '0' || u.needs_profile_completion === true)) {
              window.location.replace('edit.html?onboarding=1&uid=' + encodeURIComponent(String(curUid)));
              return;
            }
          }
        }).catch(function() {});
    };

    claimPromise.then(function(ok) {
      if (ok) verifySession(false);
    });
    setInterval(function() {
      if (!document.hidden) verifySession(true);
    }, 8000);
    window.addEventListener('focus', function() { verifySession(true); });
    document.addEventListener('visibilitychange', function() {
      if (!document.hidden) verifySession(true);
    });
  })();
})(window);
