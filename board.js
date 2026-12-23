// 히든 워드 — 전광판(프로젝터) 화면. 읽기 전용: 공개 상태만 보여 준다.
(function (HW) {
  var DAY1_STEPS = ["단어 제시", "상의 2분", "제출 20초", "결과"];
  var DAY2_STEPS = ["힌트 (1분)", "정답 제출 (1분)", "결과"];

  function top(s, timerLabel) {
    var badge = (s.practice ? "연습 문제" : s.day === 2 ? "2일차 · " + s.round + "라운드" : "1일차 · 문제 " + s.problemNo) +
      (s.attempt === 2 ? " · 재도전" : "");
    return '<div class="top"><div class="row"><h1 class="title">히든 워드</h1><span class="badge">' + badge + "</span></div>" +
      (s.deadline ? '<div><span class="timer-label">' + (timerLabel || "남은 시간") + "</span>" + HW.timerHtml(s.deadline) + "</div>" : "") + "</div>";
  }

  function main(s, left) {
    return '<div class="main"><div class="stone hints-wrap">' + left + "</div>" +
      '<div class="glass">' + HW.rankHtml(s.ranking, s.rankingNote || "직전 문제까지 확정 점수") + "</div></div>";
  }

  // 어느 반의 전광판인지 코드로 고른다
  function codeScreen(s) {
    return '<div class="board-center"><div><h1 class="title huge">히든 워드</h1><p>전광판 · 입장 코드를 넣어 주세요</p>' +
      '<form class="row" data-form="boardCode" style="justify-content:center"><input id="boardCode" inputmode="numeric" maxlength="4" autocomplete="off" style="width:180px;font-size:32px;text-align:center"><button class="btn big" type="submit">열기</button></form>' +
      '<p style="color:var(--pink)">' + HW.esc(s.needCode.err || "") + "</p></div></div>";
  }

  var phases = {
    lobby: function (s) {
      var groups = (s.groups || []).map(function (g) {
        return "<div>" + HW.tok(g.group, "lg") + "<br>" + g.group + "모둠<br><b>" + g.members + "명</b></div>";
      }).join("");
      return '<div class="board-center"><div><h1 class="title huge">히든 워드</h1>' +
        '<div class="code">입장 코드 <b>' + HW.esc(s.code) + "</b></div>" +
        '<p class="muted">휴대폰 크롬·사파리로 접속해 코드와 별명을 입력하세요</p>' +
        '<div class="lobby-groups">' + groups + "</div></div></div>";
    },
    idle: function (s) {
      return '<div class="main" style="grid-template-columns:1fr minmax(220px,21vw)"><div class="board-center"><div>' +
        '<h1 class="title huge">히든 워드</h1><p style="font-family:var(--serif);font-size:1.6em">' + HW.esc(s.phaseLabel || "문제 준비 중") + '</p></div></div>' +
        '<div class="glass">' + HW.rankHtml(s.ranking, s.rankingNote) + "</div></div>";
    },
    "day1-words": function (s) {
      return top(s, s.turnGroup ? s.turnGroup + "모둠 차례" : "") + HW.stepsHtml(DAY1_STEPS, 0) +
        main(s, HW.hintsHeadHtml("나온 단어") + HW.hintsHtml(s.hints, { bars: true }));
    },
    "day1-nocorrect": function (s) {
      return top(s) + HW.stepsHtml(DAY1_STEPS, 3) +
        main(s, '<div class="turn">아무도 맞히지 못했어요 · 선생님이 정하는 중</div>' + HW.hintsHtml(s.hints, { bars: true }));
    },
    "day1-discuss": function (s) {
      return top(s, "상의 시간") + HW.stepsHtml(DAY1_STEPS, 1) +
        main(s, HW.hintsHeadHtml("나온 단어") + HW.hintsHtml(s.hints, { bars: true }));
    },
    "day1-submit": function (s) {
      return top(s, "제출 마감까지") + HW.stepsHtml(DAY1_STEPS, 2) +
        main(s, '<h3>휴대폰에 정답을 입력하세요 · 1번만</h3>' + HW.hintsHtml(s.hints, { bars: true }));
    },
    "day2-pick": function (s) {
      return top(s, "정답 고르기") +
        '<div class="main"><div class="board-center"><div><h1 class="title" style="font-size:3em">모둠별로 정답을 고르는 중</h1>' +
        '<p class="muted">후보 5개 중 하나를 골라 대표가 확정하세요. 다른 모둠에게 말하면 안 돼요!</p></div></div>' +
        '<div class="glass">' + HW.rankHtml(s.ranking, s.rankingNote) + "</div></div>";
    },
    "day2-hint": function (s) {
      var tries = "";
      for (var i = 0; i < 5; i++) tries += '<i class="' + (i < s.tries ? "used" : "") + '"></i>';
      return top(s) + HW.stepsHtml(DAY2_STEPS, 0) +
        main(s, '<div class="turn">' + HW.tok(s.presenterGroup) + s.presenterGroup + "모둠 출제 중" +
          '<span class="tries" style="margin-left:auto;font-size:.65em">힌트 ' + tries + " " + s.tries + " / 5</span></div>" +
          HW.hintsHtml(s.hints, { bars: true, passLine: true }) +
          '<p class="muted">빨간 선 = 90점. 90점을 넘으면 바로 정답 맞히기가 시작됩니다.</p>');
    },
    "day2-guess": function (s) {
      return top(s, "제출 마감까지") + HW.stepsHtml(DAY2_STEPS, 1) +
        main(s, '<div class="turn">' + HW.tok(s.presenterGroup) + s.presenterGroup + "모둠의 정답을 맞혀라!</div>" +
          '<p class="muted" style="margin-top:0">' + s.presenterGroup + "모둠을 뺀 모든 학생이 1번씩 제출해요.</p>" +
          HW.hintsHtml(s.hints, { bars: true, passLine: true }));
    },
    result: function (s) {
      var r = s.result || {};
      var cells = (r.perGroup || []).map(function (g) {
        var presenter = s.day === 2 && g.group === s.presenterGroup;
        return '<div class="stone rg' + (presenter ? " presenter" : "") + '">' + HW.tok(g.group) +
          '<div class="big">+' + g.points + "</div>" +
          '<div class="muted">' + (presenter ? "출제 모둠" : g.total + "명 중 " + g.correct + "명") + "</div></div>";
      }).join("");
      var max = Math.max.apply(null, (r.dist || []).map(function (d) { return d.count; }).concat([1]));
      var dist = (r.dist || []).map(function (d) {
        return '<div class="d' + (d.ok ? " ok" : "") + '"><b>' + HW.esc(d.word) + (d.ok ? " ✔" : "") + "</b>" +
          '<div class="bar"><i style="width:' + (d.count / max * 100) + '%"></i></div><span>' + d.count + "명</span></div>";
      }).join("");
      return '<div class="reveal"><span class="badge">' + (s.day === 2 ? s.presenterGroup + "모둠의 정답" : "문제 " + s.problemNo + " 정답") +
        '</span><h1 class="title">' + HW.esc(r.answer) + "</h1></div>" +
        '<div class="rgrid" style="--n:' + (r.perGroup || []).length + '">' + cells + "</div>" +
        (r.bonusText ? '<div class="bonus-line">' + HW.esc(r.bonusText) + "</div>" : "") +
        '<div class="glass dist"><h3>모두가 낸 답</h3>' + (dist || '<div class="empty">제출된 답이 없어요.</div>') + "</div>";
    },
    rules: function (s) {
      var r = s.rule || {};
      var table = r.table ? "<table>" + r.table.map(function (row, i) {
        return "<tr>" + row.map(function (c) { return i ? "<td>" + HW.esc(c) + "</td>" : "<th>" + HW.esc(c) + "</th>"; }).join("") + "</tr>";
      }).join("") + "</table>" : "";
      return '<div class="row spread"><span class="badge">' + r.day + "일차 규칙 · " + r.page + " / " + r.total + "</span></div>" +
        '<div class="rule"><h1 class="title">' + HW.esc(r.title) + "</h1>" + table +
        (r.lines || []).map(function (l) { return "<p>" + HW.esc(l) + "</p>"; }).join("") + "</div>";
    },
    final: function (s) {
      return '<div class="board-center"><div style="width:min(900px,90vw)"><span class="badge">' + s.day + '일차 최종 순위</span>' +
        '<div class="glass" style="margin-top:2vh;font-size:1.5em">' + HW.rankHtml(s.ranking, s.rankingNote) + "</div></div></div>";
    }
  };

  HW.screens.board = {
    render: function (s) {
      if (s.needCode) return '<div class="board">' + codeScreen(s) + "</div>";
      var f = phases[s.phase] || phases.idle;
      return '<div class="board">' + f(s) + "</div>";
    }
  };
})(window.HW);
