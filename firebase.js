// 히든 워드 — Firebase 연결 (로그인, 서버 시각, 접속 감지)
// 아래 설정값은 웹사이트에 공개되는 값이다. 데이터는 보안 규칙(database.rules.json)이 지킨다.
(function (HW) {
  var CONFIG = {
    apiKey: "AIzaSyC0qsa6B6xtXNa3yOujaKZrkPZ0DRaF_TY",
    authDomain: "hidden-word-242d2.firebaseapp.com",
    databaseURL: "https://hidden-word-242d2-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "hidden-word-242d2",
    storageBucket: "hidden-word-242d2.firebasestorage.app",
    messagingSenderId: "746920295046",
    appId: "1:746920295046:web:5888740093d708da47ef07"
  };
  var fb = HW.fb = { auth: null, db: null, offset: 0, TS: null };

  // 역할(teacher·student·board)마다 로그인을 따로 보관한다. 한 브라우저에서 세 화면을 열어도 섞이지 않는다.
  // perTab(주소에 ?test): 탭마다 다른 학생이 된다.
  fb.connect = function (role, perTab) {
    var app = firebase.initializeApp(CONFIG, role);
    fb.auth = app.auth();
    fb.db = app.database();
    fb.TS = firebase.database.ServerValue.TIMESTAMP;
    fb.db.ref(".info/serverTimeOffset").on("value", function (s) { fb.offset = HW.serverOffset = s.val() || 0; });
    var P = firebase.auth.Auth.Persistence;
    return fb.auth.setPersistence(perTab ? P.SESSION : P.LOCAL);
  };
  fb.now = function () { return Date.now() + fb.offset; }; // 서버 기준 시각
  fb.ref = function (path) { return fb.db.ref(path); };

  fb.loginTeacher = function () {
    var g = new firebase.auth.GoogleAuthProvider();
    g.setCustomParameters({ prompt: "select_account" });
    return fb.auth.signInWithPopup(g);
  };
  fb.loginAnon = function () { return fb.auth.signInAnonymously(); };
  fb.logout = function () { return fb.auth.signOut(); };

  // 이 기기가 서버와 연결됐는지
  fb.onConnected = function (cb) { fb.ref(".info/connected").on("value", function (s) { cb(s.val() === true); }); };

  // 접속 표시: 연결되면 online:true, 끊기면 서버가 알아서 online:false 로 바꾼다. 돌려주는 함수를 부르면 멈춘다(true를 주면 '끊김'도 남긴다).
  fb.presence = function (path) {
    var ref = fb.ref(path), info = fb.ref(".info/connected"), stopped = false;
    var cb = info.on("value", function (s) {
      if (s.val() !== true || stopped) return;
      ref.onDisconnect().set({ online: false, at: fb.TS })
        .then(function () { if (!stopped) return ref.set({ online: true, at: fb.TS }); }) // 멈춘 뒤 늦게 도착해 지운 방을 되살리지 않게
        .catch(function (e) { console.warn("접속 표시 실패", path, e.code); });
    });
    return function (leave) {
      stopped = true;
      info.off("value", cb);
      ref.onDisconnect().cancel();
      if (leave) ref.set({ online: false, at: fb.TS }).catch(function () {});
    };
  };

  var MSG = {
    "auth/popup-blocked": "브라우저가 로그인 창을 막았어요. 주소창 옆에서 팝업을 허용해 주세요.",
    "auth/popup-closed-by-user": "로그인 창이 닫혔어요. 다시 눌러 주세요.",
    "auth/cancelled-popup-request": "로그인 창이 이미 열려 있어요.",
    "auth/unauthorized-domain": "이 주소는 로그인이 허용되지 않았어요. Firebase의 승인된 도메인에 추가해야 해요.",
    "auth/operation-not-allowed": "Firebase에서 이 로그인 방법이 켜져 있지 않아요.",
    "auth/network-request-failed": "인터넷 연결을 확인해 주세요."
  };
  fb.errText = function (e) {
    var c = (e && e.code) || "";
    if (/permission.denied/i.test(c + " " + (e && e.message))) return "권한이 없어요.";
    return MSG[c] || "오류가 났어요. (" + (c || (e && e.message) || e) + ")";
  };
})(window.HW);
