// 히든 워드 — 게임 진행 (진행 권한을 가진 교사 기기에서만 돈다)
// 통신과 관계없이 "상태 + 동작"만 담는다. 4단계에서 Firebase가 이 동작들을 부르고 결과를 저장한다.
// 모든 동작은 { ok: true, ... } 또는 { ok: false, reason } 을 돌려준다.
(function (HW) {
  var SC = HW.Scoring;
  var T = HW.TIMES = { TURN: 15000, DISCUSS: 120000, SUBMIT: 20000, PICK: 60000, HINT: 60000, GUESS: 60000, GRACE: 2000 };
  var MAX_HINTS = 5;
  // 2일차 후보는 6모둠 × 2라운드로 준비되어 있다. 7·8모둠은 2라운드용 묶음을 1라운드에 당겨 쓴다.
  // (1라운드 후보와 자동·예비 힌트가 겹치지 않는 묶음만 고름: tests/step3_test.html 에서 확인)
  var EXTRA_SET = { 7: 1, 8: 3 };

  function fail(reason, extra) { var r = { ok: false, reason: reason }; for (var k in extra) r[k] = extra[k]; return r; }
  var OK = { ok: true };

  function Game(opts) {
    opts = opts || {};
    this.now = opts.now || HW.now;
    this.onChange = opts.onChange || function () {};
    this.table = null;
    this.tableMsg = "";
    this.seq = 0;
    this.s = {
      code: opts.code || String(1000 + Math.floor(Math.random() * 9000)),
      entryOpen: true,
      groupCount: 6, rounds: 2, // 모둠 수(2~8), 2일차 라운드 수
      members: {},      // 참가자ID → { name, group, joinedAt }
      reps: {},         // 모둠 → 대표 참가자ID (2일차)
      day: 0, phase: "lobby", practice: false,
      problemNo: 0, nextStart: 0,
      used: [],         // 1일차에 이미 쓴 정답
      logs: { 1: {}, 2: {} },
      prep: null,       // 1일차 문제 준비 { answer, laps }
      prob: null,       // 진행 중인 문제
      d2: null,         // 2일차 { round, picks, order, idx }
      result: null, final: null,
      ui: { flash: null, inputErr: "", trial: null, notice: "", showAnswer: true }
    };
  }
  var P = Game.prototype;

  P.changed = function () { this.seq++; this.onChange(this); };

  // ── 순위표 ───────────────────────────────────────────
  P.setTable = function (table) {
    var v = HW.verifyTable(table);
    if (!v.ok) { this.table = null; this.tableMsg = v.reason; this.changed(); return v; }
    this.table = table;
    this.tableMsg = "준비됨 (" + table.version + ")";
    this.s.rounds = Math.min(this.s.rounds, this.maxRounds());
    this.changed();
    return OK;
  };
  P.sim = function (answer, id) { return HW.similarity(this.table, answer, id); };

  // ── 모둠 수 · 라운드 수 (대기실에서만) ───────────────────
  // 2라운드는 모든 모둠의 2라운드 후보가 있을 때만 할 수 있다
  P.maxRounds = function () {
    var n = this.s.groupCount, t = this.table;
    if (n <= 6) return 2;
    return HW.groupList(n).every(function (g) {
      return g <= 6 || (t && [1, 2].every(function (r) {
        return t.day2.some(function (c) { return c.round === r && c.group === g; });
      }));
    }) ? 2 : 1;
  };
  P.candsFor = function (r, g) {
    function pick(rr, gg) { return function (c) { return c.round === rr && c.group === gg; }; }
    var own = this.table.day2.filter(pick(r, g));
    return own.length || r !== 1 || !EXTRA_SET[g] ? own : this.table.day2.filter(pick(2, EXTRA_SET[g]));
  };
  P.setGroupCount = function (n) {
    var s = this.s, self = this;
    if (s.phase !== "lobby") return fail("게임을 시작한 뒤에는 모둠 수를 바꿀 수 없어요.");
    if (!(n >= HW.MIN_GROUPS && n <= HW.MAX_GROUPS) || n % 1) return fail("모둠 수는 " + HW.MIN_GROUPS + "~" + HW.MAX_GROUPS + " 중에서 골라 주세요.");
    var busy = HW.groupList(HW.MAX_GROUPS).filter(function (g) { return g > n && self.membersOf(g).length; });
    if (busy.length) return fail(busy.join(", ") + "모둠에 학생이 있어 줄일 수 없어요. 학생을 먼저 명단에서 빼고 다른 모둠으로 다시 들어오게 해 주세요.");
    s.groupCount = n;
    s.rounds = n > 6 ? 1 : 2; // 7모둠부터는 시간이 빠듯해 1라운드가 기본
    this.changed();
    return OK;
  };
  P.setRounds = function (r) {
    if (this.s.phase !== "lobby") return fail("게임을 시작한 뒤에는 라운드 수를 바꿀 수 없어요.");
    if (r !== 1 && r !== 2) return fail("라운드 수는 1 또는 2예요.");
    if (r > this.maxRounds()) return fail("2라운드를 하려면 후보 단어가 더 필요해요.");
    this.s.rounds = r;
    this.changed();
    return OK;
  };

  // ── 명단 ─────────────────────────────────────────────
  P.groupsWithMembers = function () {
    var m = this.s.members, set = {};
    Object.keys(m).forEach(function (pid) { set[m[pid].group] = 1; });
    return HW.groupList(this.s.groupCount).filter(function (g) { return set[g]; });
  };
  P.membersOf = function (g) {
    var m = this.s.members;
    return Object.keys(m).filter(function (pid) { return m[pid].group === g; })
      .sort(function (a, b) { return m[a].joinedAt - m[b].joinedAt; });
  };
  P.join = function (code, name, group) {
    var s = this.s;
    name = String(name || "").trim();
    group = +group;
    if (String(code) !== s.code) return fail("입장 코드가 맞지 않아요.");
    if (!s.entryOpen) return fail("지금은 입장이 잠겨 있어요. 선생님께 말씀해 주세요.");
    if (!name) return fail("이름을 입력해 주세요.");
    if (HW.groupList(s.groupCount).indexOf(group) < 0) return fail("모둠을 골라 주세요.");
    // (같은 이름·모둠이 이미 있으면 5단계에서 '기존 학생과 연결'을 교사에게 묻는다. 지금은 그대로 이어 준다)
    var same = Object.keys(s.members).filter(function (pid) { return s.members[pid].name === name && s.members[pid].group === group; })[0];
    if (same) return { ok: true, pid: same };
    var pid = "p" + (++this.seq) + Math.random().toString(36).slice(2, 6);
    s.members[pid] = { name: name, group: group, joinedAt: this.seq };
    if (s.day === 2 && !s.reps[group]) s.reps[group] = pid;
    this.changed();
    return { ok: true, pid: pid };
  };
  // 서버에 저장된 명단으로 바꾼다 (온라인 모드)
  P.setMembers = function (list) {
    var s = this.s, self = this;
    s.members = {};
    list.forEach(function (m, i) { s.members[m.id] = { name: m.name, group: m.group, joinedAt: i }; });
    HW.groupList(HW.MAX_GROUPS).forEach(function (g) {
      if (s.reps[g] && !s.members[s.reps[g]]) s.reps[g] = null;
      if (s.day === 2 && !s.reps[g]) s.reps[g] = self.membersOf(g)[0] || null;
    });
    this.changed();
  };
  P.removeMember = function (pid) {
    var s = this.s;
    if (!s.members[pid]) return fail("없는 학생이에요.");
    var g = s.members[pid].group;
    delete s.members[pid];
    if (s.reps[g] === pid) s.reps[g] = this.membersOf(g)[0] || null;
    this.changed();
    return OK;
  };
  P.toggleEntry = function () { this.s.entryOpen = !this.s.entryOpen; this.changed(); return OK; };

  // ── 차시 시작 ─────────────────────────────────────────
  P.startDay = function (day) {
    var s = this.s;
    if (!this.table) return fail("순위표를 먼저 등록해 주세요.");
    if (day === 2 && this.groupsWithMembers().length < 2) return fail("2일차는 모둠이 2개 이상 있어야 해요.");
    if (day === 1 && !this.groupsWithMembers().length) return fail("입장한 학생이 없어요.");
    s.day = day; s.logs[day] = {}; s.result = null; s.final = null; s.prob = null;
    s.practice = false; s.problemNo = 0; s.nextStart = 0;
    if (day === 1) { s.used = []; this.toPrep(false); }
    else {
      var self = this;
      this.groupsWithMembers().forEach(function (g) {
        if (!s.reps[g] || !s.members[s.reps[g]]) s.reps[g] = self.membersOf(g)[0];
      });
      s.d2 = { round: 0 };
      this.startRound(1);
    }
    this.changed();
    return OK;
  };
  // 대기실에서 하던 차시로 돌아간다. 점수와 사용한 정답은 그대로 둔다.
  P.resumeDay = function () {
    var s = this.s;
    if (s.phase !== "lobby") return fail("대기실에서만 이어 할 수 있어요.");
    if (!this.table) return fail("순위표를 먼저 등록해 주세요.");
    if (!this.groupsWithMembers().length) return fail("입장한 학생이 없어요.");
    if (!s.day) return fail("아직 시작한 차시가 없어요. [1일차 시작]을 눌러 주세요.");
    if (s.day === 1) this.toPrep(false);
    else {
      var d = s.d2;
      if (!d.order || !d.order.length) this.startRound(d.round || 1); // 정답 고르기를 끝내지 않은 라운드
      else {
        while (d.idx < d.order.length && s.logs[2]["r" + d.round + "g" + d.order[d.idx]]) d.idx++;
        if (d.idx < d.order.length) this.startHint(); // 채점하지 않은 출제부터
        else if (d.round < s.rounds) this.startRound(d.round + 1);
        else { d.idx = d.order.length - 1; return fail("2일차 출제가 모두 끝났어요."); }
      }
    }
    s.final = null;
    this.changed();
    return OK;
  };
  P.startPractice = function () {
    if (!this.table) return fail("순위표를 먼저 등록해 주세요.");
    if (!this.groupsWithMembers().length) return fail("입장한 학생이 없어요.");
    // 연습은 점수 기록을 건드리지 않는다. 2일차를 시작한 뒤에는 1일차로 되돌아가지 않도록 막는다
    if (this.s.day === 2) return fail("2일차를 시작한 뒤에는 연습 문제를 낼 수 없어요. 계속하려면 [이어하기]를 눌러 주세요.");
    this.s.day = 1;
    this.toPrep(true);
    this.changed();
    return OK;
  };

  // ════════════════ 1일차 ════════════════
  P.toPrep = function (practice) {
    var s = this.s;
    s.phase = "day1-prep"; s.practice = !!practice; s.prob = null; s.result = null;
    s.prep = { answer: null, laps: 1 };
    s.ui.trial = null; s.ui.flash = null; s.ui.inputErr = "";
  };
  P.pickAnswer = function (word) {
    var s = this.s;
    if (s.phase !== "day1-prep") return fail("문제 준비 중에만 고를 수 있어요.");
    if (this.table.day1.indexOf(word) < 0) return fail("후보에 없는 단어예요.");
    if (s.used.indexOf(word) >= 0) return fail("이미 사용한 정답이에요.");
    s.prep.answer = word;
    s.ui.trial = null;
    this.changed();
    return OK;
  };
  P.trial = function (raw) {
    var s = this.s;
    if (!s.prep || !s.prep.answer) { s.ui.trial = { err: "정답을 먼저 골라 주세요." }; this.changed(); return fail(s.ui.trial.err); }
    var c = HW.checkWord(raw);
    if (!c.ok) { s.ui.trial = { err: c.reason }; this.changed(); return c; }
    var r = this.sim(s.prep.answer, c.id);
    s.ui.trial = { word: c.word, score: r.score, rank: r.rank };
    this.changed();
    return { ok: true, score: r.score, rank: r.rank };
  };
  P.setLaps = function (n) { if (this.s.prep) this.s.prep.laps = n === 2 ? 2 : 1; return OK; };

  P.startProblem = function () {
    var s = this.s;
    if (s.phase !== "day1-prep") return fail("문제 준비 중이 아니에요.");
    if (!s.prep.answer) return fail("정답을 먼저 골라 주세요.");
    var groups = this.groupsWithMembers();
    if (!groups.length) return fail("입장한 학생이 없어요.");
    var start = s.nextStart % groups.length;
    s.nextStart++; // 첫 모둠은 문제마다 돌아간다
    if (!s.practice) s.problemNo++;
    s.used.push(s.prep.answer);
    s.prob = {
      key: s.practice ? null : "p" + s.problemNo,
      answer: s.prep.answer, laps: s.prep.laps,
      order: groups.slice(start).concat(groups.slice(0, start)),
      ptr: 0, limit: s.prep.laps * groups.length,
      hints: [], events: [], attempt: 1, firstCount: 0,
      attemptStart: 0, answers: { 1: {}, 2: {} }, deadline: 0
    };
    s.phase = "day1-words";
    s.prob.deadline = this.now() + T.TURN;
    s.ui.flash = null; s.ui.inputErr = "";
    this.changed();
    return OK;
  };
  P.turnGroup = function () {
    var p = this.s.prob;
    if (!p || p.ptr >= p.limit) return null;
    return p.order[p.ptr % p.order.length];
  };
  // 교사가 모둠이 말한 단어를 입력
  P.guess = function (raw) {
    var s = this.s, p = s.prob;
    if (s.phase !== "day1-words") return fail("지금은 단어를 입력하는 단계가 아니에요.");
    var g = this.turnGroup();
    if (!g) return this.inputErr("차례가 모두 끝났어요. 상의를 시작해 주세요.");
    var c = HW.checkWord(raw, p.hints.map(function (h) { return h.word; }));
    if (!c.ok) return this.inputErr(c.reason);
    var r = this.sim(p.answer, c.id);
    var hint = { word: c.word, score: r.score, rank: r.rank, group: g, at: this.now() };
    p.hints.push(hint);
    p.events.push({ type: "word", group: g });
    p.ptr++;
    s.ui.inputErr = "";
    s.ui.flash = hint;
    if (c.word === p.answer) { this.finishDay1(this.membersOf(g), g); this.changed(); return { ok: true, correct: true, score: 100 }; }
    p.deadline = this.now() + T.TURN;
    this.changed();
    return { ok: true, score: r.score, rank: r.rank };
  };
  P.inputErr = function (reason) { this.s.ui.inputErr = reason; this.changed(); return fail(reason); };
  P.skip = function () {
    var s = this.s, p = s.prob;
    if (s.phase !== "day1-words") return fail("지금은 건너뛸 수 없어요.");
    var g = this.turnGroup();
    if (!g) return fail("차례가 모두 끝났어요.");
    p.events.push({ type: "skip", group: g });
    p.ptr++;
    p.deadline = this.now() + T.TURN;
    s.ui.flash = null; s.ui.inputErr = "";
    this.changed();
    return OK;
  };
  P.undo = function () {
    var s = this.s, p = s.prob;
    if (s.phase !== "day1-words") return fail("지금은 취소할 수 없어요.");
    if (p.events.length <= p.attemptStart) return fail("취소할 입력이 없어요.");
    var e = p.events.pop();
    if (e.type === "word") p.hints.pop();
    p.ptr--;
    p.deadline = this.now() + T.TURN;
    s.ui.flash = null; s.ui.inputErr = "";
    this.changed();
    return OK;
  };
  P.toDiscuss = function () {
    var s = this.s, p = s.prob;
    if (s.phase !== "day1-words") return fail("단어 제시 단계가 아니에요.");
    if (p.attempt === 1) p.firstCount = p.hints.length;
    s.phase = "day1-discuss";
    p.deadline = this.now() + T.DISCUSS;
    s.ui.flash = null;
    this.changed();
    return OK;
  };
  P.toSubmit = function () {
    var s = this.s;
    if (s.phase !== "day1-discuss") return fail("상의 단계가 아니에요.");
    s.phase = "day1-submit";
    s.prob.deadline = this.now() + T.SUBMIT;
    this.changed();
    return OK;
  };

  // ── 개인 답안 (1일차 제출 · 2일차 맞히기 공통) ─────────────
  P.canAnswer = function (pid) {
    var s = this.s, m = s.members[pid];
    if (!m) return false;
    if (s.phase === "day1-submit") return true;
    if (s.phase === "day2-guess") return m.group !== s.prob.presenter;
    return false;
  };
  P.submitAnswer = function (pid, raw) {
    var s = this.s, p = s.prob;
    if (!s.members[pid]) return fail("참가자 정보를 찾을 수 없어요.");
    if (s.phase !== "day1-submit" && s.phase !== "day2-guess") return fail("지금은 제출 시간이 아니에요.", { closed: true });
    if (!this.canAnswer(pid)) return fail("출제 모둠은 답을 내지 않아요.");
    var box = p.answers[p.attempt];
    if (box[pid]) return fail("이미 제출했어요.", { done: true });
    if (this.now() > p.deadline) return fail("제출 시간이 끝났어요.", { closed: true });
    var c = HW.checkWord(raw);
    if (!c.ok) return c;
    box[pid] = { word: c.word, at: this.now() };
    this.changed();
    return { ok: true, word: c.word };
  };
  P.closeNow = function () {
    var s = this.s;
    if (s.phase !== "day1-submit" && s.phase !== "day2-guess") return fail("제출 단계가 아니에요.");
    s.prob.deadline = Math.min(s.prob.deadline, this.now());
    this.changed();
    return OK;
  };
  P.eligible = function () {
    var s = this.s, self = this;
    return Object.keys(s.members).filter(function (pid) {
      return s.phase === "day2-guess" || (s.prob && s.prob.presenter) ? s.members[pid].group !== s.prob.presenter : true;
    }).sort(function (a, b) { return s.members[a].joinedAt - s.members[b].joinedAt; });
  };

  P.gradeDay1 = function () {
    var s = this.s, p = s.prob;
    var box = p.answers[p.attempt];
    var correct = Object.keys(box).filter(function (pid) { return box[pid].word === p.answer; });
    if (correct.length || p.attempt === 2) this.finishDay1(correct, null);
    else s.phase = "day1-nocorrect"; // 정답은 숨긴 채 교사가 재도전·정답 공개를 고른다
  };
  // 채점 확정. 같은 문제를 다시 확정해도 같은 기록으로 덮어쓰므로 점수가 두 번 오르지 않는다.
  P.finishDay1 = function (correctPids, spokenGroup) {
    var s = this.s, p = s.prob, self = this;
    var log = { students: {}, bonus: {}, round: 1 };
    Object.keys(s.members).forEach(function (pid) {
      log.students[pid] = { pts: correctPids.indexOf(pid) >= 0 ? 1 : 0, group: s.members[pid].group };
    });
    if (p.key) s.logs[1][p.key] = log;
    var box = p.answers[p.attempt];
    s.result = {
      answer: p.answer, spokenGroup: spokenGroup, attempt: p.attempt,
      perGroup: this.groupsWithMembers().map(function (g) {
        var mem = self.membersOf(g);
        var c = mem.filter(function (pid) { return log.students[pid].pts; }).length;
        return { group: g, correct: c, total: mem.length, points: c };
      }),
      dist: spokenGroup ? [] : SC.dist(box, p.answer),
      bonusText: spokenGroup ? spokenGroup + "모둠이 말한 단어가 정답! 모둠원 모두 1점씩" : "",
      myAnswers: spokenGroup ? {} : box, correct: correctPids
    };
    s.phase = "result";
  };
  P.retry = function () {
    var s = this.s, p = s.prob;
    if (s.phase !== "day1-nocorrect") return fail("재도전할 수 없는 단계예요.");
    p.attempt = 2;
    var add = Math.floor(p.firstCount / 2);
    p.limit = p.ptr + add; // 다음 순번부터 이어 간다
    p.attemptStart = p.events.length;
    if (add === 0) { s.phase = "day1-discuss"; p.deadline = this.now() + T.DISCUSS; }
    else { s.phase = "day1-words"; p.deadline = this.now() + T.TURN; }
    s.ui.flash = null;
    this.changed();
    return { ok: true, add: add };
  };
  P.reveal = function () {
    if (this.s.phase !== "day1-nocorrect") return fail("지금은 정답을 공개할 수 없어요.");
    this.finishDay1([], null);
    this.changed();
    return OK;
  };

  // ════════════════ 2일차 ════════════════
  P.startRound = function (r) {
    var s = this.s, self = this;
    s.d2.round = r; s.d2.picks = {}; s.d2.idx = 0; s.d2.order = [];
    this.groupsWithMembers().forEach(function (g) {
      s.d2.picks[g] = {
        cands: self.candsFor(r, g),
        chosen: null
      };
    });
    s.prob = null; s.result = null;
    s.phase = "day2-pick";
    s.d2.deadline = this.now() + T.PICK;
  };
  P.choose = function (pid, word) {
    var s = this.s, m = s.members[pid];
    if (s.phase !== "day2-pick") return fail("지금은 정답을 고르는 시간이 아니에요.");
    if (!m || s.reps[m.group] !== pid) return fail("대표만 고를 수 있어요.");
    var pick = s.d2.picks[m.group];
    var c = pick && pick.cands.filter(function (c) { return c.word === word; })[0];
    if (!c) return fail("우리 모둠 후보가 아니에요.");
    pick.chosen = c;
    this.changed();
    return OK;
  };
  P.forcePick = function () {
    var s = this.s;
    if (s.phase !== "day2-pick") return fail("정답 고르기 단계가 아니에요.");
    Object.keys(s.d2.picks).forEach(function (g) { var p = s.d2.picks[g]; if (!p.chosen) p.chosen = p.cands[0]; });
    this.changed();
    return OK;
  };
  P.changeRep = function (g) {
    var s = this.s, mem = this.membersOf(+g);
    if (!mem.length) return fail("그 모둠에 학생이 없어요.");
    var i = mem.indexOf(s.reps[g]);
    s.reps[g] = mem[(i + 1) % mem.length];
    this.changed();
    return OK;
  };
  P.startPresent = function () {
    var s = this.s;
    if (s.phase !== "day2-pick") return fail("정답 고르기 단계가 아니에요.");
    var groups = Object.keys(s.d2.picks).map(Number);
    var waiting = groups.filter(function (g) { return !s.d2.picks[g].chosen; });
    if (waiting.length) return fail(waiting.join(", ") + "모둠이 아직 고르지 않았어요.");
    groups.sort(function (a, b) { return a - b; });
    s.d2.order = s.d2.round === 1 ? groups : groups.reverse();
    s.d2.idx = 0;
    this.startHint();
    this.changed();
    return OK;
  };
  P.startHint = function () {
    var s = this.s, g = s.d2.order[s.d2.idx], c = s.d2.picks[g].chosen;
    s.prob = {
      key: "r" + s.d2.round + "g" + g, presenter: g, cand: c, answer: c.word,
      hints: [], tries: 0, direct: false, auto: false,
      attempt: 1, answers: { 1: {} }, deadline: this.now() + T.HINT
    };
    s.result = null;
    s.phase = "day2-hint";
  };
  // 출제 대표의 힌트 요청. 요청은 받은 순서대로 하나씩 처리한다.
  P.hint = function (pid, raw) {
    var s = this.s, p = s.prob, m = s.members[pid];
    if (s.phase !== "day2-hint") return fail("지금은 힌트를 낼 수 없어요.");
    if (!m || m.group !== p.presenter || s.reps[m.group] !== pid) return fail("출제 모둠 대표만 힌트를 낼 수 있어요.");
    if (p.tries >= MAX_HINTS) return fail("힌트를 모두 썼어요.");
    if (HW.normalize(raw) === p.answer) return fail("정답과 같은 단어는 힌트로 쓸 수 없어요.");
    var c = HW.checkWord(raw, p.hints.map(function (h) { return h.word; }));
    if (!c.ok) return c; // 무효 입력은 횟수를 차감하지 않는다
    var r = this.sim(p.answer, c.id);
    p.hints.push({ word: c.word, score: r.score, rank: r.rank, group: p.presenter, at: this.now() });
    p.tries++;
    if (r.score >= HW.PASS_SCORE) { p.direct = true; this.startGuess(); }
    else if (p.tries >= MAX_HINTS) this.autoHint();
    this.changed();
    return { ok: true, score: r.score, rank: r.rank, passed: p.direct };
  };
  // 자동 힌트: 교사가 검증한 힌트 → 겹치면 예비 힌트 → 그래도 겹치면 남은 단어 중 가장 가까운 것
  P.autoHint = function () {
    var s = this.s, p = s.prob;
    var used = p.hints.map(function (h) { return h.word; });
    var pick = [p.cand.auto, p.cand.spare].filter(function (w) { return w && used.indexOf(w) < 0 && HW.wordId(w) >= 0; })[0];
    if (!pick) {
      var ranks = HW.ranksOf(this.table, p.answer), best = -1;
      for (var i = 0; i < ranks.length; i++) {
        var w = HW_WORDS.words[i];
        if (ranks[i] > 0 && used.indexOf(w) < 0 && (best < 0 || ranks[i] < ranks[best])) best = i;
      }
      pick = HW_WORDS.words[best];
    }
    var r = this.sim(p.answer, HW.wordId(pick));
    p.hints.push({ word: pick, score: r.score, rank: r.rank, group: p.presenter, at: this.now(), auto: true });
    p.auto = true;
    this.startGuess();
  };
  P.autoHintNow = function () {
    if (this.s.phase !== "day2-hint") return fail("힌트 단계가 아니에요.");
    this.autoHint();
    this.changed();
    return OK;
  };
  P.startGuess = function () {
    var s = this.s;
    s.phase = "day2-guess";
    s.prob.answers[s.prob.attempt] = {};
    s.prob.deadline = this.now() + T.GUESS;
  };
  P.gradeDay2 = function () {
    var s = this.s, p = s.prob;
    var box = p.answers[p.attempt];
    if (!Object.keys(box).length) { // 제출자 0명: 보너스를 자동으로 주지 않고 교사에게 묻는다
      s.phase = "day2-hold";
      return;
    }
    this.finishDay2();
  };
  P.finishDay2 = function (asVoid) {
    var s = this.s, p = s.prob, self = this;
    var box = p.answers[p.attempt];
    var opposing = this.groupsWithMembers().filter(function (g) { return g !== p.presenter; });
    var log = { students: {}, bonus: {}, round: s.d2.round };
    var correctGroups = [];
    this.eligible().forEach(function (pid) {
      var ok = !!box[pid] && box[pid].word === p.answer;
      var g = s.members[pid].group;
      log.students[pid] = { pts: ok ? 1 : 0, group: g };
      if (ok && correctGroups.indexOf(g) < 0) correctGroups.push(g);
    });
    var b = SC.bonus(s.d2.round, p.direct, opposing, correctGroups);
    log.bonus[p.presenter] = b.points;
    log.meta = { tries: p.tries, direct: p.direct, auto: p.auto, correct: Object.keys(log.students).filter(function (k) { return log.students[k].pts; }).length, correctGroups: correctGroups.length, bonusKind: b.kind };
    if (asVoid) log.void = true;
    s.logs[2][p.key] = log;
    s.result = {
      answer: p.answer, presenter: p.presenter, void: !!asVoid,
      perGroup: this.groupsWithMembers().map(function (g) {
        if (g === p.presenter) return { group: g, correct: 0, total: self.membersOf(g).length, points: asVoid ? 0 : b.points, presenter: true };
        var mem = self.membersOf(g);
        var c = mem.filter(function (pid) { return log.students[pid] && log.students[pid].pts; }).length;
        return { group: g, correct: c, total: mem.length, points: asVoid ? 0 : c };
      }),
      dist: SC.dist(box, p.answer),
      bonusText: asVoid ? "이 문제는 무효 처리했어요 (점수 없음)" : SC.bonusText(p.presenter, b),
      myAnswers: box, correct: Object.keys(log.students).filter(function (k) { return log.students[k].pts; })
    };
    s.phase = "result";
  };
  P.holdRedo = function () {
    var s = this.s;
    if (s.phase !== "day2-hold") return fail("확인할 문제가 없어요.");
    s.prob.attempt++;
    this.startGuess();
    this.changed();
    return OK;
  };
  P.holdScore = function () { if (this.s.phase !== "day2-hold") return fail("확인할 문제가 없어요."); this.finishDay2(false); this.changed(); return OK; };
  P.holdVoid = function () { if (this.s.phase !== "day2-hold") return fail("확인할 문제가 없어요."); this.finishDay2(true); this.changed(); return OK; };

  // ── 다음으로 · 끝내기 ─────────────────────────────────
  P.next = function () {
    var s = this.s;
    if (s.phase !== "result") return fail("결과 화면에서만 넘길 수 있어요.");
    if (s.day === 1) this.toPrep(false);
    else if (s.d2.idx + 1 < s.d2.order.length) { s.d2.idx++; this.startHint(); }
    else if (s.d2.round < s.rounds) this.startRound(s.d2.round + 1);
    else this.finish(false);
    this.changed();
    return OK;
  };
  // full=false: 지금까지 전부 / lastFull=true: 마지막으로 끝까지 마친 라운드까지만
  P.finish = function (lastFull) {
    var s = this.s, upto = null;
    if (lastFull && s.day === 2) {
      upto = s.d2.round;
      var roundDone = s.phase === "result" && s.d2.idx + 1 >= s.d2.order.length && s.d2.order.length;
      if (!roundDone) upto--;
    }
    s.final = { upto: upto };
    s.phase = "final";
    s.prob = null;
    this.changed();
    return OK;
  };
  P.backLobby = function () { var s = this.s; s.phase = "lobby"; s.prob = null; s.result = null; s.final = null; this.changed(); return OK; };

  // ── 시간 ─────────────────────────────────────────────
  // 진행 기기가 0.25초마다 부른다. 시험에서는 가짜 시계로 직접 부른다.
  P.tick = function () {
    var s = this.s, p = s.prob, now = this.now();
    if (!p) return;
    if (s.phase === "day1-discuss" && now >= p.deadline) { this.toSubmit(); return; }
    // 마감 뒤 2초 기다려 마감 전에 접수된 답안이 모두 도착한 뒤 채점한다
    if (s.phase === "day1-submit" && now >= p.deadline + T.GRACE) { this.gradeDay1(); this.changed(); return; }
    if (s.phase === "day2-guess" && now >= p.deadline + T.GRACE) { this.gradeDay2(); this.changed(); return; }
    if (s.phase === "day2-hint" && now >= p.deadline) { this.autoHint(); this.changed(); }
  };

  // ════════════════ 화면에 보낼 상태 ════════════════
  P.totals = function () {
    var s = this.s, day = s.day || 1, upto = s.final && s.final.upto;
    return SC.groupTotals(s.logs[day], this.groupsWithMembers(),
      upto != null ? function (log) { return log.round <= upto; } : null);
  };
  P.ranking = function () { return SC.ranking(this.totals()); };

  // 모두에게 공개해도 되는 것만 담는다 (정답·후보·답안 없음)
  P.publicView = function () {
    var s = this.s, p = s.prob, self = this;
    var phase = s.phase;
    var v = {
      code: s.code, day: s.day, practice: s.practice, problemNo: s.problemNo,
      ranking: this.ranking(), teacherOnline: true,
      rankingNote: s.final ? (s.final.upto != null ? s.final.upto + "라운드까지 기준 순위" : "최종 순위") : "직전 문제까지 확정 점수",
      groupCount: s.groupCount,
      groups: HW.groupList(s.groupCount).map(function (g) { return { group: g, members: self.membersOf(g).length }; })
        .filter(function (g) { return g.members; })
    };
    if (phase === "day1-prep") { v.phase = "idle"; return v; }
    if (phase === "day2-hold") { v.phase = "idle"; v.phaseLabel = "채점 확인 중"; return v; }
    v.phase = phase;
    if (s.d2 && s.day === 2) v.round = s.d2.round;
    if (phase === "day2-pick") v.deadline = s.d2.deadline;
    if (p) {
      v.attempt = p.attempt;
      v.hints = p.hints.map(function (h) { return { word: h.word, score: h.score, group: h.group, at: h.at, auto: h.auto }; });
      if (phase !== "result") v.deadline = p.deadline;
      if (p.presenter) { v.presenterGroup = p.presenter; v.tries = p.tries; }
      if (s.day === 1 && phase === "day1-words") {
        var tg = this.turnGroup();
        v.turnGroup = tg;
        v.laps = p.laps;
        if (tg) {
          v.nextGroup = p.ptr + 1 < p.limit ? p.order[(p.ptr + 1) % p.order.length] : null;
          v.lapNo = Math.min(p.laps, Math.floor(p.ptr / p.order.length) + 1);
        } else v.deadline = 0;
      }
    }
    if (phase === "result") {
      var r = s.result;
      v.presenterGroup = r.presenter;
      v.result = { answer: r.answer, perGroup: r.perGroup, dist: r.dist, bonusText: r.bonusText };
    }
    return v;
  };

  P.teacherView = function () {
    var s = this.s, p = s.prob, self = this;
    var v = this.publicView();
    v.phase = s.phase;
    if (p && p.hints) v.hints = p.hints.slice();
    var t = v.teacher = {
      groupCount: s.groupCount, rounds: s.rounds, maxRounds: this.maxRounds(),
      online: true, entryOpen: s.entryOpen, tableOk: !!this.table, tableMsg: this.tableMsg,
      showAnswer: s.ui.showAnswer, notice: s.ui.notice, inputErr: s.ui.inputErr, flash: s.ui.flash, trial: s.ui.trial,
      members: Object.keys(s.members).map(function (pid) { var m = s.members[pid]; return { id: pid, name: m.name, group: m.group, online: true }; })
        .sort(function (a, b) { return a.group - b.group || s.members[a.id].joinedAt - s.members[b.id].joinedAt; })
    };
    if (s.phase === "day1-prep") {
      t.answer = s.prep.answer;
      t.laps = s.prep.laps;
      t.candidates = this.table ? this.table.day1.map(function (w) { return { word: w, used: s.used.indexOf(w) >= 0 }; }) : [];
    } else if (p) t.answer = p.answer;
    if (p && (s.phase === "day1-submit" || s.phase === "day2-guess")) {
      var box = p.answers[p.attempt], el = this.eligible();
      var missing = el.filter(function (pid) { return !box[pid]; });
      t.submissions = { done: el.length - missing.length, total: el.length, missing: missing.map(function (pid) { return s.members[pid].name; }) };
    }
    if (s.phase === "day1-nocorrect") t.retryAdd = Math.floor(p.firstCount / 2);
    if (s.phase === "day2-pick") {
      t.picks = Object.keys(s.d2.picks).map(function (g) {
        var pk = s.d2.picks[g], rep = s.members[s.reps[g]];
        return { group: +g, rep: rep && rep.name, picked: !!pk.chosen, chosen: pk.chosen && pk.chosen.word };
      });
    }
    if (s.phase === "day2-hold") {
      t.hold = "제출한 학생이 없어요. 와이파이 문제일 수 있어요. 어떻게 할까요?";
      v.phase = "result";
      v.presenterGroup = p.presenter;
      v.result = { answer: p.answer, perGroup: [], bonusText: "" };
    }
    if (s.phase === "result" && s.result) {
      var r = s.result, el2 = Object.keys(r.myAnswers || {}).length, total = s.day === 2 ? this.eligible().length : Object.keys(s.members).length;
      if (!r.spokenGroup && el2 < total / 2) t.warn = "제출한 학생이 " + el2 + "명뿐이에요(" + total + "명 중). 연결 문제가 없었는지 확인해 주세요.";
    }
    return v;
  };

  P.studentView = function (pid) {
    var s = this.s, m = s.members[pid];
    var v = this.publicView();
    if (!m) { v.me = { joined: false }; return v; }
    var p = s.prob;
    var me = v.me = { joined: true, name: m.name, group: m.group, isRep: s.day === 2 && s.reps[m.group] === pid };
    me.todayPoints = SC.studentTotal(s.logs[s.day || 1], pid);
    var place = SC.placeOf(v.ranking, m.group);
    var mine = v.ranking.filter(function (r) { return r.group === m.group; })[0];
    me.groupRankText = place ? place + "위 · " + mine.points + "점" : "";
    if (p && (s.phase === "day1-submit" || s.phase === "day2-guess")) {
      var a = p.answers[p.attempt][pid];
      if (a) me.submit = { state: "done", word: a.word };
      else if (this.now() > p.deadline) me.submit = { state: "closed" };
    }
    // 자기 모둠의 후보와 고른 정답 (출제 모둠 전원에게만)
    if (s.day === 2 && s.d2 && s.d2.picks && s.d2.picks[m.group]) {
      var pk = s.d2.picks[m.group];
      me.groupSecret = { candidates: pk.cands.map(function (c) { return c.word; }), chosen: pk.chosen && pk.chosen.word };
    }
    if (s.phase === "result" && s.result) {
      var r = s.result;
      if (r.presenter === m.group) me.myResult = { presenter: true };
      else if (r.spokenGroup) me.myResult = { spoken: r.spokenGroup === m.group, ok: r.spokenGroup === m.group };
      else {
        var mine2 = r.myAnswers[pid];
        me.myResult = mine2 ? { word: mine2.word, ok: mine2.word === r.answer } : {};
      }
    }
    return v;
  };

  HW.Game = Game;
})(window.HW);
