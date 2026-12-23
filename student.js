// 히든 워드 — 학생 화면. 맨 위에 "할 일"과 남은 시간을 크게 보여 준다.
// 공개 상태(s)에 내 정보(s.me)를 더해 그린다. s.me = { name, group, isRep, joined, submit, myResult, groupSecret, todayPoints }
(function (HW) {
  function act(name, label, cls, extra) {
    return '<button class="btn ' + (cls || "") + '" data-action="' + name + '"' + (extra || "") + ">" + label + "</button>";
  }
  function bar(s, me) {
    var right = s.practice ? "연습" : s.day === 2 ? (s.presenterGroup ? s.presenterGroup + "모둠 출제" : (s.round || 1) + "라운드") : s.problemNo ? "문제 " + s.problemNo : "";
    return '<div class="pbar"><span class="who">' + HW.tok(me.group, "sm") + HW.esc(me.name) + (me.isRep ? " (대표)" : "") + "</span><span>" + right + "</span></div>";
  }
  function role(r, todo, deadline) {
    return '<div class="role"><div class="r">' + r + '</div><div class="todo">' + todo + "</div>" + (deadline ? HW.timerHtml(deadline) : "") + "</div>";
  }
  function hints(s, title) {
    return '<div class="stone">' + HW.hintsHeadHtml(title || "나온 단어") + HW.hintsHtml(s.hints, { compact: true, passLine: s.day === 2 }) + "</div>";
  }
  // 답 제출 칸과 4단계 제출 상태
  function answerBox(me) {
    var st = (me.submit && me.submit.state) || "";
    var labels = { sending: "답안 전송 중…", done: "제출 완료 ✓", fail: "전송 실패 — 다시 보내 주세요", closed: "제출 시간이 끝났어요" };
    var locked = st === "sending" || st === "done" || st === "closed";
    return '<div class="notice"><b style="font-family:var(--serif)">내 답 (1번만)</b>' +
      '<form class="row" data-form="answer" style="margin-top:8px"><input id="answerInput" class="grow" placeholder="정답 단어" autocomplete="off"' +
      (locked ? ' disabled value="' + HW.esc(me.submit.word || "") + '"' : "") + ">" +
      '<button class="btn" type="submit"' + (locked ? " disabled" : "") + ">" + (st === "fail" ? "다시 보내기" : "제출") + "</button></form>" +
      '<div class="msg err">' + HW.esc((me.submit && me.submit.err) || "") + "</div>" +
      (st ? '<div class="subst ' + st + '">' + labels[st] + "</div>" : '<div class="muted" style="margin-top:6px">제출하면 바꿀 수 없어요. "제출 완료 ✓"가 보이면 끝!</div>') + "</div>";
  }
  function mini(s) { return '<p class="muted center" style="margin-top:14px">모둠 순위 · ' + HW.rankLineHtml(s.ranking) + "</p>"; }

  function joinScreen(s, me) {
    var j = me.join || {};
    var n = s.groupCount || HW.GROUPS.length;
    var groups = HW.groupList(n).map(function (g) {
      return '<button type="button" data-action="pickGroup" data-group="' + g + '" class="' + (j.group === g ? "pick" : "") + '">' + HW.tok(g, "lg") + "<br>" + g + "모둠</button>";
    }).join("");
    return '<div class="phone"><div class="center" style="margin:10px 0 14px"><h1 class="title" style="font-size:36px">히든 워드</h1></div>' +
      '<form data-form="join"><div class="lbl">입장 코드</div><input id="joinCode" inputmode="numeric" maxlength="4" style="width:100%" value="' + HW.esc(j.code || "") + '" autocomplete="off">' +
      '<div class="lbl">내 모둠</div>' + (j.needCode ? '<p class="muted center" style="margin:14px 0 18px">입장 코드를 넣으면 모둠이 나와요.</p>' : '<div class="groups" style="--cols:' + (n === 2 ? 2 : n === 4 || n > 6 ? 4 : 3) + '">' + groups + "</div>") +
      '<div class="lbl">별명 또는 번호 (실명은 쓰지 마세요)</div><input id="joinName" style="width:100%;margin-bottom:16px" maxlength="10" value="' + HW.esc(j.name || "") + '" autocomplete="off">' +
      '<button class="btn full big" type="submit"' + (j.busy ? " disabled>입장하는 중…" : ">입장하기") + "</button></form>" +
      '<div class="msg err">' + HW.esc(j.err || "") + "</div>" +
      (j.waitLink ? '<div class="notice">선생님이 확인하고 있어요. 잠시만 기다려 주세요.</div>' : "") +
      '<p class="muted">카카오톡 안에서 열렸다면 <b>크롬·사파리로 열기</b>를 눌러 주세요. 그래야 다시 들어와도 점수가 이어져요.</p></div>';
  }

  var phases = {
    lobby: function (s, me) { return role("대기 중", "곧 게임이 시작돼요") + '<p class="center muted">전광판을 봐 주세요.</p>'; },
    idle: function (s, me) { return role("잠시만요", s.phaseLabel ? "선생님이 " + s.phaseLabel.replace(" 중", "") + "하고 있어요" : "선생님이 문제를 준비하고 있어요") + mini(s); },
    "day1-nocorrect": function (s, me) { return role("아무도 못 맞혔어요", "선생님이 다음 진행을 정하고 있어요") + hints(s) + mini(s); },
    rules: function (s, me) { return role("규칙 설명 중", "전광판을 봐 주세요"); },
    "day1-words": function (s, me) {
      var mine = s.turnGroup === me.group;
      if (!s.turnGroup) return role("차례 끝", "곧 상의 시간이 시작돼요") + hints(s) + mini(s);
      return role(mine ? "우리 모둠 차례!" : s.turnGroup + "모둠 차례", mine ? "모둠과 상의해 단어 하나를 말해요" : "나온 단어를 보며 추리해요", s.deadline) +
        hints(s) + mini(s);
    },
    "day1-discuss": function (s, me) { return role("상의 시간", "답을 모을지 나눌지 정해요", s.deadline) + hints(s) + mini(s); },
    "day1-submit": function (s, me) { return role("할 일", "정답 제출", s.deadline) + hints(s) + answerBox(me); },
    "day2-pick": function (s, me) {
      var g = me.groupSecret || {};
      var list = (g.candidates || []).map(function (w) {
        var on = w === g.chosen;
        return '<div class="cand' + (on ? " pick" : "") + '"><span>' + HW.esc(w) + "</span>" +
          (me.isRep ? act("chooseAnswer", on ? "선택됨" : "선택", on ? "" : "dark", ' data-word="' + HW.esc(w) + '"') : on ? '<span class="ok">선택됨</span>' : "") + "</div>";
      }).join("");
      return role("우리 모둠 정답 고르기", me.isRep ? "모둠과 상의해 하나를 고르세요" : "대표가 골라요. 함께 상의해요", s.deadline) +
        '<div class="stone">' + list + "</div>" + '<div class="notice">다른 모둠에게 말하면 안 돼요!</div>';
    },
    "day2-hint": function (s, me) {
      var tries = "";
      for (var i = 0; i < 5; i++) tries += '<i class="' + (i < s.tries ? "used" : "") + '"></i>';
      if (s.presenterGroup === me.group) {
        var g = me.groupSecret || {};
        return '<div class="secret"><span>우리 정답</span><b>' + HW.esc(g.chosen || "") + "</b></div>" +
          role(me.isRep ? "출제 모둠 대표" : "출제 모둠", me.isRep ? "힌트 입력" : "대표와 힌트를 상의해요", s.deadline) +
          '<div class="center" style="margin-bottom:10px"><span class="tries">남은 힌트 ' + tries + " " + (5 - s.tries) + "번</span></div>" +
          (me.isRep ? '<form class="row" data-form="hint"><input id="hintInput" class="grow" placeholder="두 글자 이상 명사" autocomplete="off"' + (me.hintPending ? " disabled" : "") + ">" +
            '<button class="btn" type="submit"' + (me.hintPending ? " disabled" : "") + ">" + (me.hintPending ? "점수 확인 중…" : "공개") + "</button></form>" +
            '<div class="msg err">' + HW.esc(me.hintErr || "") + "</div>" : "") +
          hints(s, "우리가 낸 힌트") + '<div class="notice">90점 이상이 나오면 바로 다른 모둠이 정답을 맞혀요.</div>';
      }
      return role(s.presenterGroup + "모둠 출제 중", "힌트를 보며 추리해요", s.deadline) + hints(s, "힌트") + mini(s);
    },
    "day2-guess": function (s, me) {
      if (s.presenterGroup === me.group) return role("출제 모둠", "다른 모둠이 맞히는 중이에요", s.deadline) + hints(s, "힌트");
      return role("할 일", "상의하고 정답 제출", s.deadline) + hints(s, "힌트") + answerBox(me);
    },
    result: function (s, me) {
      var r = s.result || {}, mr = me.myResult || {};
      var line = mr.presenter ? "우리 모둠이 출제했어요" : mr.spoken ? '우리 모둠이 말로 맞혔어요! <span style="color:var(--pink)">+1점</span>' : mr.word
        ? "내 답 <b>" + HW.esc(mr.word) + "</b> " + (mr.ok ? '<span style="color:var(--pink)">✔ +1점</span>' : '<span class="muted">✘</span>') : '<span class="muted">제출하지 않았어요</span>';
      return '<div class="myres"><span class="badge">정답</span><h1 class="title">' + HW.esc(r.answer) + "</h1>" +
        '<div style="font-family:var(--serif);font-size:19px;margin-top:14px">' + line + "</div></div>" +
        '<div class="stone"><div class="gs" style="grid-template-columns:1fr auto"><span>오늘 내 점수</span><b>' + (me.todayPoints || 0) + "점</b></div>" +
        '<div class="gs" style="grid-template-columns:1fr auto"><span>우리 모둠 (' + me.group + "모둠)</span><b>" + HW.esc(me.groupRankText || "") + "</b></div></div>";
    },
    final: function (s, me) {
      return role(s.day + "일차 끝!", "수고했어요") + '<div class="glass">' + HW.rankHtml(s.ranking, s.rankingNote) + "</div>";
    }
  };

  HW.screens.student = {
    render: function (s) {
      var me = s.me || {};
      if (!me.joined) return joinScreen(s, me);
      var f = phases[s.phase] || phases.idle;
      return '<div class="phone">' + bar(s, me) + f(s, me) + "</div>";
    }
  };
})(window.HW);
