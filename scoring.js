// 히든 워드 — 채점 규칙 (화면·통신과 관계없는 계산만)
// 원본은 "문제별 득점 기록(log)"이다. 순위는 언제나 이 기록을 합산해 다시 계산한다.
// log 한 건: { students: { 참가자ID: { pts: 0|1, group } }, bonus: { 모둠: 점수 }, round, void }
(function (HW) {
  var S = {};

  // 2일차 출제 보너스 (기획서 v3 5절 표)
  // direct: 대표 힌트로 90점을 넘겼는지(자동 힌트 없이), opposing: 상대 모둠 목록, correctGroups: 정답자가 1명 이상 나온 모둠 목록
  S.bonus = function (round, direct, opposing, correctGroups) {
    var hit = opposing.filter(function (g) { return correctGroups.indexOf(g) >= 0; }).length;
    if (hit === 0) return { points: round === 1 ? 3 : 6, kind: "none" };
    if (hit === opposing.length) return direct ? { points: round === 1 ? 6 : 3, kind: "all" } : { points: 0, kind: "allAuto" };
    return { points: 0, kind: "partial" };
  };

  S.bonusText = function (group, b) {
    var text = {
      all: "모든 상대 모둠에서 정답자가 나왔어요",
      allAuto: "자동 힌트 뒤 모든 상대 모둠이 맞혔어요",
      partial: "일부 모둠만 맞혔어요",
      none: "아무도 맞히지 못했어요"
    }[b.kind];
    return text + " → " + group + "모둠 출제 보너스 " + (b.points ? "+" + b.points : "0점");
  };

  // logs: { key: log } , filter(log) 가 false 인 기록은 뺀다
  S.groupTotals = function (logs, groups, filter) {
    var t = {};
    groups.forEach(function (g) { t[g] = 0; });
    Object.keys(logs || {}).forEach(function (k) {
      var log = logs[k];
      if (log.void || (filter && !filter(log))) return;
      Object.keys(log.students || {}).forEach(function (pid) {
        var e = log.students[pid];
        t[e.group] = (t[e.group] || 0) + e.pts;
      });
      Object.keys(log.bonus || {}).forEach(function (g) { t[g] = (t[g] || 0) + log.bonus[g]; });
    });
    return t;
  };

  S.studentTotal = function (logs, pid) {
    var sum = 0;
    Object.keys(logs || {}).forEach(function (k) {
      var e = !logs[k].void && logs[k].students && logs[k].students[pid];
      if (e) sum += e.pts;
    });
    return sum;
  };

  S.ranking = function (totals) {
    return Object.keys(totals).map(function (g) { return { group: +g, points: totals[g] }; });
  };

  // 동점은 공동 순위. 모둠의 등수를 돌려준다.
  S.placeOf = function (ranking, group) {
    var me = ranking.filter(function (r) { return r.group === group; })[0];
    if (!me) return null;
    return 1 + ranking.filter(function (r) { return r.points > me.points; }).length;
  };

  // 익명 답안 분포: 많이 나온 3개 + 기타. 정답은 항상 보여 준다.
  S.dist = function (answersMap, answer) {
    var count = {};
    Object.keys(answersMap || {}).forEach(function (pid) {
      var w = answersMap[pid].word;
      count[w] = (count[w] || 0) + 1;
    });
    var list = Object.keys(count).map(function (w) { return { word: w, count: count[w], ok: w === answer }; });
    list.sort(function (a, b) { return b.count - a.count || (b.ok ? 1 : 0) - (a.ok ? 1 : 0); });
    var top = list.slice(0, 3);
    var okItem = list.filter(function (d) { return d.ok; })[0];
    if (okItem && top.indexOf(okItem) < 0) top = top.slice(0, 2).concat([okItem]);
    var rest = list.filter(function (d) { return top.indexOf(d) < 0; })
      .reduce(function (s, d) { return s + d.count; }, 0);
    if (rest) top.push({ word: "기타", count: rest });
    return top;
  };

  HW.Scoring = S;
})(window.HW);
