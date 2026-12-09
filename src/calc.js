/* 「따져봄」 계산 규칙 — 원본 캡처(2026.11.29)에 적힌 숫자만 사용한다.
   - 대한항공 「한국 출발 항공편 환불 위약금」 일반석(발권일 기준 2024.9.4 부 적용)
   - 대한항공 「한국 출발 국제선 일반(유상) 환불 위약금 및 수수료 면제 대상」
   - 마이리얼트립 고객지원실 「[국제선] 취소/환불하고 싶은데 어떻게 해야 하나요?」
   - 트립닷컴 이용약관(시행 2026.9.29)
   - 소비자분쟁해결기준 [별표 Ⅱ] 항공(국제여객) 2)·5) */
(function (g) {
  var TIERS = ["~91일 이전", "90~61일 이전", "60~15일 이전", "14~4일 이전", "3일 이내"];
  var TIER_MIN_DAYS = [91, 61, 15, 4, 0];
  var BANDS = {
    short: { name: "단거리", places: "일본, 중국, 홍콩, 대만, 몽골, 블라디보스토크, 이르쿠츠크행" },
    mid: { name: "중거리", places: "동남아, 서남아, 타슈켄트행" },
    long: { name: "장거리", places: "미주, 유럽, 중동, 대양주, 아프리카행" }
  };
  var FARES = { flex: "플렉스", std: "스탠다드", saver: "세이버" };
  var TABLE = {
    short: { flex: [0, 30000, 50000, 60000, 80000], std: [0, 30000, 70000, 90000, 110000], saver: [0, 60000, 140000, 180000, 220000] },
    mid: { flex: [0, 30000, 70000, 90000, 110000], std: [0, 30000, 100000, 120000, 150000], saver: [0, 60000, 200000, 240000, 300000] },
    long: { flex: [0, 30000, 150000, 180000, 230000], std: [0, 30000, 200000, 240000, 300000], saver: null }
  };
  var PARTIAL = { short: { flex: 50000, std: 80000, saver: 160000 }, mid: { flex: 70000, std: 120000, saver: 240000 }, long: { flex: 150000, std: 200000, saver: null } };
  var MRT_HANDLING = 30000; // 성인/소아 1인당, 매회
  var MRT_ISSUE_FEE = 10000; // 발권 일자 = 환불 요청 일자일 때 환불 불가
  var SELLERS = { ke: "대한항공 직접 구매", mrt: "마이리얼트립", trip: "트립닷컴", other: "그 밖의 여행사" };
  var DOW = ["일", "월", "화", "수", "목", "금", "토"];

  function parse(s) {
    if (!s) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  }
  function addDays(t, n) { return t + n * 86400000; }
  function diffDays(a, b) { return Math.round((a - b) / 86400000); }
  function fmtDate(t, withYear) {
    var d = new Date(t);
    var s = (d.getUTCMonth() + 1) + "." + d.getUTCDate() + "(" + DOW[d.getUTCDay()] + ")";
    return withYear ? d.getUTCFullYear() + "." + s : s;
  }
  function won(n) { return Math.round(n).toLocaleString("ko-KR"); }
  function tierOf(days) {
    for (var i = 0; i < TIER_MIN_DAYS.length; i++) if (days >= TIER_MIN_DAYS[i]) return i;
    return -1;
  }

  function compute(inp) {
    var r = { input: inp, checks: [], exemptions: [], staircase: [], status: "ok" };
    var pax = Math.max(1, Math.floor(+inp.pax || 1));
    var paid = inp.paid === "" || inp.paid == null ? null : Math.max(0, +inp.paid);
    var band = inp.band, fare = inp.fare;
    // 운임 종류를 아직 모르면(빈 값·알 수 없는 값) 계산하지 않고 고르게 해요.
    // (장거리 세이버처럼 표에 "미운영"인 운임은 아래에서 따로 멈춰요.)
    if (!fare || (fare !== "unknown" && !FARES[fare])) fare = "unknown";
    r.pax = pax; r.paid = paid; r.band = band; r.fare = fare;
    r.bandName = BANDS[band] ? BANDS[band].name : "";
    r.sellerName = SELLERS[inp.seller] || "";

    var issued = parse(inp.issued), dep = parse(inp.depart), req = parse(inp.request);
    if (!dep || !req) { r.status = "stop"; r.stop = "출발일과 환불 접수일을 넣어 주세요."; return r; }
    var days = diffDays(dep, req);
    r.days = days; r.depTime = dep; r.reqTime = req; r.issuedTime = issued;

    if (!inp.fromKorea) {
      r.status = "stop"; r.stopKind = "abroad";
      r.stop = "전체 여정의 첫 출발지가 해외인 항공권은 대한항공이 ‘운임 규정에 따라’ 위약금을 매긴다고만 안내해요. 항공권마다 달라서 지금은 계산하지 않아요. e-티켓 확인증의 ‘항공권 제한사항 안내’를 확인해 주세요.";
      return r;
    }
    if (days < 0) {
      r.status = "stop"; r.stopKind = "departed";
      r.stop = "출발일이 이미 지났어요. 탑승하지 않았다면 예약부도위약금이 따로 붙을 수 있어 이 계산기로는 계산하지 않아요.";
      return r;
    }
    if (inp.used === "partial") {
      r.status = "stop"; r.stopKind = "partial"; r.tier = 5;
      var pp = PARTIAL[band] && fare !== "unknown" ? PARTIAL[band][fare] : null;
      r.stop = "일부 구간을 쓴 항공권은 사용한 구간의 운임을 먼저 빼야 해서 금액을 계산하지 않아요." + (pp ? " 대한항공 표의 ‘부분환불’ 위약금은 1인 " + won(pp) + "원이에요." : "") + " 구매처에 사용 구간 운임을 문의해 주세요.";
      return r;
    }
    if (band === "long" && fare === "saver") {
      r.status = "stop"; r.stopKind = "nofare";
      r.stop = "대한항공 표에는 장거리 세이버가 ‘(미운영)’으로 적혀 있어요. e-티켓 확인증에서 운임 종류를 다시 확인해 주세요.";
      return r;
    }

    var tier = tierOf(days);
    r.tier = tier; r.tierLabel = TIERS[tier];

    // 면제 조건 (대한항공)
    var sameDay = issued != null && req === issued;
    var nextDay = issued != null && req === addDays(issued, 1);
    var e1 = days >= 91 ? (inp.reissued ? "check" : "yes") : "no";
    var e2 = inp.airlineChange ? "yes" : "no";
    var e3 = inp.reissued ? "no" : (sameDay ? "yes" : (nextDay ? "check" : "no"));
    r.exemptions = [
      { key: "e1", label: "출발 91일 이전에 환불하는 최초 한국 출발 국제선 항공권", status: e1,
        note: days >= 91 ? (inp.reissued ? "재발행 항공권이라 확인 필요" : "출발 " + days + "일 전") : "출발 " + days + "일 전" },
      { key: "e2", label: "고객 사정이 아닌 환불 (운항 취소, 대한항공 운항편 31분 이상 변경 등)", status: e2,
        note: inp.airlineChange ? "항공사 변경 안내를 받음" : "변경 안내 없음" },
      { key: "e3", label: "구매 후 24시간 이내 접수한 전체 미사용 항공권 (재발행 제외)", status: e3,
        note: inp.reissued ? "재발행 항공권" : (issued == null ? "발권일 모름" : (sameDay ? "발권 당일 접수" : (nextDay ? "발권 다음 날 · 시각 확인 필요" : fmtDate(issued) + " 발권"))) }
    ];
    var exempt = e1 === "yes" || e2 === "yes" || e3 === "yes";
    r.exempt = exempt;
    if (e3 === "check") r.checks.push("발권 다음 날 접수예요. 구매한 시각부터 24시간이 지나지 않았다면 위약금이 면제돼요.");
    if (inp.reissued) r.checks.push("재발행 항공권은 최초 발행 항공권과 재발행 항공권의 위약금 중 높은 쪽이 적용돼요. 최초 항공권의 운임 종류도 확인해 주세요.");

    if (fare === "unknown") {
      r.status = "ask";
      r.options = ["flex", "std", "saver"].filter(function (f) { return TABLE[band][f]; }).map(function (f) {
        return { fare: f, name: FARES[f], per: exempt ? 0 : TABLE[band][f][tier] };
      });
      r.ask = "운임 종류에 따라 위약금이 달라요. e-티켓 확인증의 ‘항공권 제한사항 안내’에서 운임 이름을 확인해 주세요.";
      return r;
    }

    var per = exempt ? 0 : TABLE[band][fare][tier];
    r.penaltyPer = per; r.penaltyTotal = per * pax;
    r.fareName = FARES[fare];

    // 판매처
    var lines = [];
    var sellerFee = 0, sellerFeeLabel = null;
    if (inp.seller === "mrt") {
      if (sameDay) {
        r.mrtSameDay = true;
        r.penaltyPer = 0; r.penaltyTotal = 0;
        sellerFee = MRT_ISSUE_FEE * pax; sellerFeeLabel = "마이리얼트립 발권 수수료 (환불 불가)";
        r.checks.push("발권한 날 바로 환불을 요청하면 항공사 환불 수수료 없이 전액 환불되지만, 발권 수수료 1인 1만 원은 돌려받지 못해요.");
      } else {
        sellerFee = MRT_HANDLING * pax; sellerFeeLabel = "마이리얼트립 여행사 취급 수수료";
        r.checks.push("결제 금액에 마이리얼트립 발권 수수료(1인 1만 원)가 들어 있다면 그 금액은 돌려받지 못할 수 있어요. 결제 내역에서 확인해 주세요.");
      }
    } else if (inp.seller === "trip") {
      var tf = inp.tripFee === "" || inp.tripFee == null ? null : Math.max(0, +inp.tripFee);
      r.tripFee = tf;
      if (tf == null) {
        r.checks.push("트립닷컴은 예약 정보 페이지에 표시된 취소 비용으로 처리해요. 그 금액을 넣으면 대한항공 공시 위약금과 비교해 드려요.");
      } else {
        r.tripDiff = tf - r.penaltyTotal;
      }
    } else if (inp.seller === "other") {
      r.checks.push("여행사 수수료는 판매처마다 달라 넣지 않았어요. 구매한 곳의 취소·환불 규정을 확인해 주세요.");
    }
    r.sellerFee = sellerFee; r.sellerFeeLabel = sellerFeeLabel;

    var deduction;
    if (inp.seller === "trip" && r.tripFee != null) deduction = r.tripFee;
    else deduction = r.penaltyTotal + sellerFee;
    r.deduction = deduction;
    r.refund = paid == null ? null : Math.max(0, paid - deduction);

    // 위약금 계단 (대한항공 표 기준)
    var feeForStep = inp.seller === "mrt" ? MRT_HANDLING * pax : 0;
    for (var i = 0; i < 5; i++) {
      var start = i === 0 ? null : addDays(dep, -(i === 1 ? 90 : i === 2 ? 60 : i === 3 ? 14 : 3));
      var end = addDays(dep, -TIER_MIN_DAYS[i]);
      var stepPer = TABLE[band][fare][i];
      r.staircase.push({
        label: TIERS[i], start: start, end: end, per: stepPer,
        refund: paid == null ? null : Math.max(0, paid - stepPer * pax - feeForStep),
        state: i < tier ? "past" : i === tier ? "now" : "future"
      });
    }
    if (tier < 4 && !exempt) {
      var lastDay = addDays(dep, -TIER_MIN_DAYS[tier]);
      r.nextStep = { lastDay: lastDay, now: TABLE[band][fare][tier] * pax, next: TABLE[band][fare][tier + 1] * pax, daysLeft: diffDays(lastDay, req) };
    }
    return r;
  }

  function computeDelay(inp) {
    var h = +inp.hours, fare = inp.fare === "" || inp.fare == null ? null : Math.max(0, +inp.fare);
    var r = { hours: h, fare: fare, checks: [] };
    if (!(h >= 0)) { r.status = "stop"; r.stop = "지연된 시간을 넣어 주세요."; return r; }
    if (h < 2) { r.status = "none"; r.band = -1; r.stop = "2시간 미만 지연은 이 기준에 배상 항목이 없어요."; return r; }
    var band = h <= 4 ? 0 : h <= 12 ? 1 : 2;
    var pct = [10, 20, 30][band];
    r.status = "ok"; r.band = band; r.pct = pct;
    r.bandLabel = ["2시간 이상∼4시간 이내", "4시간 이상∼12시간 이내", "12시간 초과"][band];
    if (h === 4) { r.checks.push("정확히 4시간이면 ‘2시간 이상∼4시간 이내’와 ‘4시간 이상∼12시간 이내’ 두 구간에 모두 걸려요. 10%와 20% 중 어느 쪽인지 항공사에 확인해 주세요."); }
    r.amount = fare == null ? null : Math.round(fare * pct / 100);
    if (inp.excuse === "yes") r.checks.push("항공사가 항공기 점검, 기상·공항 사정, 항공기 접속관계, 안전운항을 위한 예견하지 못한 조치 등을 증명하면 배상에서 제외돼요.");
    else r.checks.push("항공사가 항공기 점검, 기상·공항 사정 등 예견하지 못한 조치를 증명하면 이 배상은 제외돼요. 지연 사유 안내를 받아 두세요.");
    return r;
  }

  /* 지연 예측 (참고 추정)
     같은 기체의 앞 편이 도착해야 내 편이 출발할 수 있다는 점만 쓴다.
     예상 출발 = max(출발 예정, 앞 편 도착 예정 + 최소 준비 시간).
     최소 준비 시간은 따져봄의 가정값(소형기 45분, 대형기 90분)이며 사용자가 바꿀 수 있다. */
  var TURN_DEFAULT = { narrow: 45, wide: 90 };
  function parseDT(s) {
    if (!s) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s);
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  }
  function fmtTime(t) {
    var d = new Date(t), p = function (x) { return (x < 10 ? "0" : "") + x; };
    return (d.getUTCMonth() + 1) + "." + d.getUTCDate() + "(" + DOW[d.getUTCDay()] + ") " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
  }
  function predictDelay(inp) {
    var r = { reasons: [] };
    var sched = parseDT(inp.schedDep);
    if (!sched) { r.status = "ask"; r.ask = "내 항공편의 출발 예정 시각을 넣어 주세요."; return r; }
    var turn = +inp.turnMin > 0 ? +inp.turnMin : TURN_DEFAULT[inp.size] || TURN_DEFAULT.narrow;
    r.turnMin = turn; r.sched = sched;
    if (inp.inboundStatus === "cancelled") {
      r.status = "ok"; r.risk = "severe"; r.riskLabel = "결항·장시간 지연 위험 매우 높음";
      r.reasons.push("같은 기체의 앞 편이 결항됐어요. 항공사가 다른 기체를 넣지 않으면 내 편도 결항되거나 크게 늦어질 수 있어요.");
      return r;
    }
    var eta = parseDT(inp.inboundEta), etaFrom = "앞 편 도착 예정 시각";
    if (eta == null) {
      var dep = parseDT(inp.inboundDep), blk = +inp.inboundBlockMin;
      if (dep != null && blk > 0) { eta = dep + blk * 60000; etaFrom = "앞 편 출발 예정 + 비행시간 " + blk + "분"; }
    }
    if (eta == null) { r.status = "ask"; r.ask = "같은 기체 앞 편의 도착 예정 시각(또는 앞 편 출발 예정 시각과 비행시간)을 넣어 주세요."; return r; }
    var ready = eta + turn * 60000;
    var pred = Math.max(sched, ready);
    var delayMin = Math.round((pred - sched) / 60000);
    r.status = "ok"; r.eta = eta; r.ready = ready; r.pred = pred; r.delayMin = delayMin; r.etaFrom = etaFrom;
    r.risk = delayMin < 15 ? "low" : delayMin < 60 ? "mid" : delayMin < 120 ? "high" : "severe";
    r.riskLabel = { low: "지연 가능성 낮음", mid: "조금 늦어질 수 있음", high: "1시간 넘게 늦어질 수 있음", severe: "2시간 넘게 늦어질 수 있음" }[r.risk];
    r.reasons.push(etaFrom + " " + fmtTime(eta) + "에 최소 준비 시간 " + turn + "분을 더하면 " + fmtTime(ready) + "에 출발 준비가 끝나요.");
    if (inp.inboundStatus === "not_departed") r.reasons.push("앞 편이 아직 출발하지 않았어요. 앞 편이 더 늦게 뜨면 예측도 늦어져요.");
    if (inp.inboundStatus === "delayed") r.reasons.push("앞 편이 이미 지연 중이에요.");
    if (delayMin >= 120) r.reasons.push("도착이 2시간 이상 늦어지면 소비자분쟁해결기준의 운송지연 배상 구간에 들어갈 수 있어요. 실제 도착 시각을 기록해 두세요.");
    return r;
  }

  /* 이의 신청 기한 계산: 법령 원문에 적힌 기간만 쓴다. */
  function objectionDates(inp) {
    var out = {};
    var a = parse(inp.airlineFiled), k = parse(inp.kcaFiled);
    if (a) { out.airline14 = addDays(a, 14); out.airline60 = addDays(a, 60); }
    if (k) { out.kca30 = addDays(k, 30); out.kca90 = addDays(k, 90); }
    return out;
  }

  /* 수하물(파손·지연·분실) 기한과 책임 한도: 조약·법률 원문에 적힌 숫자만 쓴다(2026.11.30 확인).
     - 국제선: 몬트리올 협약 제17조③(21일 경과 시 권리 행사), 제22조②(한도), 제31조②~④(이의 기한), 제35조(2년)
       한도는 ICAO 2024 개정 공고: 2024.12.28부터 승객 1인당 1,519 SDR(그 전 1,288, 협약 원문 1,000)
     - 국내선: 상법 제902조(2년), 제910조①(1,131 계산단위), 제911조①②(7일·21일)
     기간은 첫날을 빼고 센다(민법의 일반적인 기간 계산). 원화 환산은 사용자가 넣은 SDR 환율로만 한다. */
  var BAG_RULES = {
    intl: { name: "몬트리올 협약", limitSdr: 1519, limitFrom: "2024.12.28", noticeArt: "제31조", limitArt: "제22조 제2항", suitArt: "제35조", lostArt: "제17조 제3항" },
    domestic: { name: "상법", limitSdr: 1131, limitFrom: null, noticeArt: "제911조", limitArt: "제910조 제1항", suitArt: "제902조", lostArt: null }
  };
  var BAG_KIND = { damage: "파손", delay: "지연 도착", lost: "분실·미도착" };
  function addYears(t, n) {
    var d = new Date(t), y = d.getUTCFullYear() + n, m = d.getUTCMonth();
    var r = Date.UTC(y, m, d.getUTCDate());
    // 2월 29일처럼 그 해에 없는 날이면 그 달의 마지막 날로 맞춘다.
    if (new Date(r).getUTCMonth() !== m) r = Date.UTC(y, m + 1, 0);
    return r;
  }
  function dueState(due, today, done) {
    if (done != null) return done <= due ? "done" : "late";
    if (today == null) return "open";
    var left = diffDays(due, today);
    return left < 0 ? "past" : left <= 2 ? "soon" : "open";
  }
  function computeBaggage(inp) {
    inp = inp || {};
    var r = { input: inp, checks: [], todo: [], deadlines: [], evidence: [] };
    var kind = BAG_KIND[inp.kind] ? inp.kind : null;
    var scope = inp.scope === "domestic" ? "domestic" : "intl";
    var rule = BAG_RULES[scope];
    r.kind = kind; r.kindName = kind ? BAG_KIND[kind] : ""; r.scope = scope;
    var arrived = parse(inp.arrived), received = parse(inp.received), today = parse(inp.today), noticed = parse(inp.noticed);
    r.arrived = arrived; r.received = received; r.today = today; r.noticed = noticed;
    if (!kind) { r.status = "ask"; r.ask = "수하물에 어떤 문제가 생겼는지 골라 주세요(파손, 늦게 도착, 아직 못 받음)."; return r; }
    if (!arrived) { r.status = "ask"; r.ask = "항공편이 도착한 날(도착했어야 하는 날)을 넣어 주세요."; return r; }
    if (received != null && received < arrived) { r.status = "ask"; r.ask = "수하물을 받은 날이 항공편 도착일보다 빨라요. 날짜를 다시 확인해 주세요."; return r; }
    if (noticed != null && noticed < arrived) { r.status = "ask"; r.ask = "항공사에 알린 날이 항공편 도착일보다 빨라요. 날짜를 다시 확인해 주세요."; return r; }
    if (kind === "damage" && received == null) { r.status = "ask"; r.ask = "파손된 수하물을 받은 날을 넣어 주세요. 보통 도착한 날과 같아요."; return r; }
    if (kind === "lost" && received != null) { r.status = "ask"; r.ask = "수하물을 이미 받았다면 ‘늦게 도착’을 골라 주세요."; return r; }
    r.status = "ok";
    // 국제선 한도는 5년마다 바뀐다. 2024.12.28 전에 도착한 편에는 그 전 한도(2019.12.28부터 1,288 SDR)를 쓴다.
    var limitSdr = rule.limitSdr, oldLimit = false;
    if (scope === "intl" && arrived < Date.UTC(2024, 11, 28)) { limitSdr = 1288; oldLimit = true; }
    r.rule = { name: rule.name, limitSdr: limitSdr, limitFrom: oldLimit ? "2019.12.28" : rule.limitFrom, noticeArt: rule.noticeArt, limitArt: rule.limitArt, suitArt: rule.suitArt, lostArt: rule.lostArt };
    rule = r.rule;

    // 1) 서면 이의(통지) 기한
    var notice = null;
    if (kind === "damage") {
      notice = { key: "notice", label: "항공사에 서면으로 알릴 기한", due: addDays(received, 7), days: 7, from: "받은 날",
        basis: scope === "intl" ? "몬트리올 협약 제31조 제2항 · 위탁수하물 손상은 수령일로부터 7일 이내" : "상법 제911조 제1항 · 수령 후 지체 없이, 바로 알 수 없는 훼손은 수령한 날부터 7일 이내" };
    } else if (kind === "delay" && received != null) {
      notice = { key: "notice", label: "항공사에 서면으로 알릴 기한", due: addDays(received, 21), days: 21, from: "받은 날",
        basis: scope === "intl" ? "몬트리올 협약 제31조 제2항 · 지연은 수하물을 처분할 수 있는 날로부터 21일 이내" : "상법 제911조 제2항 · 연착은 위탁수하물을 처분할 수 있는 날부터 21일 이내" };
    }
    if (notice) {
      notice.state = dueState(notice.due, today, noticed);
      notice.left = today == null ? null : diffDays(notice.due, today);
      r.deadlines.push(notice); r.notice = notice;
    }
    // 2) 아직 못 받은 수하물: 21일이 지나면 분실로 보고 권리를 행사할 수 있다(국제선만 명문 규정)
    if ((kind === "lost" || (kind === "delay" && received == null)) && scope === "intl") {
      var lf = addDays(arrived, 21);
      var lost = { key: "lost", label: "이 날이 지나도 오지 않으면 분실로 보고 청구할 수 있어요", due: lf, days: 21, from: "도착했어야 하는 날",
        basis: "몬트리올 협약 제17조 제3항 · 도착했어야 하는 날로부터 21일이 지나도 오지 않으면 권리 행사 가능", after: true };
      lost.left = today == null ? null : diffDays(lf, today);
      lost.state = today == null ? "open" : today > lf ? "reached" : "waiting";
      r.deadlines.push(lost); r.lostFrom = lost;
    }
    // 3) 소송 기한
    var suitDue = addYears(arrived, 2);
    var suit = { key: "suit", label: "소송을 낼 수 있는 마지막 날", due: suitDue, from: "도착한 날(도착했어야 하는 날)",
      basis: scope === "intl" ? "몬트리올 협약 제35조 제1항 · 2년 안에 제기하지 않으면 권리 소멸" : "상법 제902조 · 2년 이내에 재판상 청구가 없으면 책임 소멸" };
    suit.left = today == null ? null : diffDays(suitDue, today);
    suit.state = today == null ? "open" : suit.left < 0 ? "past" : "open";
    r.deadlines.push(suit); r.suit = suit;

    // 책임 한도
    var declared = inp.declared === "" || inp.declared == null ? null : Math.max(0, +inp.declared);
    var loss = inp.loss === "" || inp.loss == null ? null : Math.max(0, +inp.loss);
    var rate = inp.sdrKrw === "" || inp.sdrKrw == null ? null : +inp.sdrKrw;
    if (!(rate > 0)) rate = null;
    var lim = { sdr: rule.limitSdr, perPassenger: true, krw: rate == null ? null : Math.round(rule.limitSdr * rate), rate: rate, declared: declared };
    lim.capKrw = declared != null && declared > 0 ? declared : lim.krw;
    lim.capBasis = declared != null && declared > 0 ? "declared" : "sdr";
    r.limit = lim; r.loss = loss;
    if (loss != null && lim.capKrw != null) { r.claimable = Math.min(loss, lim.capKrw); r.overLimit = loss > lim.capKrw; }
    else { r.claimable = null; r.overLimit = null; }

    // 판정(화면 맨 위에 쓸 한 줄)
    if (notice && notice.state === "past") { r.verdict = "late"; r.verdictText = "서면으로 알릴 기한이 지났어요"; }
    else if (notice && notice.state === "late") { r.verdict = "late"; r.verdictText = "기한이 지난 뒤에 알렸어요"; }
    else if (notice && notice.state === "done") { r.verdict = "done"; r.verdictText = "기한 안에 알렸어요"; }
    else if (notice) { r.verdict = notice.state === "soon" ? "soon" : "open"; r.verdictText = notice.left == null ? "서면으로 알릴 기한이 있어요" : notice.left === 0 ? "오늘이 서면으로 알릴 마지막 날이에요" : "서면으로 알릴 기한이 " + notice.left + "일 남았어요"; }
    else if (r.lostFrom) { r.verdict = r.lostFrom.state === "reached" ? "open" : "waiting"; r.verdictText = r.lostFrom.state === "reached" ? "21일이 지났어요. 분실로 보고 배상을 청구할 수 있어요" : r.lostFrom.left == null ? "21일이 지나도 오지 않으면 분실로 청구할 수 있어요" : r.lostFrom.left === 0 ? "오늘까지 오지 않으면 내일부터 분실로 청구할 수 있어요" : "분실로 볼 수 있는 21일째까지 " + r.lostFrom.left + "일 남았어요"; }
    else { r.verdict = "open"; r.verdictText = kind === "lost" ? "법에 날짜로 정해진 것은 소송 기한뿐이에요. 분실로 인정하는 시점은 항공사 운송약관을 확인하세요" : "수하물을 받으면 그날부터 21일 안에 서면으로 알려야 해요"; }

    // 확인할 것
    if (notice && (notice.state === "past" || notice.state === "late")) {
      r.checks.push(scope === "intl"
        ? "몬트리올 협약 제31조 제4항은 기한 안에 이의를 제기하지 않으면 항공사에 소송을 낼 수 없다고 정해요(항공사 쪽 사기는 예외). 공항에서 수하물 사고 신고서를 쓰는 등 기한 안에 서면으로 알린 기록이 있는지 먼저 찾아보세요."
        : "상법 제911조는 기한 안에 통지를 보내도록 정해요. 공항에서 수하물 사고 신고서를 쓰는 등 기한 안에 서면이나 전자문서로 알린 기록이 있는지 먼저 찾아보세요.");
    }
    if (kind === "damage" && scope === "domestic") r.checks.push("상법은 훼손을 발견하면 ‘지체 없이’ 알리도록 하고, 바로 알 수 없었던 경우에만 7일을 줘요. 겉으로 보이는 파손은 공항에서 바로 신고하는 것이 안전해요.");
    if (kind === "delay" && received == null) r.checks.push("수하물을 받으면 그날부터 21일 안에 서면으로 알려야 해요. 받은 날을 넣으면 기한을 날짜로 바꿔 드려요.");
    if (kind === "lost" && scope === "domestic") r.checks.push("상법에는 ‘21일이 지나면 분실로 본다’는 조항이 따로 없어요. 항공사가 분실을 인정하는 시점은 그 항공사 운송약관을 확인해야 해요.");
    if (inp.carryOn) r.checks.push(scope === "intl" ? "기내에 들고 탄 짐은 항공사나 직원의 과실 때문일 때만 항공사가 책임져요(몬트리올 협약 제17조 제2항)." : "기내에 들고 탄 짐은 항공사나 직원의 고의·과실 때문일 때만 항공사가 책임져요(상법 제908조 제2항).");
    if (declared != null && declared > 0) r.checks.push("짐을 맡길 때 가격을 신고했다면 한도는 신고 금액이에요. 다만 항공사가 신고 금액이 실제 가치보다 크다고 증명하면 실제 가치까지만 배상해요.");
    else r.checks.push("짐을 맡길 때 가격을 신고하고 추가 요금(종가요금)을 냈다면 한도는 " + rule.limitSdr.toLocaleString("ko-KR") + " SDR이 아니라 신고 금액이에요.");
    r.checks.push("한도는 ‘이만큼 준다’가 아니라 ‘여기까지만 책임진다’는 뜻이에요. 실제 손해를 영수증 등으로 증명한 만큼만 배상받아요.");
    if (kind === "damage") r.checks.push("짐 자체의 결함이나 성질 때문에 생긴 손해는 항공사가 책임지지 않아요(" + (scope === "intl" ? "몬트리올 협약 제17조 제2항" : "상법 제908조 제1항") + ").");
    if (kind === "delay") r.checks.push("항공사가 손해를 피하려고 합리적으로 요구되는 조치를 다했다고 증명하면 지연 책임을 지지 않아요(" + (scope === "intl" ? "몬트리올 협약 제19조" : "상법 제909조") + ").");
    if (oldLimit) r.checks.push("2024.12.28 전에 도착한 항공편이라 그때의 한도(1,288 SDR)를 썼어요. 지금 한도는 1,519 SDR이에요." + (arrived < Date.UTC(2019, 11, 28) ? " 2019.12.28 전에 도착한 편은 한도가 또 달라요." : ""));
    if (rate == null) r.checks.push("원화 금액은 계산하지 않았어요. 1 SDR의 원화 환율(IMF 고시)을 넣으면 한도를 원화로 바꿔 드려요.");
    else r.checks.push("원화 한도는 넣어 주신 환율(1 SDR = " + won(rate) + "원)로 바꾼 값이에요. 실제 환산일의 환율에 따라 달라져요.");

    // 지금 할 일
    if (received == null && kind !== "damage") r.todo.push("아직 공항이라면 수하물 찾는 곳의 항공사 데스크에서 수하물 사고 신고서를 쓰고 접수 번호가 적힌 사본을 받으세요.");
    if (kind === "damage") r.todo.push("파손 부위와 가방 전체, 수하물 꼬리표를 사진으로 남기세요.");
    if (notice && notice.state !== "done" && notice.state !== "late") r.todo.push("항공사에 서면(웹 양식·이메일 등 기록이 남는 방법)으로 " + (kind === "damage" ? "파손" : "지연") + " 사실을 알리세요. 말로만 한 신고는 기한을 지킨 증거가 되기 어려워요.");
    if (kind === "delay" || kind === "lost") r.todo.push("짐이 없는 동안 꼭 필요해서 산 물건(세면도구, 속옷, 옷 등)의 영수증을 모으세요.");
    if (kind === "lost") r.todo.push("가방 안에 있던 물건 목록과 구입 시기·가격을 적어 두세요. 구매 내역이나 사진이 있으면 함께 모으세요.");
    if (kind === "damage") r.todo.push("수리 견적서나 같은 제품의 구입 영수증을 준비하세요.");
    r.todo.push("여행자보험이나 카드 부가 보험에 수하물 특약이 있는지 확인하세요. 보험사 청구에도 항공사 접수 서류가 필요해요.");

    r.evidence = ["탑승권과 e-티켓 확인증", "수하물 꼬리표(짐 맡길 때 받은 스티커)", "수하물 사고 신고서 사본과 접수 번호"];
    if (kind === "damage") r.evidence.push("파손 사진", "수리 견적서 또는 구입 영수증");
    if (kind === "delay" || kind === "lost") r.evidence.push("짐이 없는 동안 산 필수품 영수증");
    if (kind === "lost") r.evidence.push("가방과 내용물 목록, 구입 증빙");
    if (kind === "delay" && received != null) r.evidence.push("수하물을 실제로 받은 날을 보여 주는 기록(배송 문자 등)");
    r.evidence.push("항공사와 주고받은 메일·채팅 기록");
    return r;
  }

  /* 여권 문제(두고 옴·분실·훼손·유효기간)와 긴급여권 판단. 외교부 여권안내(passport.go.kr) 원문에 적힌 값만 쓴다(2026.11.30 확인).
     - 긴급여권: 수수료 50,000원(친족 사망·위독 증빙 시 17,000원), 단수여권·유효기간 1년, 구비서류, 발급 불가 대상
     - 공항 여권민원센터 운영시간: 인천 1터미널 09:00~18:00(토·일 정상근무, 법정공휴일 휴무), 인천 2터미널·김해 09:00~18:00(365일)
     - 나라별 인정 여부는 ‘긴급여권 국가별 인정현황’ 문서에서 읽은 값을 호출하는 쪽이 넘겨준다(recog).
     발급에 걸리는 시간은 원문에 없어서 계산하지 않는다. 민원센터가 열려 있는 시간만 따진다. */
  var PP_FEE = { normal: 50000, humanitarian: 17000, refund: 33000 };
  var PP_CENTERS = {
    icn1: { name: "인천공항 제1여객터미널 여권민원센터", open: 9 * 60, close: 18 * 60, closedHoliday: true, hours: "09:00~18:00 (토·일 정상근무, 법정공휴일 휴무)" },
    icn2: { name: "인천공항 제2여객터미널 여권민원센터", open: 9 * 60, close: 18 * 60, closedHoliday: false, hours: "09:00~18:00 (365일 운영)" },
    pus: { name: "김해공항 국제선 여권민원센터", open: 9 * 60, close: 18 * 60, closedHoliday: false, hours: "09:00~18:00 (365일 운영)" }
  };
  var PP_SITUATION = { forgot: "여권을 두고 옴", lost: "여권 분실", damaged: "여권 훼손", expired: "유효기간 만료·부족", check: "출발 전 점검" };
  var PP_DOCS = ["긴급여권 발급신청 사유서", "여권발급신청서 1매", "여권용 사진 1매(6개월 이내 촬영)", "신분증", "항공권 사본(인천공항·김해공항 여권민원센터 접수 시 필수)"];
  function hmText(min) { var h = Math.floor(min / 60), m = min % 60; return (h ? h + "시간" : "") + (m || !h ? (h ? " " : "") + m + "분" : ""); }
  function clock(min) { var p = function (x) { return (x < 10 ? "0" : "") + x; }; return p(Math.floor(min / 60)) + ":" + p(min % 60); }
  // 지금부터 출발까지 민원센터가 열려 있는 시간(분)과 그 구간들. 시각은 모두 한국 시각의 벽시계 값이다.
  function centerWindow(c, now, dep, holidayToday) {
    var out = { total: 0, slots: [] };
    var day0 = Math.floor(now / 86400000) * 86400000;
    for (var d = day0; d <= dep; d += 86400000) {
      if (c.closedHoliday && d === day0 && holidayToday) continue;
      var a = Math.max(now, d + c.open * 60000), b = Math.min(dep, d + c.close * 60000);
      if (b > a) { out.total += Math.round((b - a) / 60000); out.slots.push({ from: a, to: b }); }
    }
    return out;
  }
  function monthsBetween(a, b) { // a에서 b까지 꽉 찬 달 수와 남는 날
    var da = new Date(a), db = new Date(b);
    var m = (db.getUTCFullYear() - da.getUTCFullYear()) * 12 + (db.getUTCMonth() - da.getUTCMonth());
    var probe = Date.UTC(da.getUTCFullYear(), da.getUTCMonth() + m, da.getUTCDate());
    if (new Date(probe).getUTCDate() !== da.getUTCDate()) probe = Date.UTC(da.getUTCFullYear(), da.getUTCMonth() + m + 1, 0);
    if (probe > b) { m -= 1; probe = Date.UTC(da.getUTCFullYear(), da.getUTCMonth() + m, da.getUTCDate()); if (new Date(probe).getUTCDate() !== da.getUTCDate()) probe = Date.UTC(da.getUTCFullYear(), da.getUTCMonth() + m + 1, 0); }
    return { months: m, days: diffDays(b, probe) };
  }
  function computePassport(inp) {
    inp = inp || {};
    var r = { input: inp, checks: [], todo: [], centers: [] };
    var sit = PP_SITUATION[inp.situation] ? inp.situation : null;
    r.situation = sit; r.situationName = sit ? PP_SITUATION[sit] : "";
    if (!sit) { r.status = "ask"; r.ask = "어떤 상황인지 골라 주세요(두고 옴, 분실, 훼손, 유효기간, 출발 전 점검)."; return r; }
    var dep = parseDT(inp.departAt), now = parseDT(inp.now);
    if (!dep) { r.status = "ask"; r.ask = "항공편 출발 일시를 넣어 주세요."; return r; }
    if (!now) { r.status = "ask"; r.ask = "지금 시각을 알 수 없어요."; return r; }
    r.dep = dep; r.now = now; r.minutesToDeparture = Math.round((dep - now) / 60000);
    var depDay = parse(String(inp.departAt).slice(0, 10));
    var expiry = parse(inp.expiry), ret = parse(inp.returnDate);
    r.status = "ok";

    // 여권 잔여 유효기간(일반 여권을 들고 가는 경우)
    if (expiry != null) {
      var v = { expiry: expiry, expiredAtDeparture: expiry < depDay, expiredBeforeReturn: ret != null && expiry < ret };
      if (!v.expiredAtDeparture) { var mb = monthsBetween(depDay, expiry); v.monthsLeft = mb.months; v.daysLeft = mb.days; v.under6 = mb.months < 6; v.under3 = mb.months < 3; }
      r.validity = v;
    }

    // 긴급여권
    var e = { fee: inp.humanitarian ? PP_FEE.humanitarian : PP_FEE.normal, humanitarian: !!inp.humanitarian, docs: PP_DOCS.slice(), blocked: [] };
    if (inp.lost3in5) e.blocked.push("5년 이내에 여권을 3회 이상 분실한 사람은 긴급여권을 발급받을 수 없어요(여권법 제11조 제2항 제1호).");
    var rec = inp.recog && inp.recog.status ? inp.recog : null;
    e.recog = rec;
    e.recogClass = !rec ? "unknown" : /^불인정/.test(rec.status) ? "no" : /^제한적 인정/.test(rec.status) ? "limited" : /^인정/.test(rec.status) ? "yes" : "unknown";
    e.recogSplit = !!rec && /\(/.test(rec.status); // 예: 미국 ‘불인정 (괌,사이판 제한적 인정)’
    var keys = inp.center && PP_CENTERS[inp.center] ? [inp.center] : ["icn1", "icn2", "pus"];
    var best = 0;
    keys.forEach(function (k) {
      var c = PP_CENTERS[k], w = centerWindow(c, now, dep, !!inp.holidayToday);
      var nowMin = Math.round((now - Math.floor(now / 86400000) * 86400000) / 60000);
      var openNow = nowMin >= c.open && nowMin < c.close && !(c.closedHoliday && inp.holidayToday);
      r.centers.push({ key: k, name: c.name, hours: c.hours, openNow: openNow, openMinutesBeforeDeparture: w.total, slots: w.slots, closedToday: !!(c.closedHoliday && inp.holidayToday) });
      best = Math.max(best, w.total);
    });
    e.openMinutes = best;
    r.emergency = e;

    var needsNew = sit === "lost" || sit === "damaged" || (sit === "expired") || (r.validity && (r.validity.expiredAtDeparture || r.validity.expiredBeforeReturn));
    if (sit === "check") {
      if (!r.validity) { r.verdict = "ask_expiry"; r.verdictText = "여권 만료일을 넣으면 출발일 기준 남은 유효기간을 계산해요"; }
      else if (r.validity.expiredAtDeparture) { r.verdict = "renew"; r.verdictText = "출발일에 여권이 이미 만료돼요. 재발급이 필요해요"; }
      else if (r.validity.expiredBeforeReturn) { r.verdict = "renew"; r.verdictText = "귀국하기 전에 여권이 만료돼요. 재발급이 필요해요"; }
      else if (r.validity.under6) { r.verdict = "warn"; r.verdictText = "출발일 기준 남은 유효기간이 " + r.validity.monthsLeft + "개월 " + r.validity.daysLeft + "일이에요. 목적지 요건을 확인하세요"; }
      else { r.verdict = "ok"; r.verdictText = "출발일 기준 남은 유효기간이 " + r.validity.monthsLeft + "개월 " + r.validity.daysLeft + "일이에요"; }
    } else if (r.minutesToDeparture <= 0) { r.verdict = "departed"; r.verdictText = "출발 시각이 이미 지났어요. 항공사에 다음 편 변경과 환불 조건을 물어보세요"; }
    else if (e.blocked.length) { r.verdict = "blocked"; r.verdictText = "긴급여권 발급 불가 대상이에요"; }
    else if (e.recogClass === "no" && !e.recogSplit) { r.verdict = "no_recog"; r.verdictText = "목적지(" + rec.name + ")는 긴급여권을 인정하지 않아요. 긴급여권으로는 갈 수 없어요"; }
    else if (best === 0) { r.verdict = "too_late"; r.verdictText = "출발 전에 공항 여권민원센터가 열려 있는 시간이 없어요(운영 09:00~18:00)"; }
    else if (e.recogClass === "unknown") { r.verdict = "need_country"; r.verdictText = "목적지를 고르면 그 나라가 긴급여권을 받는지 확인해요"; }
    else if (e.recogClass === "limited" || e.recogSplit) { r.verdict = "limited"; r.verdictText = "목적지(" + rec.name + ")는 긴급여권을 조건부로만 인정해요. 아래 조건에 맞는지 먼저 확인하세요"; }
    else { r.verdict = "possible"; r.verdictText = "목적지(" + rec.name + ")는 긴급여권을 인정해요. 민원센터가 열려 있는 동안 출발까지 " + hmText(best) + " 남았어요"; }

    // 지금 할 일
    if (sit !== "check" && r.minutesToDeparture > 0) {
      if (sit === "forgot") r.todo.push("먼저 집에 있는 여권을 출발 전에 받을 방법(가족, 퀵서비스)이 있는지 확인하세요. 내 여권이 오면 긴급여권이 필요 없어요.");
      if (r.verdict === "possible" || r.verdict === "limited" || r.verdict === "need_country") {
        r.todo.push("항공사 카운터에 사정을 알리고 탑승 수속 마감 시각을 물어보세요.");
        r.todo.push("여권민원센터로 가기 전에 영사안전콜센터(02-3210-0404)나 민원센터에 지금 접수하면 출발 전에 받을 수 있는지 확인하세요. 발급에 걸리는 시간은 공식 안내에 숫자로 나와 있지 않아요.");
        r.todo.push("구비서류를 챙기세요: " + PP_DOCS.join(", ") + ".");
      }
      if (r.verdict === "limited") r.todo.push("조건(잔여 유효기간, 사증, 출국만 인정 등)은 항공사와 그 나라 대사관에도 확인하세요. 조건에 안 맞으면 탑승이 거절될 수 있어요.");
      if (r.verdict === "no_recog" || r.verdict === "too_late" || r.verdict === "blocked") {
        r.todo.push("항공사에 항공편 변경과 환불 조건을 바로 물어보세요. 출발 전에 연락해야 예약부도(노쇼) 위약금을 피할 수 있어요.");
        if (sit !== "forgot") r.todo.push("일반 여권 재발급을 신청하고, 받을 수 있는 날에 맞춰 일정을 다시 잡으세요.");
      }
      if (sit === "lost") r.todo.push("분실 신고를 하면 그 여권은 다시 쓸 수 없어요. 정말 잃어버린 것인지 먼저 확인하세요.");
    }
    if (sit === "check" && r.validity) {
      if (r.verdict === "renew") r.todo.push("여권 재발급을 신청하세요. 가까운 여권 접수 기관이나 정부24 온라인 재발급을 이용할 수 있어요.");
      if (r.verdict === "warn") r.todo.push("목적지 나라가 요구하는 여권 잔여 유효기간을 외교부 해외안전여행과 그 나라 대사관에서 확인하세요. 모자라면 지금 재발급을 신청하세요.");
    }

    // 확인할 것
    if (e.recogClass !== "unknown" && sit !== "check") {
      r.checks.push("긴급여권은 한 번만 쓸 수 있는 단수여권이고 유효기간은 1년이에요. 전자여권이 아니에요.");
      r.checks.push("수수료는 " + won(e.fee) + "원이에요." + (e.humanitarian ? " 친족 사망·위독 증빙서류를 낼 때의 금액이에요." : " 친족 사망·위독 증빙서류를 내면 " + won(PP_FEE.humanitarian) + "원이고, 신청 후 6개월 안에 증빙을 내면 " + won(PP_FEE.refund) + "원을 돌려받을 수 있어요."));
    }
    if (rec && sit !== "check") r.checks.push("인정 여부는 외교부 문서(" + (rec.as_of || "") + " 기준)에서 읽은 값이에요. 각국 요건은 예고 없이 바뀔 수 있어 방문국 정부와 항공사에 다시 확인해야 한다고 문서에 적혀 있어요.");
    if (r.validity && r.validity.under6 && !r.validity.expiredAtDeparture && sit === "check") r.checks.push("나라마다 요구하는 잔여 유효기간이 달라요. 따져봄은 일반 여권의 나라별 요건 표를 아직 갖고 있지 않아서 통과 여부를 판정하지 않았어요.");
    if (sit !== "check" && r.minutesToDeparture > 0) r.checks.push("공항 밖에서는 시·도청과 서울의 구청 등에서도 긴급여권을 접수해요. 운영시간은 기관마다 달라서 가기 전에 확인해야 해요.");
    if (inp.holidayToday) r.checks.push("오늘이 법정공휴일이면 인천공항 제1터미널 민원센터는 쉬어요. 제2터미널과 김해공항은 365일 운영해요.");
    r.needsNewPassport = !!needsNew;
    return r;
  }

  /* 일반여권 무사증 입국: 외교부 해외안전여행 ‘무사증 입국가능 국가/지역’ 표에서 읽은 값을 호출하는 쪽이 넘겨준다(visa).
     표에 숫자로 적힌 체류 가능 기간과 내 일정(출국일~귀국일, 양쪽 날 포함)만 비교한다. 여권 잔여 유효기간 요건은 이 표에 없어서 판정하지 않는다. */
  function addMonthsClamp(t, n) {
    var d = new Date(t), r = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate());
    if (new Date(r).getUTCDate() !== d.getUTCDate()) r = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0);
    return r;
  }
  function computeEntry(inp) {
    inp = inp || {};
    var v = inp.visa && inp.visa.name ? inp.visa : null;
    var r = { checks: [], visa: v };
    if (!v) { r.status = "ask"; r.cls = "unknown"; r.text = "목적지를 고르면 외교부 표에서 무사증 입국 가능 여부를 찾아요."; return r; }
    r.status = "ok";
    var dep = parse(inp.departDate), ret = parse(inp.returnDate);
    if (dep != null && ret != null && ret >= dep) r.stayDays = diffDays(ret, dep) + 1;
    if (v.visa_free === false) { r.cls = "visa_needed"; r.text = "일반여권으로는 무사증 입국이 안 되는 곳이에요. 사증(비자)이 필요해요"; }
    else if (v.visa_free == null) { r.cls = "no_data"; r.text = "외교부 표에 이 나라의 일반여권 칸이 비어 있어요. 사증이 필요한지 따로 확인해야 해요"; }
    else {
      r.cls = "visa_free";
      r.text = "일반여권으로 무사증 입국이 가능해요 · " + v.general;
      if (r.stayDays != null && (v.days != null || v.months != null)) {
        var within = v.days != null ? r.stayDays <= v.days : addDays(ret, 1) <= addMonthsClamp(dep, v.months);
        r.stayWithin = within;
        r.stayText = "내 일정은 " + r.stayDays + "일(출국일과 귀국일 포함)이고 표의 기간은 " + (v.days != null ? v.days + "일" : v.months + "개월") + "이에요. " + (within ? "기간 안이에요." : "기간을 넘어요. 사증이 필요할 수 있어요.");
        if (!within) r.cls = "over_stay";
        if (within && v.days != null && r.stayDays === v.days) r.checks.push("일정이 허용 기간과 딱 같아요. 입국일을 어떻게 세는지는 나라마다 달라서 하루 여유를 두는 편이 안전해요.");
      } else if (r.stayDays != null) r.checks.push("표의 기간이 숫자 하나로 적혀 있지 않아서 내 일정과 자동으로 비교하지 않았어요. 위 원문을 읽고 확인하세요.");
      if (v.window_days) r.checks.push("‘" + v.general + "’은 " + v.window_days + "일 동안 머문 날을 모두 더해 " + v.days + "일까지라는 뜻이에요. 최근에 다녀온 적이 있으면 그 날수도 더해야 해요.");
      var until = parse(v.valid_until);
      if (until != null) {
        r.validUntil = until;
        if (dep != null && dep > until) { r.cls = "measure_ended"; r.text = "표의 무사증 조치는 " + fmtDate(until, true) + "까지예요. 출국일에는 끝나 있을 수 있어요"; r.checks.push("연장됐는지 외교부 해외안전여행 공지와 그 나라 대사관에서 확인하세요. 연장되지 않았으면 사증이 필요해요."); }
        else if (ret != null && ret > until) r.checks.push("표의 무사증 조치는 " + fmtDate(until, true) + "까지예요. 그 뒤에도 머무는 일정이라 연장 여부를 확인해야 해요.");
        else r.checks.push("한시 조치예요(" + fmtDate(until, true) + "까지).");
      } else if (v.condition) r.checks.push("표에 조건이 붙어 있어요: " + v.condition);
    }
    if (v.eta) { r.eta = v.eta; r.checks.unshift("무사증이어도 전자여행허가(" + v.eta + ")를 출발 전에 받아야 한다고 외교부가 안내해요."); }
    (v.notes || []).forEach(function (n) { if (!v.eta || n.indexOf(v.eta) < 0) r.checks.push("표의 비고: " + n); });
    if (r.cls !== "visa_needed") r.checks.push("사증면제는 관광·방문·경유 같은 비영리 목적에만 적용돼요. 취업·유학·장기 체류는 따로 사증이 필요해요.");
    if (r.cls === "visa_needed") r.checks.push("도착비자나 전자비자를 받을 수 있는지는 이 표에 없어요. 그 나라 대사관에서 확인하세요.");
    r.checks.push("이 표에는 여권 잔여 유효기간 요건이 없어요. 몇 개월이 남아야 하는지는 방문국 대사관이나 항공사에서 확인하세요.");
    return r;
  }

  g.Ttj = { computeEntry: computeEntry, computePassport: computePassport, PP_CENTERS: PP_CENTERS, PP_FEE: PP_FEE, hmText: hmText, computeBaggage: computeBaggage, BAG_RULES: BAG_RULES, compute: compute, computeDelay: computeDelay, predictDelay: predictDelay, objectionDates: objectionDates, TURN_DEFAULT: TURN_DEFAULT, fmtTime: fmtTime, TABLE: TABLE, TIERS: TIERS, BANDS: BANDS, FARES: FARES, SELLERS: SELLERS, fmtDate: fmtDate, won: won, parse: parse, addDays: addDays };
})(typeof window !== "undefined" ? window : globalThis);
