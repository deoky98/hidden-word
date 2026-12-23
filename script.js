// 히든 워드 — 공통 기능
// 단어 정리·검사, 순위→점수 변환, 순위표 읽기·버전 검증.
// 다른 스크립트(teacher.js 등)는 window.HW 아래의 함수를 쓴다.

window.HW = window.HW || {};

(function (HW) {
  // ── 단어 정리 ─────────────────────────────────────────
  // 앞뒤·사이 공백을 모두 지우고 한글 표기를 표준(NFC)으로 맞춘다.
  HW.normalize = function (text) {
    return String(text || "").normalize("NFC").replace(/\s+/g, "");
  };

  // ── 단어 목록 ─────────────────────────────────────────
  var wordIndex = null; // 단어 → 번호
  function getIndex() {
    if (!wordIndex) {
      wordIndex = new Map();
      window.HW_WORDS.words.forEach(function (w, i) { wordIndex.set(w, i); });
    }
    return wordIndex;
  }
  HW.wordId = function (word) {
    var id = getIndex().get(word);
    return id === undefined ? -1 : id;
  };

  // ── 입력 검사 ─────────────────────────────────────────
  // 결과: { ok: true, word, id } 또는 { ok: false, reason }
  // used: 이번 문제에서 이미 나온 단어 목록(공개 추측어·힌트 중복 검사용, 개인 답안은 넘기지 않음)
  HW.checkWord = function (raw, used) {
    var word = HW.normalize(raw);
    if (word === "") return { ok: false, reason: "단어를 입력해 주세요." };
    if (!/^[가-힣]+$/.test(word)) return { ok: false, reason: "한글 명사만 입력할 수 있어요." };
    if (word.length < 2) return { ok: false, reason: "두 글자 이상 입력해 주세요." };
    var id = HW.wordId(word);
    if (id < 0) return { ok: false, reason: "'" + word + "'은(는) 단어 목록에 없어요. 다른 단어를 써 주세요." };
    if (used && used.indexOf(word) >= 0) return { ok: false, reason: "'" + word + "'은(는) 이미 나온 단어예요." };
    return { ok: true, word: word, id: id };
  };

  // ── 순위 → 점수 (기획서 v3 7절, tools/build_ranks.py 의 score 와 같아야 함) ──
  HW.SCORE_RULE = 1;
  HW.scoreFromRank = function (rank, total) {
    if (rank === 0) return 100;
    var bands = [
      [1, 10, 99.9, 95.0], [11, 50, 94.9, 90.0], [51, 100, 89.9, 85.0],
      [101, 1000, 84.9, 70.0], [1001, total - 1, 69.9, 0.0]
    ];
    for (var i = 0; i < bands.length; i++) {
      var b = bands[i];
      if (rank >= b[0] && rank <= b[1]) {
        var v = b[2] - (b[2] - b[3]) * (rank - b[0]) / (b[1] - b[0]);
        return Math.floor(v * 10 + 0.5 + 1e-9) / 10; // 소수 첫째 자리 반올림 (build_ranks.py 와 같은 식)
      }
    }
    throw new Error("순위 범위를 벗어났어요: " + rank);
  };
  HW.PASS_SCORE = 90; // 2일차 힌트 통과 기준

  // ── 검증값 (tools/build_ranks.py 의 fnv1a 와 같은 계산) ──
  HW.checksum = function (text) {
    var bytes = new TextEncoder().encode(text);
    var h = 0x811c9dc5;
    for (var i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8);
  };

  // ── 순위표 ────────────────────────────────────────────
  // table: 교사가 올린 순위표.json 내용. 버전이 맞으면 { ok: true }, 다르면 { ok: false, reason }.
  HW.verifyTable = function (table) {
    var w = window.HW_WORDS;
    var bad = "단어 목록과 정답 데이터의 버전이 일치하지 않습니다. 최신 순위표를 등록해 주세요.";
    if (!table || table.version !== w.version || table.count !== w.count ||
        table.checksum !== w.checksum || table.scoreRule !== HW.SCORE_RULE) {
      return { ok: false, reason: bad };
    }
    if (HW.checksum(w.words.join("\n")) !== w.checksum) {
      return { ok: false, reason: "단어 목록 파일이 손상되었어요. 사이트를 새로고침해 주세요." };
    }
    return { ok: true };
  };

  // 정답 하나의 순위 배열(Uint16Array)을 꺼낸다. 한 번 꺼낸 것은 기억해 둔다.
  var rankCache = new Map();
  HW.ranksOf = function (table, answer) {
    if (rankCache.has(answer)) return rankCache.get(answer);
    var b64 = table.ranks[answer];
    if (!b64) throw new Error("순위표에 없는 정답이에요: " + answer);
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var arr = new Uint16Array(bytes.length / 2);
    for (var j = 0; j < arr.length; j++) arr[j] = bytes[2 * j] | (bytes[2 * j + 1] << 8); // little-endian
    rankCache.set(answer, arr);
    return arr;
  };

  // 정답과 단어의 점수와 순위. 단어는 checkWord 를 통과한 것이어야 한다.
  HW.similarity = function (table, answer, wordId) {
    var rank = HW.ranksOf(table, answer)[wordId];
    return { rank: rank, score: HW.scoreFromRank(rank, window.HW_WORDS.count) };
  };

  // ════════════════════════════════════════════════════
  // 화면 공통 도구
  // ════════════════════════════════════════════════════
  // 화면은 "공개 상태(state)"를 받아 그린다. 상태의 모양:
  // {
  //   code, day(1|2), practice, phase, problemNo, round, attempt(1|2), laps,
  //   turnGroup, nextGroup, presenterGroup, tries, deadline(ms), phaseLabel,
  //   hints: [{ word, score, rank?, group, at, auto? }],
  //   ranking: [{ group, points }], rankingNote,
  //   groups: [{ group, members, online }],
  //   result: { answer, perGroup:[{group, correct, total, points, bonus?}], dist:[{word,count,ok}], bonusText },
  //   rule: { day, page, total, title, lines:[...] , table:[[...]] },
  //   teacherOnline
  // }
  HW.GROUPS = [1, 2, 3, 4, 5, 6]; // 기본 6모둠. 실제 모둠 수는 교사가 대기실에서 정한다(2~8)
  HW.MIN_GROUPS = 2;
  HW.MAX_GROUPS = 8;
  HW.groupList = function (n) {
    var list = [];
    for (var g = 1; g <= n; g++) list.push(g);
    return list;
  };
  HW.serverOffset = 0; // 서버 시각 - 기기 시각 (4단계에서 Firebase 값으로 채움)
  HW.now = function () { return Date.now() + HW.serverOffset; };

  HW.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  HW.tok = function (g, size) {
    return '<span class="tok g' + g + (size ? " " + size : "") + '"><b>' + g + "</b></span>";
  };

  HW.fmtScore = function (s) { return (Math.round(s * 10) / 10).toFixed(1); };

  // 타이머: data-deadline 이 있는 요소를 0.25초마다 고친다. 서버에는 저장하지 않는다.
  // 남은 초는 HTML에 넣지 않는다(넣으면 매초 화면 전체를 다시 그리게 됨). 그린 직후 updateTimers 가 채운다.
  HW.timerHtml = function (deadline, cls) {
    return '<span class="timer ' + (cls || "") + '" data-deadline="' + (deadline || 0) + '"></span>';
  };
  HW.fmtLeft = function (deadline) {
    if (!deadline) return "";
    var s = Math.max(0, Math.ceil((deadline - HW.now()) / 1000));
    return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2);
  };
  HW.updateTimers = function () {
    document.querySelectorAll("[data-deadline]").forEach(function (el) {
      var d = +el.getAttribute("data-deadline");
      if (!d) return;
      el.textContent = HW.fmtLeft(d);
      el.classList.toggle("low", d - HW.now() <= 5000);
    });
  };
  setInterval(HW.updateTimers, 250);

  // 나온 단어 목록. opts: { sort: "score"|"time", bars, passLine, compact, showRank, sortable }
  HW.view = { sort: "score" };
  HW.hintsHtml = function (hints, opts) {
    opts = opts || {};
    hints = (hints || []).slice();
    if (!hints.length) return '<div class="empty">아직 나온 단어가 없어요.</div>';
    // 같은 시각이면 목록에서 뒤에 있는 것(나중에 나온 것)이 최신. 예: 5번째 힌트 직후의 자동 힌트
    var latest = hints.reduce(function (a, b) { return (b.at || 0) >= (a.at || 0) ? b : a; });
    var sort = opts.sort || HW.view.sort;
    hints.sort(sort === "time"
      ? function (a, b) { return (a.at || 0) - (b.at || 0); }
      : function (a, b) { return b.score - a.score || (a.at || 0) - (b.at || 0); });
    // 전광판(bars)에서 단어가 많으면 두 줄(9개~)·세 줄(17개~)로 나눠 화면 아래로 넘치지 않게 한다
    var cols = opts.bars && hints.length > 16 ? " many three" : opts.bars && hints.length > 8 ? " many" : "";
    var html = '<div class="hints' + (opts.compact ? " compact" : "") + cols + '">';
    hints.forEach(function (h) {
      var cls = "hint" + (h === latest ? " new" : "") + (opts.passLine && h.score >= HW.PASS_SCORE ? " pass" : "");
      html += '<div class="' + cls + '">' + HW.tok(h.group, "sm") +
        '<span class="w">' + HW.esc(h.word) +
        (h.auto ? "<small>자동 힌트</small>" : "") +
        (opts.showRank && h.rank != null ? "<small>" + h.rank + "위</small>" : "") + "</span>" +
        '<span class="s">' + HW.fmtScore(h.score) + "</span>" +
        '<div class="bar' + (opts.passLine ? " line" : "") + '"><i style="width:' + Math.max(1, h.score) + '%"></i></div></div>';
    });
    return html + "</div>";
  };
  HW.hintsHeadHtml = function (title) {
    return '<div class="hints-head"><h3>' + title + "</h3><span>" +
      '<button class="sort-btn' + (HW.view.sort === "score" ? " on" : "") + '" data-sort="score">점수순</button>' +
      '<button class="sort-btn' + (HW.view.sort === "time" ? " on" : "") + '" data-sort="time">시간순</button></span></div>';
  };

  // 모둠 순위 (동점은 공동 순위)
  HW.rankHtml = function (ranking, note) {
    var list = (ranking || []).slice().sort(function (a, b) { return b.points - a.points || a.group - b.group; });
    var html = '<div class="rank"><h3>모둠 순위</h3><ol>';
    var prev = null, place = 0;
    list.forEach(function (r, i) {
      if (r.points !== prev) { place = i + 1; prev = r.points; }
      html += '<li class="' + (place === 1 ? "top" : "") + '"><span class="n">' + place + "</span>" +
        HW.tok(r.group, "sm") + r.group + '모둠<span class="p">' + r.points + "</span></li>";
    });
    return html + "</ol>" + (note ? '<p class="muted foot">' + HW.esc(note) + "</p>" : "") + "</div>";
  };
  HW.rankLineHtml = function (ranking) {
    var list = (ranking || []).slice().sort(function (a, b) { return b.points - a.points || a.group - b.group; });
    return list.map(function (r) { return r.group + "모둠 " + r.points; }).join(" · ");
  };

  HW.stepsHtml = function (labels, on) {
    return '<div class="steps">' + labels.map(function (l, i) {
      return '<span class="' + (i === on ? "on" : "") + '">' + l + "</span>";
    }).join("") + "</div>";
  };

  // ── 화면 전환 ─────────────────────────────────────────
  HW.route = function () {
    var h = location.hash.replace("#", "");
    return h === "teacher" ? "teacher" : h === "board" ? "board" : "student";
  };
  HW.screens = {}; // board.js, teacher.js, student.js 가 등록
  HW.state = null;
  var lastHtml = "", composing = false, renderLater = false;
  document.addEventListener("compositionstart", function () { composing = true; });
  document.addEventListener("compositionend", function () {
    composing = false;
    if (renderLater) { renderLater = false; setTimeout(HW.render, 0); }
  });
  HW.render = function () {
    var screen = HW.screens[HW.route()];
    if (!screen) return;
    // 한글 조합 중에 화면을 바꾸면 글자가 깨지므로 조합이 끝난 뒤 그린다
    if (composing) { renderLater = true; return; }
    var html = screen.render(HW.state || {});
    var app = document.getElementById("app");
    if (html !== lastHtml) {
      lastHtml = html;
      // 다른 사람 때문에 화면을 다시 그려도, 입력 중인 글자와 커서는 그대로 둔다
      var keep = {}, focusId = document.activeElement && document.activeElement.id;
      app.querySelectorAll("input[id]").forEach(function (el) { if (!el.disabled) keep[el.id] = el.value; });
      app.innerHTML = html;
      Object.keys(keep).forEach(function (id) {
        var el = document.getElementById(id);
        if (el && !el.disabled && !el.value) el.value = keep[id];
      });
      if (focusId && document.getElementById(focusId)) document.getElementById(focusId).focus();
      HW.updateTimers();
      if (screen.after) screen.after(HW.state || {});
    }
    var ov = document.getElementById("overlay");
    var off = HW.state && HW.state.teacherOnline === false && HW.route() !== "teacher";
    ov.classList.toggle("hidden", !off);
    if (off) ov.innerHTML = '<div><h1 class="title">잠시 멈춤</h1><p>선생님 연결을 기다리는 중이에요.<br>화면을 닫지 말고 기다려 주세요.</p></div>';
  };
  HW.setState = function (s) { HW.state = s; HW.render(); };

  // 정렬 버튼 (어느 화면이든)
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-sort]");
    if (!b) return;
    HW.view.sort = b.getAttribute("data-sort");
    HW.render();
  });

  HW.start = function () {
    window.addEventListener("hashchange", HW.render);
    if (/[?&]demo/.test(location.search)) {
      // 디자인 확인용 예시 상태 (사이트 운영과 무관)
      var s = document.createElement("script");
      s.src = "dev/demo.js";
      document.body.appendChild(s);
      return;
    }
    if (/[?&]local/.test(location.search)) { HW.local.start(); return; } // 시험용: 한 브라우저 안의 탭끼리 진행
    if (HW.online) { HW.online.start(); return; }
    HW.render();
  };
})(window.HW);
