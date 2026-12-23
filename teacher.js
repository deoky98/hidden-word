// 히든 워드 — 교사 관리 화면. 휴대폰·태블릿·노트북 모두 쓸 수 있게 반응형.
// 공개 상태(s)에 교사 전용 정보(s.teacher)를 더해 그린다.
// 버튼은 data-action 이름만 달고, 동작은 local.js(시험용)와 online.js(Firebase)가 맡는다.
(function (HW) {
  function act(name, label, cls, extra) {
    return '<button class="btn ' + (cls || "") + '" data-action="' + name + '"' + (extra || "") + ">" + label + "</button>";
  }

  function topBar(s, t) {
    var badge = s.phase === "lobby" ? "대기실" : s.practice ? "연습" :
      s.day === 2 ? "2일차 · " + (s.round || 1) + "라운드" : "1일차 · 문제 " + (s.problemNo || 1);
    return '<div class="pbar"><span class="who">교사 · 코드 <b>' + HW.esc(s.code) + "</b>" +
      '<span class="conn ' + (t.online === false ? "off" : "on") + '">' + (t.online === false ? "연결 끊김" : "연결됨") + "</span></span>" +
      '<span class="badge" style="font-size:11px;padding:3px 16px">' + badge + "</span></div>" +
      (t.notice ? '<div class="notice" style="margin:0 0 12px">' + HW.esc(t.notice) + "</div>" : "") +
      (t.readOnly ? '<div class="notice">다른 기기에서 진행 중입니다. ' + act("takeControl", "이 기기로 진행 권한 가져오기", "full") + "</div>" : "");
  }

  function secret(t) {
    if (!t.answer) return "";
    return '<div class="secret"><span>정답</span><b>' + (t.showAnswer === false ? "●●" : HW.esc(t.answer)) + "</b>" +
      '<button data-action="toggleAnswer">' + (t.showAnswer === false ? "보기" : "가리기") + "</button></div>";
  }

  function side(s, opts) {
    return '<div class="stone" style="margin-top:12px">' + HW.hintsHeadHtml("나온 단어") +
      HW.hintsHtml(s.hints, { compact: true, showRank: true, passLine: opts && opts.passLine }) + "</div>" +
      '<div class="glass" style="margin-top:12px">' + HW.rankHtml(s.ranking, s.rankingNote) + "</div>";
  }

  // 대기실: 모둠 수와 2일차 라운드 수
  function groupSettings(t) {
    var n = t.groupCount || 6, r = t.rounds || 2, max = t.maxRounds || 2;
    var lo = Math.floor(30 / n), hi = Math.ceil(30 / n);
    var seg = HW.groupList(HW.MAX_GROUPS).slice(HW.MIN_GROUPS - 1).map(function (g) {
      return '<button data-action="setGroups" data-n="' + g + '" class="' + (g === n ? "on" : "") + '">' + g + "</button>";
    }).join("");
    return '<div class="lbl">모둠 수</div><div class="seg">' + seg + "</div>" +
      '<div class="setnote">30명이면 한 모둠에 약 ' + (lo === hi ? lo : lo + "~" + hi) + "명 · 게임을 시작하면 바꿀 수 없어요.</div>" +
      '<div class="lbl">2일차 라운드 수</div><div class="seg">' + [1, 2].map(function (k) {
        return '<button data-action="setRounds" data-n="' + k + '" class="' + (k === r ? "on" : "") + '"' + (k > max ? " disabled" : "") + ">" + k + "라운드</button>";
      }).join("") + "</div>" +
      '<div class="setnote">출제에 약 ' + Math.round(n * r * 2.5) + "분 걸려요." + (max < 2 ? " 2라운드는 후보 단어가 더 있어야 해요." : "") + "</div>";
  }

  // 같은 모둠에 같은 별명이 또 들어왔을 때: 게임 중에도 맨 위에 띄운다
  function linkReqs(t) {
    return (t.linkReqs || []).map(function (r) {
      return '<div class="notice"><b>' + HW.esc(r.name) + "</b>(" + r.group + "모둠) 학생이 한 번 더 들어왔어요.<br>기존 학생: " + (r.online ? "지금도 접속 중" : "연결 끊김") + " · 오늘 " + (r.points || 0) + "점<br>" +
        (r.online ? "별명이 같은 다른 학생일 수 있어요. 본인인지 꼭 확인해 주세요.<br>" : "본인인지 확인한 뒤 연결하면 점수가 이어져요.<br>") +
        act("approveLink", "기존 학생과 연결", "", ' data-id="' + HW.esc(r.id) + '"') + " " +
        act("rejectLink", "새 학생으로", "dark", ' data-id="' + HW.esc(r.id) + '"') + "</div>";
    }).join("");
  }

  // 모둠별 명단
  function roster(t) {
    var ms = t.members || [], on = ms.filter(function (m) { return m.online; }).length;
    return '<div class="stone roster-box"><div class="lbl">입장한 학생 ' + ms.length + "명 · 접속 중 " + on + '명</div><div class="roster">' +
      HW.groupList(t.groupCount || 6).map(function (g) {
        var list = ms.filter(function (m) { return m.group === g; });
        return '<div class="rcard"><div class="rhead">' + HW.tok(g, "sm") + g + "모둠<small>" + (list.length ? "접속 " + list.filter(function (m) { return m.online; }).length + " / 등록 " + list.length : "0명") + "</small></div>" +
          (list.map(function (m) {
            return '<div class="member"><span class="conn ' + (m.online ? "on" : "off") + '"></span><span class="' + (m.online ? "" : "off-name") + '">' + HW.esc(m.name) + "</span>" +
              '<button class="x" data-action="removeMember" data-id="' + HW.esc(m.id) + '">삭제</button></div>';
          }).join("") || '<div class="none">아직 없어요</div>') + "</div>";
      }).join("") + "</div></div>";
  }

  // 로그인 뒤 첫 화면: 클래스 만들기·고르기
  function classScreen(t) {
    return '<div class="phone teacher"><div class="center" style="margin:10px 0 14px"><h1 class="title" style="font-size:32px">히든 워드</h1><p class="muted">교사 화면</p></div>' +
      (t.notice ? '<div class="notice" style="margin:0 0 12px">' + HW.esc(t.notice) + "</div>" : "") +
      '<div class="stone"><h3>새 클래스 만들기</h3><form class="row" data-form="createClass"><input id="className" class="grow" placeholder="반 이름 (예: 2학년 3반)" maxlength="12" autocomplete="off"><button class="btn" type="submit">만들기</button></form>' +
      '<div class="setnote">입장 코드 4자리는 자동으로 정해져요. 1·2일차에 같은 코드를 써요.</div></div>' +
      '<div class="stone" style="margin-top:12px"><h3>내 클래스</h3>' +
      (t.classes.map(function (c) {
        return '<div class="class"><div><b>' + HW.esc(c.name) + "</b><small>코드 " + HW.esc(c.code) + " · " + (c.members || 0) + "명 · " + HW.esc(c.label || "대기 중") + "</small></div>" +
          act("openClass", "열기", "dark", ' data-code="' + HW.esc(c.code) + '"') + "</div>";
      }).join("") || '<div class="empty">' + (t.classesLoading ? "불러오는 중…" : "아직 만든 클래스가 없어요.") + "</div>") +
      '<div class="setnote">수업이 모두 끝난 반은 열어서 [클래스 종료]를 누르면 명단과 답안이 지워져요.</div></div>' +
      '<div class="center" style="margin-top:16px">' + act("logout", "로그아웃", "light") + "</div></div>";
  }

  function submissions(t) {
    var sub = t.submissions || { done: 0, total: 0, missing: [] };
    return '<div class="glass" style="margin-top:12px"><div class="row spread"><b>제출</b><span>' + sub.done + " / " + sub.total + "명</span></div>" +
      (sub.missing && sub.missing.length ? '<div class="muted" style="margin-top:6px">미제출: ' + sub.missing.map(HW.esc).join(", ") + "</div>" : "") +
      (sub.warn ? '<div class="msg err">' + HW.esc(sub.warn) + "</div>" : "") + "</div>";
  }

  var phases = {
    lobby: function (s, t) {
      return '<div class="stone">' +
        '<div class="row spread"><h3 style="margin:0">입장 코드</h3><b style="font-family:var(--serif);font-size:30px;letter-spacing:4px">' + HW.esc(s.code) + "</b></div>" +
        '<div class="switch"><span>학생 입장</span>' + act("toggleEntry", t.entryOpen ? "열림 → 잠그기" : "잠김 → 열기", t.entryOpen ? "" : "dark") + "</div>" +
        groupSettings(t) +
        '<div class="lbl">순위표 데이터</div><div class="row"><span class="grow ' + (t.tableOk ? "ok" : "wait") + '">' +
        HW.esc(t.tableMsg || (t.tableOk ? "준비됨" : "등록 필요")) + "</span>" + act("uploadTable", "순위표 등록", "dark") + "</div>" +
        "</div>" +
        '<div class="ctrl" style="margin-top:12px">' + act("rulesDay1", "1일차 규칙", "dark") + act("rulesDay2", "2일차 규칙", "dark") + "</div>" +
        '<div class="ctrl">' + act("startDay1", "1일차 시작", "", t.tableOk ? "" : " disabled") + act("startDay2", "2일차 시작", "", t.tableOk ? "" : " disabled") + "</div>" +
        '<div class="ctrl">' + act("practice", "연습 문제", "light", t.tableOk ? "" : " disabled") + act("resumeDay", "이어하기", "light") + "</div>" +
        (t.canClose ? '<div class="ctrl">' + act("closeClass", "다른 클래스 열기", "light") + act("endClass", "클래스 종료", "light") + "</div>" : "");
    },
    "day1-prep": function (s, t) {
      var cands = (t.candidates || []).map(function (c) {
        var on = c.word === t.answer;
        return '<div class="cand' + (on ? " pick" : "") + (c.used ? " used" : "") + '"><span>' + HW.esc(c.word) + (c.used ? ' <small class="muted">사용함</small>' : "") + "</span>" +
          (c.used ? "" : act("pickAnswer", on ? "선택됨" : "선택", on ? "" : "dark", ' data-word="' + HW.esc(c.word) + '"')) + "</div>";
      }).join("");
      var tr = t.trial || {};
      return '<div class="stone"><h3>' + (s.practice ? "연습 문제 정답 고르기" : "정답 고르기") + "</h3>" + cands +
        '<div class="lbl">시험 입력 (학생에게 안 보임)</div>' +
        '<form class="row" data-form="trial"><input id="trialInput" class="grow" placeholder="단어" autocomplete="off">' +
        '<button class="btn dark" type="submit">확인</button></form>' +
        '<div class="msg' + (tr.err ? " err" : "") + '">' + (tr.err ? HW.esc(tr.err) : tr.word ? HW.esc(tr.word) + " → <b>" + HW.fmtScore(tr.score) + "점</b> (" + tr.rank + "위)" : "") + "</div>" +
        '<div class="lbl">정답 제출 전 바퀴 수</div><select id="laps" data-change="setLaps" style="width:100%"><option value="1">1바퀴</option><option value="2"' + (t.laps === 2 ? " selected" : "") + '>2바퀴</option></select></div>' +
        '<div style="margin-top:12px">' + act("startProblem", "문제 시작", "full big", t.answer ? "" : " disabled") + "</div>" +
        '<div class="notice">전광판·학생 화면에는 지금 "문제 준비 중"만 보입니다.</div>';
    },
    "day1-words": function (s, t) {
      var f = t.flash;
      if (!s.turnGroup) {
        return secret(t) + '<div class="role"><div class="r">' + (s.attempt === 2 ? "재도전 " : "") + '차례 끝</div><div class="todo">모든 모둠이 단어를 냈어요</div></div>' +
          (f ? '<div class="flash">' + HW.tok(f.group, "sm") + " <b>" + HW.esc(f.word) + '</b><span class="sc">' + HW.fmtScore(f.score) + "</span></div>" : "") +
          '<div class="ctrl">' + act("undo", "직전 입력 취소", "dark") + act("toDiscuss", "상의 2분 시작", "") + "</div>";
      }
      return secret(t) +
        '<div class="role"><div class="r">' + (s.attempt === 2 ? "재도전 · " : "") + '지금 차례</div><div class="todo row" style="justify-content:center;gap:10px">' +
        HW.tok(s.turnGroup) + s.turnGroup + "모둠 " + HW.timerHtml(s.deadline) + "</div>" +
        '<div class="muted">다음: ' + (s.nextGroup ? s.nextGroup + "모둠" : "없음(마지막)") + " · " + (s.lapNo || 1) + " / " + (s.laps || 1) + "바퀴</div></div>" +
        '<form class="row" data-form="guess"><input id="guessInput" class="grow" placeholder="' + s.turnGroup + '모둠이 말한 단어" autocomplete="off" enterkeyhint="send">' +
        '<button class="btn" type="submit">입력</button></form>' +
        '<div class="msg' + (t.inputErr ? " err" : "") + '">' + HW.esc(t.inputErr || "") + "</div>" +
        (f ? '<div class="flash">' + HW.tok(f.group, "sm") + " <b>" + HW.esc(f.word) + '</b><span class="sc">' + HW.fmtScore(f.score) + "</span> <span class=\"muted\">" + f.rank + "위</span></div>" : "") +
        '<div class="ctrl">' + act("undo", "직전 입력 취소", "dark") + act("skip", "차례 건너뛰기", "dark") + "</div>" +
        '<div style="margin-top:10px">' + act("toDiscuss", "바퀴 끝 → 상의 2분 시작", "full") + "</div>";
    },
    "day1-discuss": function (s, t) {
      return secret(t) + '<div class="role"><div class="r">상의 시간</div>' + HW.timerHtml(s.deadline) + "</div>" +
        '<div style="margin-top:10px">' + act("toSubmit", "바로 제출 시작", "full") + "</div>";
    },
    "day1-submit": function (s, t) {
      return secret(t) + '<div class="role"><div class="r">개인 답 제출</div>' + HW.timerHtml(s.deadline) + "</div>" +
        submissions(t) + '<div style="margin-top:10px">' + act("closeNow", "즉시 마감", "full") + "</div>";
    },
    "day1-nocorrect": function (s, t) {
      return secret(t) + '<div class="stone"><h3>정답자가 없어요</h3><p>정답은 아직 학생에게 숨겨져 있어요.</p>' +
        '<div class="ctrl">' + act("retry", "재도전 (힌트 " + (t.retryAdd || 0) + "개 추가)", "") + act("reveal", "정답 공개", "dark") + "</div></div>";
    },
    result: function (s, t) {
      var r = s.result || {};
      return '<div class="stone"><h3>결과 · 정답 ' + HW.esc(r.answer) + "</h3>" +
        (r.perGroup || []).map(function (g) {
          return '<div class="gs">' + HW.tok(g.group, "sm") + "<span>" + (s.day === 2 && g.group === s.presenterGroup ? "출제 모둠" : g.correct + " / " + g.total + "명 정답") + "</span><b>+" + g.points + "</b></div>";
        }).join("") +
        (r.bonusText ? '<p class="muted">' + HW.esc(r.bonusText) + "</p>" : "") + "</div>" +
        (t.warn ? '<div class="notice">' + HW.esc(t.warn) + "</div>" : "") +
        (t.hold ? '<div class="notice">' + HW.esc(t.hold) + '<div class="ctrl">' + act("holdRedo", "다시 진행", "") + act("holdScore", "그대로 채점", "dark") + "</div>" +
          '<div style="margin-top:6px">' + act("holdVoid", "문제 무효 (점수 없음)", "light full") + "</div></div>" :
        '<div class="ctrl">' + act("next", s.day === 2 ? "다음 모둠" : "다음 문제", "") + act("finish", "오늘 끝내기", "dark") + "</div>" +
        '<div style="margin-top:6px">' + act("lastFullRound", "마지막 완주 라운드 기준 순위", "light full") + "</div>");
    },
    "day2-pick": function (s, t) {
      var picks = t.picks || [], first = picks.length ? picks[0].group : 1, last = picks.length ? picks[picks.length - 1].group : 6;
      var rows = picks.map(function (p) {
        return '<div class="gs">' + HW.tok(p.group, "sm") + "<span>" + HW.esc(p.rep || "대표 없음") +
          ' <button class="sort-btn" data-action="changeRep" data-group="' + p.group + '">변경</button></span>' +
          '<span class="' + (p.picked ? "ok" : "wait") + '">' + (p.picked ? HW.esc(p.chosen) : "고르는 중") + "</span></div>";
      }).join("");
      return '<div class="role"><div class="r">' + (s.round || 1) + "라운드 · 모둠별 정답 고르기</div>" + HW.timerHtml(s.deadline) + "</div>" +
        '<div class="stone"><h3>대표 · 선택 현황</h3>' + rows + "</div>" +
        '<div class="ctrl">' + act("forcePick", "미선택 모둠 대신 확정", "dark") + act("startPresent", "출제 시작 (" + ((s.round || 1) === 1 ? first + "→" + last : last + "→" + first) + ")", "") + "</div>" +
        '<div class="notice">각 모둠이 고른 정답은 교사 화면에서만 보입니다.</div>';
    },
    "day2-hint": function (s, t) {
      var tries = "";
      for (var i = 0; i < 5; i++) tries += '<i class="' + (i < s.tries ? "used" : "") + '"></i>';
      return secret(t) + '<div class="role"><div class="r">' + s.presenterGroup + "모둠 힌트 입력 중</div>" + HW.timerHtml(s.deadline) +
        '<div class="tries" style="justify-content:center;margin-top:6px">' + tries + " " + s.tries + " / 5</div></div>" +
        (t.repAlert ? '<div class="notice">' + HW.esc(t.repAlert) + " " + act("changeRep", "대표 변경", "", ' data-group="' + s.presenterGroup + '"') + "</div>" : "") +
        '<div class="ctrl">' + act("autoHintNow", "자동 힌트 바로 공개", "dark full") + "</div>";
    },
    "day2-guess": function (s, t) {
      return secret(t) + '<div class="role"><div class="r">' + s.presenterGroup + "모둠 정답 맞히기</div>" + HW.timerHtml(s.deadline) + "</div>" +
        submissions(t) + '<div style="margin-top:10px">' + act("closeNow", "즉시 마감", "full") + "</div>";
    },
    rules: function (s, t) {
      var r = s.rule || {};
      return '<div class="stone center"><div class="muted">' + r.day + "일차 규칙 · " + r.page + " / " + r.total + "</div>" +
        "<h3 style=\"margin-top:8px\">" + HW.esc(r.title) + "</h3></div>" +
        '<div class="ctrl">' + act("rulePrev", "← 이전", "dark", r.page <= 1 ? " disabled" : "") + act("ruleNext", r.page >= r.total ? "닫기" : "다음 →", "") + "</div>" +
        '<div style="margin-top:6px">' + act("ruleClose", "규칙 안내 닫기", "light full") + "</div>";
    },
    final: function (s, t) {
      return '<div class="glass">' + HW.rankHtml(s.ranking, s.rankingNote) + "</div>" +
        '<div class="ctrl">' + act("backLobby", "대기실로", "dark") + act("endClass", "클래스 종료", "") + "</div>";
    }
  };

  // 오른쪽(넓은 화면)·아래(휴대폰)에 나온 단어와 순위를 보여 줄 단계
  var WITH_SIDE = { "day1-words": 1, "day1-discuss": 1, "day1-submit": 1, "day1-nocorrect": 1, "day2-hint": 1, "day2-guess": 1, "day2-pick": 1 };

  HW.screens.teacher = {
    render: function (s) {
      var t = s.teacher || {};
      if (t.needLogin) {
        return '<div class="phone teacher"><div class="center" style="margin-top:20vh"><h1 class="title" style="font-size:40px">히든 워드</h1>' +
          '<p>교사용 화면입니다.</p>' + act("login", "구글 계정으로 로그인", "big") + (t.notice ? '<div class="notice">' + HW.esc(t.notice) + "</div>" : "") + "</div></div>";
      }
      if (t.loading) return '<div class="phone teacher"><div class="center" style="margin-top:20vh"><h1 class="title" style="font-size:40px">히든 워드</h1><p>' + HW.esc(t.loading) + "</p></div></div>";
      if (t.classes) return classScreen(t);
      var f = phases[s.phase] || phases.lobby;
      var left = f(s, t);
      var right = !phases[s.phase] || s.phase === "lobby" ? roster(t) : WITH_SIDE[s.phase] ? side(s, { passLine: s.day === 2 }) : "";
      return '<div class="phone teacher">' + topBar(s, t) + linkReqs(t) + '<div class="cols"><div>' + left + "</div><div>" + right + "</div></div></div>";
    },
    after: function () {
      // 1일차 단어 입력창은 항상 커서를 유지한다
      var gi = document.getElementById("guessInput");
      if (gi) gi.focus();
    }
  };
})(window.HW);
