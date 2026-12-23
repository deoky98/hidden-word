// 히든 워드 — 온라인 모드 (Firebase). 화면은 teacher/student/board.js, 규칙은 game.js 가 맡고 여기서는 주고받기만 한다.
//   rooms/{코드}/public        공개 상태. view 는 publicView() 를 글자로 바꾼 것 (정답·답안 없음)
//   rooms/{코드}/members       명단 (학생은 처음 한 번만 자기 것을 쓴다)
//   rooms/{코드}/logins        로그인 ID → 참가자 ID
//   rooms/{코드}/presence      접속 표시
//   teacherPrivate/{교사}      클래스 목록, 진행 상태, 순위표 (교사만)
// 5단계: 클래스·입장·명단·재입장·종료까지. 학생의 제출·힌트·정답 고르기는 다음 단계에서 잇는다.
(function (HW) {
  var fb = HW.fb;
  var PER_TAB = /[?&]test/.test(location.search); // 시험용: 탭마다 다른 학생
  var room = function (code, path) { return "rooms/" + code + (path ? "/" + path : ""); };
  function denied(e) { return /permission.denied/i.test(((e && e.code) || "") + " " + ((e && e.message) || "")); }

  // 켠 듣기를 한꺼번에 끄기 위한 묶음
  function Listeners() { this.list = []; }
  Listeners.prototype.on = function (path, cb, err) {
    var ref = fb.ref(path);
    ref.on("value", cb, err || function (e) { console.warn("읽기 실패", path, e.code || e.message); });
    this.list.push(function () { ref.off("value", cb); });
  };
  Listeners.prototype.off = function () { this.list.forEach(function (f) { f(); }); this.list = []; };

  // ════════ 교사 ════════
  function teacher() {
    var uid = null, priv = "", online = false, table = null, tableMsg = "불러오는 중…";
    var classes = null, notice = "", loading = "연결하는 중…", needLogin = false;
    var game = null, code = null, L = new Listeners(), presence = {}, raw = {}, stopPresence = null;
    var waiting = false, sent = {};

    function schedule() { if (!waiting) { waiting = true; setTimeout(flush, 0); } }
    function say(r) {
      var t = r && r.ok === false ? r.reason : "";
      if (game) { game.s.ui.notice = t; game.changed(); } else { notice = t; flush(); }
    }
    function fail(e) { say({ ok: false, reason: denied(e) ? "교사로 등록된 구글 계정이 아니에요." : fb.errText(e) }); }

    function flush() {
      waiting = false;
      if (needLogin) { HW.setState({ teacher: { needLogin: true, notice: notice } }); return; }
      if (loading) { HW.setState({ teacher: { loading: loading } }); return; }
      if (!game) {
        var list = Object.keys(classes || {}).map(function (c) { return Object.assign({ code: c }, classes[c]); })
          .sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
        HW.setState({ teacher: { classes: list, classesLoading: !classes, notice: notice } });
        return;
      }
      var v = game.teacherView(), t = v.teacher;
      t.online = online;
      t.canClose = true;
      t.linkReqs = linkReqs();
      t.members.forEach(function (m) { var p = raw[m.id] && presence[raw[m.id].uid]; m.online = !!(p && p.online); });
      HW.setState(v);
      save();
    }

    // 바뀐 것만 저장한다
    function put(key, path, value) {
      var str = JSON.stringify(value);
      if (sent[key] === str) return;
      sent[key] = str;
      fb.ref(path).update(value).catch(function (e) { sent[key] = null; console.warn("저장 실패", path, e.code || e.message); });
    }
    function save() {
      var s = game.s, keep = Object.assign({}, s, { members: undefined, ui: undefined });
      put("public", room(code, "public"), { entryOpen: s.entryOpen, groupCount: s.groupCount, view: JSON.stringify(game.publicView()) });
      put("state", priv + "/rooms/" + code, { state: JSON.stringify(keep) });
      put("class", priv + "/classes/" + code, {
        members: Object.keys(s.members).length,
        label: !s.day ? "대기 중" : s.day + "일차 " + (s.phase === "final" ? "끝남" : s.phase === "lobby" ? "대기 중" : "진행 중")
      });
    }

    // 같은 모둠에 같은 별명이 또 들어오면 교사에게 묻는다 (참가자 ID는 들어온 순서대로 정렬된다)
    function linkReqs() {
      var first = {}, out = [], skip = game.s.notDup || {};
      Object.keys(raw).sort().forEach(function (id) {
        var m = raw[id], key = m.group + "/" + m.name;
        if (!first[key]) first[key] = id;
        else if (!skip[id]) {
          var p = presence[raw[first[key]].uid];
          out.push({ id: id, oldId: first[key], name: m.name, group: m.group, online: !!(p && p.online),
            points: HW.Scoring.studentTotal(game.s.logs[game.s.day || 1], first[key]) });
        }
      });
      return out;
    }

    // ── 클래스 ──
    function newCode() {
      var c = String(1000 + Math.floor(Math.random() * 9000));
      return fb.ref(room(c)).once("value").then(function (s) { return s.exists() ? newCode() : c; });
    }
    function createClass(inp) {
      var name = inp.value.trim();
      if (!name) { say({ ok: false, reason: "반 이름을 적어 주세요." }); return; }
      loading = "클래스를 만드는 중…"; notice = ""; flush();
      newCode().then(function (c) {
        return fb.ref(priv + "/classes/" + c).set({ name: name, at: fb.TS, members: 0, label: "대기 중" }).then(function () { return openClass(c); });
      }).catch(function (e) { loading = ""; fail(e); });
    }
    function openClass(c) {
      loading = "클래스를 여는 중…"; notice = ""; flush();
      return Promise.all([fb.ref(priv + "/rooms/" + c + "/state").once("value"), fb.ref(room(c, "members")).once("value")]).then(function (r) {
        var g = new HW.Game({ code: c, onChange: schedule });
        if (r[0].val()) Object.assign(g.s, JSON.parse(r[0].val()), { code: c, members: {} });
        code = c; sent = {}; raw = r[1].val() || {}; presence = {};
        g.tableMsg = tableMsg;
        game = g;
        HW.game = g; // 개발자 도구에서 확인용
        applyMembers();
        if (table) g.setTable(table);
        sessionStorage.setItem("hw-class", c);
        loading = "";
        flush(); // 방을 먼저 만든 뒤 접속 표시를 켠다
        L.on(room(c, "members"), function (s) { raw = s.val() || {}; applyMembers(); });
        L.on(room(c, "presence"), function (s) { presence = s.val() || {}; schedule(); });
        stopPresence = fb.presence(room(c, "public/teacher"));
      }).catch(function (e) { loading = ""; game = null; code = null; sessionStorage.removeItem("hw-class"); fail(e); });
    }
    function applyMembers() {
      if (!game) return;
      game.setMembers(Object.keys(raw).sort().map(function (id) { return { id: id, name: raw[id].name, group: raw[id].group }; }));
    }
    function leaveClass() {
      L.off();
      if (stopPresence) stopPresence(true);
      stopPresence = null; game = null; HW.game = null; code = null; raw = {};
      sessionStorage.removeItem("hw-class");
    }
    function endClass() {
      var c = code, n = Object.keys(raw).length, name = (classes && classes[c] && classes[c].name) || c;
      if (!confirm("'" + name + "' 클래스를 종료할까요?\n\n학생 " + n + "명의 명단과 점수·답안 기록이 모두 지워지고, 되돌릴 수 없어요.")) return;
      leaveClass();
      loading = "기록을 지우는 중…"; flush();
      Promise.all([fb.ref(room(c)).remove(), fb.ref(priv + "/rooms/" + c).remove()])
        .then(function () { return fb.ref(priv + "/classes/" + c).remove(); })
        .then(function () { loading = ""; notice = "'" + name + "' 클래스를 종료했어요. 기록을 모두 지웠어요."; flush(); }, function (e) { loading = ""; fail(e); });
    }
    function removeMember(b) {
      var id = b.getAttribute("data-id"), m = raw[id];
      if (!m || !confirm(m.group + "모둠 '" + m.name + "' 학생을 명단에서 뺄까요?\n\n· 모둠이 이미 얻은 점수는 그대로 남아요.\n· 다시 들어오면 새 학생이 되어 개인 점수는 0부터예요.")) return;
      var up = {};
      up["members/" + id] = null; up["logins/" + m.uid] = null; up["presence/" + m.uid] = null;
      fb.ref(room(code)).update(up).catch(fail);
    }
    // 새로 들어온 기기를 기존 참가 기록에 연결한다. 이전 기기는 입장 화면으로 돌아간다.
    function approveLink(b) {
      var r = linkReqs().filter(function (x) { return x.id === b.getAttribute("data-id"); })[0];
      if (!r) return;
      var oldUid = raw[r.oldId].uid, newUid = raw[r.id].uid, up = {};
      up["members/" + r.id] = null;
      up["members/" + r.oldId + "/uid"] = newUid;
      up["logins/" + newUid] = r.oldId;
      if (oldUid !== newUid) { up["logins/" + oldUid] = null; up["presence/" + oldUid] = null; }
      fb.ref(room(code)).update(up).catch(fail);
    }
    function rejectLink(b) {
      var s = game.s;
      s.notDup = s.notDup || {};
      s.notDup[b.getAttribute("data-id")] = true;
      game.changed();
    }

    // ── 순위표: 한 번 올리면 교사 전용 자리에 저장되고, 다음부터는 저절로 불러온다 ──
    function loadTable() {
      fb.ref(priv + "/ranks").once("value").then(function (s) {
        var v = s.val();
        if (!v || !v.meta) { tableMsg = "등록 필요"; if (game) game.tableMsg = tableMsg; schedule(); return; }
        table = Object.assign(JSON.parse(v.meta), { ranks: v.data });
        if (game) game.setTable(table);
      }).catch(function (e) { tableMsg = "불러오지 못했어요."; if (game) game.tableMsg = tableMsg; console.warn(e); schedule(); });
    }
    function uploadTable(t) {
      table = t;
      var meta = Object.assign({}, t); delete meta.ranks;
      var g = game, done = g.tableMsg;
      g.tableMsg = "서버에 올리는 중… (화면을 닫지 마세요)"; g.changed();
      fb.ref(priv + "/ranks").set({ meta: JSON.stringify(meta), data: t.ranks }).then(function () { g.tableMsg = done; g.changed(); },
        function (e) { g.tableMsg = "이 기기에서는 쓸 수 있지만 서버에 저장하지 못했어요. 다시 등록해 주세요."; console.warn(e); g.changed(); });
    }

    HW.wire.teacher(function () { return game; }, say, {
      login: function () { notice = ""; fb.loginTeacher().catch(fail); },
      logout: function () { fb.logout().then(function () { location.reload(); }); },
      openClass: function (b) { openClass(b.getAttribute("data-code")); },
      closeClass: function () { leaveClass(); notice = ""; flush(); },
      endClass: endClass, removeMember: removeMember, approveLink: approveLink, rejectLink: rejectLink, tableLoaded: uploadTable
    });
    HW.wire.onForm({ createClass: createClass });

    fb.onConnected(function (on) { online = on; if (game) schedule(); });
    fb.auth.onAuthStateChanged(function (u) {
      if (!u) { uid = null; needLogin = true; loading = ""; flush(); return; }
      if (uid === u.uid) return;
      uid = u.uid; priv = "teacherPrivate/" + uid; loading = "교사 권한을 확인하는 중…"; needLogin = false; flush();
      // 교사 전용 자리를 읽을 수 있으면 교사다 (판단은 보안 규칙이 한다)
      fb.ref(priv + "/classes").once("value").then(function (s) {
        classes = s.val() || {};
        fb.ref(priv + "/classes").on("value", function (x) { classes = x.val() || {}; if (!game) schedule(); });
        loadTable();
        var last = sessionStorage.getItem("hw-class");
        if (last && classes[last]) return openClass(last); // 새로고침하면 보던 클래스로
        loading = ""; flush();
      }).catch(function (e) { fail(e); needLogin = true; loading = ""; uid = null; flush(); if (denied(e)) fb.logout(); });
    });
    setInterval(function () { if (game) game.tick(); }, 250);
    flush();
  }

  // ════════ 전광판 · 학생: 공개 상태 받기 ════════
  function readPublic(v) {
    if (!v || !v.view) return null;
    return Object.assign(JSON.parse(v.view), { groupCount: v.groupCount, entryOpen: v.entryOpen, teacherOnline: !!(v.teacher && v.teacher.online) });
  }
  function anon(cb) {
    fb.auth.onAuthStateChanged(function (u) {
      if (u) { cb(u); return; }
      fb.loginAnon().catch(function (e) { cb(null, fb.errText(e)); });
    });
  }

  function board() {
    var code = sessionStorage.getItem("hw-board") || "", user = null, err = "", pub = null, L = new Listeners();
    function draw() {
      if (pub) HW.setState(pub);
      else if (code && !err) HW.setState({ phase: "idle", phaseLabel: "연결하는 중", ranking: [] });
      else HW.setState({ needCode: { err: err } });
    }
    function listen() {
      L.off(); pub = null; err = "";
      if (user && code) {
        L.on(room(code, "public"), function (s) {
          pub = readPublic(s.val());
          if (pub) sessionStorage.setItem("hw-board", code);
          else { err = "이 코드의 클래스가 없어요."; sessionStorage.removeItem("hw-board"); }
          draw();
        }, function (e) { pub = null; err = fb.errText(e); draw(); });
      }
      draw();
    }
    HW.wire.onForm({ boardCode: function (inp) { code = inp.value.trim(); err = ""; if (/^\d{4}$/.test(code)) listen(); else { code = ""; err = "숫자 4자리를 넣어 주세요."; draw(); } } });
    anon(function (u, e) { user = u; if (e) { err = e; draw(); } else listen(); });
    draw();
  }

  function student() {
    var store = PER_TAB ? sessionStorage : localStorage;
    var join = { code: store.getItem("hw-code") || "", group: null, name: "", err: "", needCode: true };
    var user = null, code = "", pub = null, pid, me = null, stopPresence = null, L = new Listeners(), busy = false;
    var joined = ""; // 이 화면에서 입장했던 코드. 종료 때 명단이 먼저 지워져도 "수업이 끝났어요"를 보여 준다

    function draw() {
      if (me && pub) {
        HW.setState(Object.assign({}, pub, { me: { joined: true, name: me.name, group: me.group } }));
        return;
      }
      join.needCode = !pub;
      if (pub && join.group > pub.groupCount) join.group = null;
      HW.setState({ groupCount: pub && pub.groupCount, me: { joined: false, join: join } });
    }
    function leave() { if (stopPresence) stopPresence(); stopPresence = null; me = null; pid = null; }

    // 코드 4자리를 넣으면 그 방의 모둠 수를 보고, 이미 입장한 기기면 바로 이어진다
    function enter(c) {
      if (c === code) return;
      L.off(); leave();
      code = c; pub = null; pid = undefined;
      if (!user || !/^\d{4}$/.test(c)) { code = ""; draw(); return; }
      L.on(room(c, "public"), function (s) {
        pub = readPublic(s.val());
        if (!pub) { join.err = joined === c ? "수업이 끝났어요. 참여해 줘서 고마워요!" : "입장 코드가 맞지 않아요."; store.removeItem("hw-code"); }
        draw();
      }, function (e) { join.err = fb.errText(e); draw(); });
      L.on(room(c, "logins/" + user.uid), function (s) {
        var id = s.val(), had = !!me;
        if (id === pid) return;
        leave(); pid = id;
        if (!id) {
          if (had && !busy && pub) join.err = "명단에서 빠졌거나 다른 기기로 연결됐어요. 다시 입장해 주세요.";
          draw(); return;
        }
        if (!busy) load(c, id); // 입장 요청 중이면 서버가 확정한 뒤에 연다
      });
    }
    function load(c, id) {
      fb.ref(room(c, "members/" + id)).once("value").then(function (m) {
        if (pid !== id || code !== c || me || !m.exists()) return;
        me = m.val(); joined = c; join.err = ""; store.setItem("hw-code", c);
        stopPresence = fb.presence(room(c, "presence/" + user.uid));
        draw();
      }).catch(function (e) { join.err = fb.errText(e); draw(); });
    }
    function read() {
      var c = document.getElementById("joinCode"), n = document.getElementById("joinName");
      if (c) join.code = c.value.trim();
      if (n) join.name = n.value.trim();
    }
    document.addEventListener("input", function (e) {
      if (e.target.id !== "joinCode") return;
      read(); join.err = "";
      enter(/^\d{4}$/.test(join.code) ? join.code : "");
    });
    HW.wire.onAction({
      pickGroup: function (b) { read(); join.group = +b.getAttribute("data-group"); draw(); },
      chooseAnswer: function () { alert("아직 준비 중인 기능이에요."); }
    });
    HW.wire.onForm({
      join: function () {
        read();
        if (busy) return;
        join.err = !/^\d{4}$/.test(join.code) ? "입장 코드 숫자 4자리를 넣어 주세요." : !user ? "연결하는 중이에요. 잠시 뒤 다시 눌러 주세요." :
          !pub ? "입장 코드가 맞지 않아요." : !pub.entryOpen ? "지금은 입장이 잠겨 있어요. 선생님께 말씀해 주세요." :
          !join.group ? "모둠을 골라 주세요." : !join.name ? "별명이나 번호를 적어 주세요." : "";
        if (join.err) { draw(); return; }
        var id = fb.ref(room(code, "members")).push().key, up = {};
        up["members/" + id] = { name: join.name, group: join.group, uid: user.uid };
        up["logins/" + user.uid] = id;
        var c = code;
        busy = join.busy = true;
        draw();
        fb.ref(room(c)).update(up).then(function () { busy = join.busy = false; draw(); if (pid) load(c, pid); }, function (e) {
          busy = join.busy = false; leave();
          join.err = denied(e) ? "입장하지 못했어요. 선생님께 말씀해 주세요." : fb.errText(e);
          draw();
        });
      },
      answer: function () { alert("아직 준비 중인 기능이에요."); },
      hint: function () { alert("아직 준비 중인 기능이에요."); }
    });
    anon(function (u, e) {
      if (e) { join.err = e; draw(); return; }
      user = u;
      var typed = document.getElementById("joinCode");
      enter((typed && typed.value.trim()) || join.code);
    });
    draw();
  }

  HW.online = {
    start: function () {
      window.addEventListener("hashchange", function () { location.reload(); });
      var r = HW.route();
      if (!window.firebase) {
        document.getElementById("app").innerHTML = '<div class="phone"><div class="notice">인터넷에 연결되지 않았어요. 연결을 확인하고 새로고침해 주세요.</div></div>';
        return;
      }
      fb.connect(r, PER_TAB && r !== "teacher").then(function () { ({ teacher: teacher, board: board, student: student })[r](); });
    }
  };
})(window.HW);
