// 히든 워드 — 4단계 접속 시험 (교사 로그인, 학생 입장, 전광판 반영, 새로고침 복구, 보안 규칙)
// 게임과는 별개이며, 시험방 0000 하나만 쓴다.
(function (HW) {
  var fb = HW.fb, app = document.getElementById("app");
  var CODE = "0000", ROOM = "rooms/" + CODE;
  var role = HW.route(), esc = HW.esc;
  var st = { online: false, user: null, msg: "" };
  var acts = {};

  function dot(on) { return '<span style="color:' + (on ? "#3ecf7a" : "#e0506e") + '">●</span> ' + (on ? "연결됨" : "연결 끊김"); }
  function btn(a, t, cls) { return '<button class="btn ' + (cls || "") + '" data-act="' + a + '">' + t + "</button>"; }
  function page(title, body) {
    var keep = {};
    app.querySelectorAll("input,select").forEach(function (e) { keep[e.id] = e.value; });
    var focus = document.activeElement && document.activeElement.id;
    app.innerHTML = '<div class="phone"><div class="center"><h1 class="title" style="font-size:30px">접속 시험</h1><span class="badge" style="margin:8px 0 14px">' + title + "</span></div>" +
      '<div class="stone"><div>' + dot(st.online) + "</div>" + body + (st.msg ? '<div class="notice">' + esc(st.msg) + "</div>" : "") + "</div></div>";
    Object.keys(keep).forEach(function (id) { var e = document.getElementById(id); if (e) e.value = keep[id]; });
    if (focus && document.getElementById(focus)) document.getElementById(focus).focus();
  }
  function say(t) { st.msg = t; draw(); }
  function fail(e) { say(fb.errText(e)); }
  var draw = function () {};

  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]");
    if (b && acts[b.dataset.act]) { st.msg = ""; acts[b.dataset.act](); }
  });
  window.addEventListener("hashchange", function () { location.reload(); });

  // ════════ 교사 ════════
  function teacher() {
    var ok = null, room = null, times = {}, sentAt = 0, sentN = 0, watching = false;
    draw = function () {
      var u = st.user, h = "";
      if (!u) {
        page("교사", '<p>선생님 구글 계정으로 로그인해 주세요.</p>' + btn("login", "구글로 로그인", "full big"));
        return;
      }
      h += '<div class="lbl">내 교사 번호 (UID)</div><div class="row"><input id="uid" class="grow" readonly value="' + esc(u.uid) + '">' + btn("copy", "복사") + "</div>";
      if (ok === null) h += "<p>교사 권한을 확인하는 중…</p>";
      else if (!ok) h += '<p><b>로그인은 됐지만 아직 교사로 등록되지 않았어요.</b><br>위 번호를 복사해 Claude 대화창에 붙여 넣어 주세요.</p>';
      else {
        h += '<p><b style="color:#13813f">교사 권한 확인됨 ✓</b></p>';
        if (!room || !room["public"]) h += btn("open", "시험방 열기", "full big");
        else {
          var m = room.members || {}, pr = room.presence || {}, ids = Object.keys(m);
          h += '<div class="lbl">입장한 학생 ' + ids.length + "명</div>" + ids.map(function (id) {
            var on = pr[m[id].uid] && pr[m[id].uid].online, t = times[m[id].uid];
            return '<div class="row" style="justify-content:space-between;padding:6px 0"><span>' + esc(m[id].group) + "모둠 " + esc(m[id].name) + "</span><span>" + (t ? t + "ms · " : "") + dot(on) + "</span></div>";
          }).join("");
          var v = Object.keys(times).map(function (k) { return times[k]; }).sort(function (a, b) { return a - b; });
          h += '<div class="ctrl" style="margin-top:12px">' + btn("signal", "신호 보내기") + btn("clear", "시험방 지우기", "dark") + "</div>";
          if (sentN) h += "<p>신호 " + sentN + "번 · 답한 학생 " + v.length + "명" + (v.length ? " · 왕복 가장 느린 기기 " + v[v.length - 1] + "ms" : "") + "</p>";
        }
      }
      page("교사", h + '<p style="margin-bottom:0">' + btn("logout", "로그아웃", "light") + "</p>");
    };
    acts.login = function () { fb.loginTeacher().catch(fail); };
    acts.logout = function () { fb.logout().then(function () { location.reload(); }); };
    acts.copy = function () {
      var i = document.getElementById("uid"); i.select();
      navigator.clipboard.writeText(i.value).then(function () { say("복사했어요."); }, function () { say("번호를 길게 눌러 직접 복사해 주세요."); });
    };
    acts.open = function () {
      fb.ref(ROOM).set({ "public": { entryOpen: true, groupCount: 6, teacher: { online: true, at: fb.TS } } }).catch(fail);
    };
    acts.clear = function () { if (confirm("시험방과 입장한 학생 기록을 지울까요?")) { times = {}; sentN = 0; fb.ref(ROOM).remove().catch(fail); } };
    acts.signal = function () {
      times = {}; sentN = ((room["public"].signal || {}).n || 0) + 1; sentAt = performance.now();
      fb.ref(ROOM + "/public/signal").set({ n: sentN, at: fb.TS }).catch(fail);
    };
    fb.auth.onAuthStateChanged(function (u) {
      st.user = u; ok = null; draw();
      if (!u) return;
      // 교사 전용 자리를 읽을 수 있으면 교사다 (판단은 보안 규칙이 한다)
      fb.ref("teacherPrivate/" + u.uid + "/check").once("value").then(function () {
        ok = true; draw();
        if (watching) return;
        watching = true;
        var stop = null;
        fb.ref(ROOM).on("value", function (s) {
          room = s.val();
          var ack = (room && room.ack) || {};
          Object.keys(ack).forEach(function (id) { if (sentN && ack[id] === sentN && !times[id]) times[id] = Math.round(performance.now() - sentAt); });
          if (room && room["public"] && !stop) stop = fb.presence(ROOM + "/public/teacher");
          if (!room && stop) { stop(); stop = null; }
          draw();
        }, fail);
      }, function (e) { ok = false; if (!/permission/i.test(e.code + e.message)) st.msg = fb.errText(e); draw(); });
    });
  }

  // ════════ 학생 · 전광판 공통: 익명 로그인 후 공개 정보 보기 ════════
  function guest(onUser, onPublic) {
    fb.auth.onAuthStateChanged(function (u) {
      if (!u) { fb.loginAnon().catch(fail); return; }
      st.user = u;
      fb.ref(ROOM + "/public").on("value", function (s) { st.err = ""; onPublic(s.val()); draw(); }, function (e) { st.err = fb.errText(e); draw(); });
      if (onUser) onUser(u);
      draw();
    });
  }
  function waiting() {
    return !st.user ? "로그인하는 중…" : st.err ? "아직 열 수 없어요: " + st.err : "선생님이 시험방을 열기를 기다리는 중…";
  }

  function board() {
    var pub = null;
    draw = function () {
      if (!pub) { page("전광판", "<p>" + waiting() + "</p>"); return; }
      var off = !(pub.teacher && pub.teacher.online);
      page("전광판", '<div class="center"><div class="lbl">선생님이 보낸 신호</div><div style="font:900 96px var(--serif)">' + ((pub.signal || {}).n || 0) + "</div>" +
        (off ? '<p style="color:#8c1230"><b>선생님 연결을 기다리는 중</b></p>' : "") + "</div>");
    };
    guest(null, function (p) { pub = p; });
  }

  function student() {
    var pub = null, pid = null, me = null, known = false, stop = null, lastN = 0, probes = null;
    draw = function () {
      if (!pub || !known) { page("학생", "<p>" + waiting() + "</p>"); return; }
      if (!me) {
        var o = HW.groupList(pub.groupCount).map(function (g) { return '<option value="' + g + '">' + g + "모둠</option>"; }).join("");
        page("학생", pub.entryOpen ? '<div class="lbl">별명 (실명 말고 아무 이름이나)</div><input id="nm" maxlength="10" style="width:100%" autocomplete="off"><div class="lbl">모둠</div><select id="gr" style="width:100%;margin-bottom:14px">' + o + "</select>" + btn("join", "입장하기", "full big") : "<p>입장이 잠겨 있어요.</p>");
        return;
      }
      var h = '<p style="font-size:20px"><b>' + esc(me.group) + "모둠 " + esc(me.name) + '</b> 입장 완료 ✓</p><p class="center">받은 신호<br><b style="font:900 64px var(--serif)">' + ((pub.signal || {}).n || 0) + "</b></p>";
      if (!(pub.teacher && pub.teacher.online)) h += '<p style="color:#8c1230"><b>선생님 연결을 기다리는 중</b></p>';
      h += "<p>새로고침해도 이 화면이 그대로 나오면 정상이에요.</p>" + btn("probe", "보안 시험", "dark full");
      if (probes) h += "<div>" + probes.map(function (p) { return "<div>" + (p.ok ? "✅ " : "❌ ") + p.t + "</div>"; }).join("") + "</div>";
      page("학생", h);
    };
    acts.join = function () {
      var name = document.getElementById("nm").value.trim(), group = +document.getElementById("gr").value;
      if (!name) { say("별명을 적어 주세요."); return; }
      var id = fb.ref(ROOM + "/members").push().key, up = {};
      up["members/" + id] = { name: name, group: group, uid: st.user.uid };
      up["logins/" + st.user.uid] = id;
      fb.ref(ROOM).update(up).catch(fail);
    };
    // 되어야 하는 일은 되고, 막혀야 하는 일은 막히는지
    acts.probe = function () {
      var uid = st.user.uid, two = fb.ref(ROOM + "/members").push().key, up = {};
      up["members/" + two] = { name: "둘째", group: 1, uid: uid };
      up["logins/" + uid] = two;
      var other = me.group === 1 ? 2 : 1;
      var list = [
        [true, "공개 정보 읽기", function () { return fb.ref(ROOM + "/public").get(); }],
        [true, "내 정보 읽기", function () { return fb.ref(ROOM + "/members/" + pid).get(); }],
        [false, "정답 자리 읽기", function () { return fb.ref("teacherPrivate").get(); }],
        [false, "시험방 전체 읽기", function () { return fb.ref(ROOM).get(); }],
        [false, "다른 학생 명단 읽기", function () { return fb.ref(ROOM + "/members").get(); }],
        [false, "접속 현황 읽기", function () { return fb.ref(ROOM + "/presence").get(); }],
        [false, "공개 정보 고치기", function () { return fb.ref(ROOM + "/public/hack").set(1); }],
        [false, "입장 뒤 모둠 바꾸기", function () { return fb.ref(ROOM + "/members/" + pid + "/group").set(other); }],
        [false, "두 번째 학생으로 또 입장", function () { return fb.ref(ROOM).update(up); }],
        [false, "다른 학생인 척 신호 답하기", function () { return fb.ref(ROOM + "/ack/someone").set(1); }],
        [false, "새 방 만들기", function () { return fb.ref("rooms/9999/public/entryOpen").set(true); }]
      ];
      var out = probes = [];
      list.reduce(function (p, x) {
        return p.then(x[2]).then(function () { return null; }, function (e) { return e; }).then(function (e) {
          var denied = e && /permission.denied/i.test(e.code + " " + e.message);
          out.push({ ok: x[0] ? !e : !!denied, t: (x[0] ? "됨: " : "막힘: ") + x[1] + (e && !denied ? " (" + fb.errText(e) + ")" : "") });
          draw();
        });
      }, Promise.resolve());
    };
    function ackSignal() {
      var n = pub && pub.signal && pub.signal.n;
      if (me && n && n !== lastN) { lastN = n; fb.ref(ROOM + "/ack/" + st.user.uid).set(n).catch(function () {}); }
    }
    guest(function (u) {
      // 이 기기가 이미 입장한 학생인지 (새로고침 복구)
      fb.ref(ROOM + "/logins/" + u.uid).on("value", function (s) {
        known = true;
        var id = s.val();
        if (id === pid) { draw(); return; }
        pid = id; me = null; lastN = 0;
        if (stop) { stop(); stop = null; }
        if (!pid) { draw(); return; }
        fb.ref(ROOM + "/members/" + pid).get().then(function (m) {
          if (!m.exists() || id !== pid) return;
          me = m.val();
          stop = fb.presence(ROOM + "/presence/" + u.uid);
          ackSignal(); draw();
        }).catch(function () { /* 입장이 거부되면 logins 가 되돌아오며 입장 화면으로 간다 */ });
      }, function (e) { st.err = fb.errText(e); draw(); });
    }, function (p) { pub = p; ackSignal(); });
  }

  fb.connect(role, /[?&]test/.test(location.search)).then(function () {
    ({ teacher: teacher, board: board, student: student })[role]();
    fb.onConnected(function (on) { st.online = on; draw(); });
    draw();
  }, fail);
})(window.HW);
