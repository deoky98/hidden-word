// 히든 워드 — 로컬 모드 (인터넷 없이 시험용, 주소에 ?local 을 붙였을 때만)
// 같은 브라우저에서 연 탭끼리 BroadcastChannel 로 주고받는다.
//   교사 탭(#teacher): 게임을 진행하고 상태를 보낸다.
//   전광판 탭(#board)·학생 탭(주소 끝 없음): 상태를 받아 그리고, 학생 동작을 교사 탭에 보낸다.
// 실제 수업에서는 online.js 가 같은 일을 Firebase로 한다.
(function (HW) {
  var CH = "hidden-word-local";
  var TEST = /[?&]test/.test(location.search);
  var ch = null;

  function onAction(handlers) {
    document.addEventListener("click", function (e) {
      var b = e.target.closest("[data-action]");
      if (b && !b.disabled && handlers[b.getAttribute("data-action")]) handlers[b.getAttribute("data-action")](b);
    });
  }
  function onForm(handlers) {
    document.addEventListener("submit", function (e) {
      var f = e.target.closest("[data-form]");
      if (!f) return;
      e.preventDefault();
      var h = handlers[f.getAttribute("data-form")];
      if (h) h(f.querySelector("input"));
    });
  }

  // 교사 화면의 버튼·입력칸을 게임 동작에 잇는다 (로컬·온라인 모드가 함께 씀)
  function wireTeacher(game, say, extra) {
    function later(what) { return function () { say({ ok: false, reason: what + "은(는) 이후 단계에서 연결합니다." }); }; }
    var acts = {
      toggleEntry: function () { say(game().toggleEntry()); },
      setGroups: function (b) { say(game().setGroupCount(+b.getAttribute("data-n"))); },
      setRounds: function (b) { say(game().setRounds(+b.getAttribute("data-n"))); },
      uploadTable: function () {
        var inp = document.createElement("input");
        inp.type = "file"; inp.accept = ".json";
        inp.onchange = function () {
          var f = inp.files[0];
          if (!f) return;
          game().tableMsg = "읽는 중…"; game().changed();
          var rd = new FileReader();
          rd.onload = function () {
            try {
              var table = JSON.parse(rd.result), r = game().setTable(table);
              say(r);
              if (r.ok && extra && extra.tableLoaded) extra.tableLoaded(table);
            } catch (err) { game().tableMsg = "순위표 파일을 읽지 못했어요."; game().changed(); }
          };
          rd.readAsText(f);
        };
        inp.click();
      },
      removeMember: function (b) {
        var m = game().s.members[b.getAttribute("data-id")];
        if (m && confirm(m.name + " 학생을 명단에서 뺄까요?")) say(game().removeMember(b.getAttribute("data-id")));
      },
      startDay1: function () {
        if (Object.keys(game().s.logs[1]).length && !confirm("1일차를 처음부터 다시 시작할까요?\n\n지금까지의 1일차 점수가 지워져요. 하던 게임을 계속하려면 [취소]를 누르고 [이어하기]를 눌러 주세요.")) return;
        say(game().startDay(1));
      },
      startDay2: function () {
        if (game().s.day === 1 && !confirm("2일차를 시작할까요?\n\n· 명단은 그대로 남아요.\n· 2일차 점수는 0부터 시작해요.\n· 1일차 기록은 지워지지 않지만, 이 화면에서 1일차로 되돌아갈 수는 없어요.")) return;
        if (game().s.day === 2 && !confirm("2일차를 처음부터 다시 시작할까요?\n\n지금까지의 2일차 점수가 지워져요. 하던 게임을 계속하려면 [취소]를 누르고 [이어하기]를 눌러 주세요.")) return;
        say(game().startDay(2));
      },
      practice: function () { say(game().startPractice()); },
      pickAnswer: function (b) { say(game().pickAnswer(b.getAttribute("data-word"))); },
      startProblem: function () { say(game().startProblem()); },
      undo: function () { say(game().undo()); },
      skip: function () { say(game().skip()); },
      toDiscuss: function () { say(game().toDiscuss()); },
      toSubmit: function () { say(game().toSubmit()); },
      closeNow: function () { say(game().closeNow()); },
      retry: function () { say(game().retry()); },
      reveal: function () { say(game().reveal()); },
      next: function () { say(game().next()); },
      finish: function () { if (confirm("오늘 게임을 끝내고 최종 순위를 보여 줄까요?")) say(game().finish(false)); },
      lastFullRound: function () { say(game().finish(true)); },
      holdRedo: function () { say(game().holdRedo()); },
      holdScore: function () { say(game().holdScore()); },
      holdVoid: function () { say(game().holdVoid()); },
      changeRep: function (b) { say(game().changeRep(+b.getAttribute("data-group"))); },
      forcePick: function () { say(game().forcePick()); },
      startPresent: function () { say(game().startPresent()); },
      autoHintNow: function () { say(game().autoHintNow()); },
      backLobby: function () { say(game().backLobby()); },
      toggleAnswer: function () { game().s.ui.showAnswer = !game().s.ui.showAnswer; game().changed(); },
      rulesDay1: later("규칙 안내"), rulesDay2: later("규칙 안내"), resumeDay: function () { say(game().resumeDay()); },
      endClass: later("클래스 종료"), takeControl: later("진행 권한"), approveLink: later("기기 연결"), rejectLink: later("기기 연결")
    };
    for (var k in extra) acts[k] = extra[k];
    onAction(acts);
    onForm({
      trial: function (inp) { game().trial(inp.value); },
      guess: function (inp) { var r = game().guess(inp.value); if (r.ok) inp.value = ""; }
    });
    document.addEventListener("change", function (e) {
      if (e.target.getAttribute("data-change") === "setLaps") game().setLaps(+e.target.value);
    });
  }
  HW.wire = { onAction: onAction, onForm: onForm, teacher: wireTeacher };

  // ════════ 교사 탭 ════════
  function teacher() {
    var game = new HW.Game({ onChange: schedule });
    HW.game = game; // 개발자 도구에서 확인용
    var waiting = false;
    function schedule() { if (!waiting) { waiting = true; setTimeout(flush, 0); } }
    function flush() {
      waiting = false;
      HW.setState(game.teacherView());
      var students = {};
      Object.keys(game.s.members).forEach(function (pid) { students[pid] = game.studentView(pid); });
      ch.postMessage({ type: "state", pub: game.publicView(), students: students });
    }
    function say(r) { game.s.ui.notice = r && r.ok === false ? r.reason : ""; game.changed(); }
    HW.wire.teacher(function () { return game; }, say);

    // 학생 탭에서 온 요청
    ch.onmessage = function (e) {
      var m = e.data, r;
      if (m.type === "hello") { flush(); return; }
      if (m.type === "join") r = game.join(m.code, m.name, m.group);
      else if (m.type === "answer") r = game.submitAnswer(m.pid, m.word);
      else if (m.type === "hint") r = game.hint(m.pid, m.word);
      else if (m.type === "choose") r = game.choose(m.pid, m.word);
      else return;
      ch.postMessage({ type: "res", reqId: m.reqId, r: r });
    };

    setInterval(function () { game.tick(); }, 250);
    setInterval(flush, 2000); // 살아 있다는 신호 (끊기면 전광판·학생에 '잠시 멈춤')
    flush();
    if (TEST) loadScript("dev/bots.js");
  }

  // ════════ 전광판 · 학생 탭 ════════
  function follower(isStudent) {
    var last = null, lastAt = 0;
    var pid = sessionStorage.getItem("hw-pid");
    var join = { code: "", group: null, name: "", err: "" };
    var local = { key: "", submit: null, hintErr: "", hintPending: false };
    var waits = {};

    function send(msg, cb) {
      msg.reqId = Math.random().toString(36).slice(2);
      waits[msg.reqId] = cb;
      ch.postMessage(msg);
      setTimeout(function () {
        if (waits[msg.reqId]) { delete waits[msg.reqId]; cb({ ok: false, reason: "선생님 화면과 연결되지 않아요.", timeout: true }); }
      }, 3000);
    }

    function draw() {
      var online = last && Date.now() - lastAt < 6000;
      if (!isStudent) {
        HW.setState(last ? Object.assign({}, last.pub, { teacherOnline: online }) : { phase: "idle", phaseLabel: "선생님 화면을 기다리는 중", teacherOnline: false });
        return;
      }
      var v = last && pid && last.students[pid];
      if (!v) {
        HW.setState(Object.assign({}, last ? last.pub : {}, { me: { joined: false, join: join } }));
        return;
      }
      v = Object.assign({}, v, { teacherOnline: online });
      var key = [v.phase, v.problemNo, v.round, v.presenterGroup, v.attempt].join("/");
      if (key !== local.key) { local = { key: key, submit: null, hintErr: "", hintPending: false }; }
      var me = v.me = Object.assign({}, v.me);
      if (!me.submit && local.submit) me.submit = local.submit;
      me.hintErr = local.hintErr; me.hintPending = local.hintPending;
      HW.setState(v);
    }

    ch.onmessage = function (e) {
      var m = e.data;
      if (m.type === "state") { last = m; lastAt = Date.now(); draw(); }
      else if (m.type === "res" && waits[m.reqId]) { var cb = waits[m.reqId]; delete waits[m.reqId]; cb(m.r); }
    };
    setInterval(draw, 2000);

    if (isStudent) {
      onAction({
        pickGroup: function (b) { join.group = +b.getAttribute("data-group"); readJoin(); draw(); },
        chooseAnswer: function (b) {
          send({ type: "choose", pid: pid, word: b.getAttribute("data-word") }, function (r) { if (!r.ok) alert(r.reason); });
        }
      });
      onForm({
        join: function () {
          readJoin();
          join.err = "";
          send({ type: "join", code: join.code, name: join.name, group: join.group }, function (r) {
            if (r.ok) { pid = r.pid; sessionStorage.setItem("hw-pid", pid); }
            else join.err = r.timeout ? "선생님 화면(교사용)이 열려 있지 않아요." : r.reason;
            draw();
          });
        },
        answer: function (inp) {
          var word = inp.value;
          local.submit = { state: "sending", word: word };
          draw();
          send({ type: "answer", pid: pid, word: word }, function (r) {
            if (r.ok || r.done) local.submit = null;              // 서버(교사 기기)에 저장된 상태를 따른다
            else if (r.closed) local.submit = { state: "closed" };
            else if (r.timeout) local.submit = { state: "fail", word: word };
            else local.submit = { state: "", err: r.reason };     // 무효 입력: 다시 입력
            draw();
            var el = document.getElementById("answerInput");
            if (el && !el.disabled && local.submit && local.submit.err) { el.value = word; el.focus(); }
          });
        },
        hint: function (inp) {
          var word = inp.value;
          local.hintPending = true; local.hintErr = "";
          draw();
          send({ type: "hint", pid: pid, word: word }, function (r) {
            local.hintPending = false;
            local.hintErr = r.ok ? "" : r.reason;
            var el = document.getElementById("hintInput");
            draw();
            el = document.getElementById("hintInput");
            if (el && !el.disabled) { el.value = r.ok ? "" : word; el.focus(); }
          });
        }
      });
    }
    function readJoin() {
      var c = document.getElementById("joinCode"), n = document.getElementById("joinName");
      if (c) join.code = c.value.trim();
      if (n) join.name = n.value.trim();
    }

    ch.postMessage({ type: "hello" });
    draw();
  }

  function loadScript(src) { var s = document.createElement("script"); s.src = src; document.body.appendChild(s); }

  HW.local = {
    start: function () {
      ch = new BroadcastChannel(CH);
      window.addEventListener("hashchange", function () { location.reload(); });
      var r = HW.route();
      if (r === "teacher") teacher();
      else follower(r === "student");
    }
  };
})(window.HW);
