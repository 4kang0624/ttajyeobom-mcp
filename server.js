// 따져봄 계산 MCP 서버
// 웹 체험판과 같은 계산 코드(src/calc.js)와 외교부 자료(src/data.js)를 MCP 도구로 내보낸다.
// MCP Streamable HTTP, 상태 없음(stateless). 주소: POST /mcp
const http = require("http");
const vm = require("vm");
const fs = require("fs");
const path = require("path");
const { z } = require("zod");
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { SETS } = require("./src/phrases.js");
const { PP_ALIAS, VF_ALIAS } = require("./src/aliases.js");

// ---------- 계산 코드와 자료 불러오기 (웹 체험판과 같은 파일) ----------
const box = {};
box.window = box; box.globalThis = box;
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, "src/calc.js"), "utf8"), box);
vm.runInContext(fs.readFileSync(path.join(__dirname, "src/data.js"), "utf8"), box);
const T = box.Ttj;
const PRE = box.TTJ_PRELOAD;
const ppData = PRE["data/emergency-passport.json"];
const vfData = PRE["data/visa-free.json"];
const ppByName = {}, vfByName = {};
ppData.countries.forEach((c) => { ppByName[c.name.replace(/\s+/g, "")] = c; });
vfData.countries.forEach((c) => {
  const n = c.name.replace(/\s+/g, "");
  vfByName[n] = c;
  const m = /^(.*?)\((.*?)\)$/.exec(n);
  if (m) { if (!vfByName[m[1]]) vfByName[m[1]] = c; if (!vfByName[m[2]]) vfByName[m[2]] = c; }
});
function ppLookup(name) {
  const n = String(name || "").replace(/\s+/g, "").trim();
  if (!n) return null;
  const key = ppByName[n] ? n : PP_ALIAS[n] && ppByName[PP_ALIAS[n]] ? PP_ALIAS[n] : null;
  if (!key) return null;
  const c = ppByName[key];
  return { name: c.name, asked: n !== c.name ? n : null, status: c.status, notes: c.notes || [], as_of: ppData.as_of };
}
function vfLookup(name) {
  const n = String(name || "").replace(/\s+/g, "").trim();
  if (!n) return null;
  const c = vfByName[n] || vfByName[VF_ALIAS[n] || ""];
  return c ? Object.assign({ as_of: vfData.as_of_text }, c) : null;
}

// ---------- 공통 ----------
const won = (n) => Math.round(n).toLocaleString("ko-KR");
const fd = (t) => T.fmtDate(t, true);
function seoulNow() {
  const d = new Date(Date.now() + 9 * 3600e3), p = (x) => (x < 10 ? "0" : "") + x;
  return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) + "T" + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
}
const DATE = /^\d{4}-\d{2}-\d{2}$/, DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const okDate = (v) => (DATE.test(String(v || "")) ? String(v) : "");
const okDT = (v) => (DT.test(String(v || "")) ? String(v) : "");
const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : "");
const out = (o) => ({ content: [{ type: "text", text: JSON.stringify(o, null, 1) }] });
const DISCLAIMER = "법률 자문이 아니라 공개된 규정에 따른 계산이다. 실제 금액은 예약 화면과 구매처 안내가 최종 기준이다.";

const PLACES = {
  "일본": "short", "중국": "short", "홍콩": "short", "대만": "short", "몽골": "short", "블라디보스토크": "short", "이르쿠츠크": "short",
  "동남아": "mid", "서남아": "mid", "타슈켄트": "mid",
  "미주": "long", "유럽": "long", "중동": "long", "대양주": "long", "아프리카": "long"
};
const SOURCES = {
  ke: "대한항공 「한국 출발 항공편 환불 위약금」 일반석 https://www.koreanair.com/contents/booking/reservation-guide/change-and-refund/ticket-refund?hl=ko",
  law: "소비자분쟁해결기준 [별표 Ⅱ] 항공(국제여객) https://www.law.go.kr/행정규칙/소비자분쟁해결기준",
  mrt: "마이리얼트립 고객지원 「[국제선] 취소/환불」 https://help.myrealtrip.com/hc/ko/articles/360055371931",
  trip: "트립닷컴 이용약관 https://kr.trip.com/contents/service-guideline/terms.html?locale=ko-KR&curr=KRW",
  mc: "몬트리올 협약(국제항공운송에 있어서의 일부 규칙 통일에 관한 협약) https://www.law.go.kr/조약/국제항공운송에있어서의일부규칙통일에관한협약",
  pp: "외교부 여권안내 긴급여권 https://www.passport.go.kr/home/kor/contents.do?menuPos=14",
  vf: "외교부 해외안전여행 무사증 입국가능 국가 https://www.0404.go.kr/bbs/contsPst/MST0000000000113/13/detail"
};

function buildServer() {
  const server = new McpServer({ name: "ttajyeobom-calc", version: "1.0.0" });

  // 1) 취소 환불
  server.registerTool("calculate_refund", {
    title: "항공권 취소 환불 계산",
    description: "대한항공 국제선 일반석(전체 여정의 첫 출발지가 한국) 항공권을 취소할 때 돌려받을 금액을 대한항공 위약금 표와 구매처 수수료로 계산한다. 환불 금액·위약금·수수료를 말하기 전에 반드시 부른다. 결과의 숫자만 그대로 인용한다. 대한항공이 아닌 항공사는 계산하지 않는다.",
    inputSchema: {
      airline: z.string().optional().describe("항공사 이름. 대한항공이 아니면 계산하지 않는다"),
      seller: z.enum(["ke", "mrt", "trip", "other"]).describe("구매처. ke=대한항공 직접, mrt=마이리얼트립, trip=트립닷컴, other=그 밖의 여행사"),
      destination: z.enum(Object.keys(PLACES)).describe("도착지 구분. 미국·캐나다는 미주, 베트남·태국·필리핀 등은 동남아, 인도 등은 서남아"),
      from_korea: z.boolean().optional().describe("전체 여정의 첫 출발지가 한국인지. 모르면 true"),
      fare: z.enum(["flex", "std", "saver", "unknown"]).describe("운임 종류. 플렉스/스탠다드/세이버, 모르면 unknown"),
      paid_krw: z.number().optional().describe("결제 금액(원)"),
      passengers: z.number().optional().describe("인원 수"),
      issued_date: z.string().optional().describe("발권일 YYYY-MM-DD"),
      depart_date: z.string().describe("출발일 YYYY-MM-DD"),
      request_date: z.string().optional().describe("환불 접수일 YYYY-MM-DD. 오늘 취소하면 비워 둔다"),
      used: z.enum(["none", "partial"]).optional().describe("none=전혀 안 씀, partial=일부 구간 사용"),
      airline_changed_schedule: z.boolean().optional().describe("항공사가 스케줄을 바꿨거나 결항시켰는지"),
      reissued: z.boolean().optional().describe("재발행(변경)한 항공권인지"),
      trip_displayed_fee_krw: z.number().optional().describe("트립닷컴 화면에 표시된 취소 수수료(원)")
    }
  }, async (x) => {
    if (x.airline && !/대한항공|korean ?air|^ke$/i.test(x.airline)) return out({ status: "out_of_scope", message: "이 계산은 대한항공 항공권만 다룬다. 다른 항공사는 e-티켓 확인증의 항공권 제한사항 안내와 구매처 규정을 확인해야 한다." });
    const inp = {
      seller: x.seller, band: PLACES[x.destination], place: x.destination, fromKorea: x.from_korea !== false, fare: x.fare,
      paid: num(x.paid_krw), pax: x.passengers || 1, tripFee: num(x.trip_displayed_fee_krw),
      issued: okDate(x.issued_date), depart: okDate(x.depart_date), request: okDate(x.request_date) || seoulNow().slice(0, 10),
      used: x.used || "none", airlineChange: x.airline_changed_schedule === true, reissued: x.reissued === true
    };
    const r = T.compute(inp);
    const o = { status: r.status, request_date: inp.request };
    if (r.status === "stop") { o.reason = r.stop; return out(o); }
    o.days_before_departure = r.days; o.tier = r.tierLabel; o.band = r.bandName;
    o.exemptions = (r.exemptions || []).map((e) => e.label + ": " + ({ yes: "해당(면제)", check: "확인 필요", no: "해당 없음" })[e.status]);
    if (r.status === "ask") { o.reason = r.ask; o.options = (r.options || []).map((p) => p.name + " 1인 위약금 " + won(p.per) + "원"); return out(o); }
    o.fare = r.fareName; o.passengers = r.pax; o.exempt = !!r.exempt;
    o.airline_penalty_per_person_krw = won(r.penaltyPer); o.airline_penalty_total_krw = won(r.penaltyTotal);
    if (r.sellerFee) { o.seller_fee_krw = won(r.sellerFee); o.seller_fee_label = r.sellerFeeLabel; }
    if (r.tripFee != null) { o.trip_displayed_fee_krw = won(r.tripFee); o.trip_minus_airline_krw = (r.tripDiff >= 0 ? "+" : "-") + won(Math.abs(r.tripDiff)); }
    o.paid_krw = r.paid == null ? null : won(r.paid); o.refund_krw = r.refund == null ? null : won(r.refund);
    if (r.nextStep) o.penalty_rises = fd(r.nextStep.lastDay) + "까지 접수하면 위약금 " + won(r.nextStep.now) + "원, 다음 날부터 " + won(r.nextStep.next) + "원";
    o.checks = r.checks;
    o.sources = [SOURCES.ke, SOURCES.law].concat(x.seller === "mrt" ? [SOURCES.mrt] : x.seller === "trip" ? [SOURCES.trip] : []);
    o.note = DISCLAIMER;
    return out(o);
  });

  // 2) 지연 배상
  server.registerTool("calculate_delay_compensation", {
    title: "지연·결항 배상 계산",
    description: "국제선 항공편이 늦게 도착했을 때 소비자분쟁해결기준 항공(국제여객) 운송지연 기준으로 배상 비율과 금액을 계산한다. 배상 금액을 말하기 전에 반드시 부른다.",
    inputSchema: {
      delay_hours: z.number().describe("도착 지연 시간(시간 단위, 예: 5 또는 4.5)"),
      segment_fare_krw: z.number().optional().describe("지연된 구간의 운임(원)"),
      airline_proved_excuse: z.enum(["unknown", "no", "yes"]).optional().describe("항공사가 기상·점검 등 불가항력 사유를 증명했는지")
    }
  }, async (x) => {
    const d = T.computeDelay({ hours: x.delay_hours, fare: x.segment_fare_krw == null ? "" : x.segment_fare_krw, excuse: x.airline_proved_excuse || "unknown" });
    return out({ status: d.status, reason: d.stop || null, band: d.bandLabel || null, percent: d.pct || null, compensation_krw: d.amount == null ? null : won(d.amount), checks: d.checks,
      airport_requests: "체재가 필요하면 적정 숙식비 등 경비부담(같은 기준). 탑승구 대기 중 식사 쿠폰은 국내 규정상 의무가 아니라 요청이다. 한국 공항에서 기내 대기가 2시간을 넘으면 항공사업법상 음식물 제공 대상이다.",
      sources: [SOURCES.law + " 5) 운송지연"], note: DISCLAIMER });
  });

  // 3) 지연 예측
  server.registerTool("predict_delay", {
    title: "지연 예측(참고 어림)",
    description: "같은 기체의 앞 편 도착 예정 시각에 최소 준비 시간을 더해 내 항공편의 예상 출발 시각을 어림한다. 실시간 운항 정보를 조회하지 않는 참고값임을 함께 말한다.",
    inputSchema: {
      scheduled_departure: z.string().describe("내 항공편 출발 예정 YYYY-MM-DDTHH:MM(출발 공항 현지 시각)"),
      inbound_status: z.enum(["on_time", "delayed", "not_departed", "cancelled"]).optional().describe("같은 기체 앞 편 상태"),
      inbound_eta: z.string().optional().describe("앞 편 도착 예정 YYYY-MM-DDTHH:MM"),
      inbound_departure: z.string().optional().describe("앞 편 출발 예정 YYYY-MM-DDTHH:MM(도착 예정을 모를 때)"),
      inbound_block_minutes: z.number().optional().describe("앞 편 비행시간(분)"),
      aircraft_size: z.enum(["narrow", "wide"]).optional().describe("narrow=소형기(A321 등), wide=대형기(B777 등)"),
      turnaround_minutes: z.number().optional().describe("최소 준비 시간(분). 모르면 비워 둔다")
    }
  }, async (x) => {
    const p = T.predictDelay({ schedDep: okDT(x.scheduled_departure), inboundStatus: x.inbound_status || "", inboundEta: okDT(x.inbound_eta), inboundDep: okDT(x.inbound_departure),
      inboundBlockMin: x.inbound_block_minutes || "", size: x.aircraft_size || "narrow", turnMin: x.turnaround_minutes || "" });
    return out({ status: p.status, ask: p.ask || null, risk: p.riskLabel || null, predicted_departure: p.pred ? T.fmtTime(p.pred) : null, scheduled_departure: p.sched ? T.fmtTime(p.sched) : null,
      delay_minutes: p.delayMin == null ? null : p.delayMin, assumed_turnaround_minutes: p.turnMin || null, reasons: p.reasons, note: "참고 어림값이며 실시간 운항 정보를 조회한 것이 아니다." });
  });

  // 4) 수하물
  server.registerTool("calculate_baggage", {
    title: "수하물 사고 기한·한도 계산",
    description: "맡긴 수하물이 파손됐거나 늦게 왔거나 오지 않았을 때, 항공사에 서면으로 알릴 기한·소송 기한·책임 한도를 몬트리올 협약(국제선)과 상법(국내선) 원문의 숫자로 계산한다. 수하물 질문이면 날짜나 금액을 말하기 전에 반드시 부른다.",
    inputSchema: {
      kind: z.enum(["damage", "delay", "lost"]).describe("damage=파손, delay=늦게 도착, lost=아직 못 받음"),
      scope: z.enum(["intl", "domestic"]).optional().describe("intl=국제선, domestic=국내선"),
      arrived_date: z.string().describe("항공편이 도착한 날 YYYY-MM-DD"),
      received_date: z.string().optional().describe("수하물을 받은 날 YYYY-MM-DD"),
      noticed_date: z.string().optional().describe("항공사에 서면으로 알린 날 YYYY-MM-DD"),
      today: z.string().optional().describe("기준일 YYYY-MM-DD. 사용자가 오늘 날짜를 말했으면 넣고, 아니면 비워 둔다"),
      loss_krw: z.number().optional().describe("손해액(원)"),
      declared_krw: z.number().optional().describe("짐을 맡길 때 신고한 가격(원)"),
      sdr_krw: z.number().optional().describe("사용자가 말한 1 SDR 원화 환율. 모르면 넣지 않는다"),
      carry_on: z.boolean().optional().describe("기내 휴대 수하물인지")
    }
  }, async (x) => {
    const r = T.computeBaggage({ kind: x.kind, scope: x.scope === "domestic" ? "domestic" : "intl", arrived: okDate(x.arrived_date), received: x.kind === "lost" ? "" : okDate(x.received_date),
      noticed: okDate(x.noticed_date), loss: num(x.loss_krw), sdrKrw: num(x.sdr_krw), declared: num(x.declared_krw), carryOn: x.carry_on === true, today: okDate(x.today) || seoulNow().slice(0, 10) });
    if (!r || r.status !== "ok") return out({ status: "ask", ask: r ? r.ask : "수하물 정보를 다시 확인해 주세요." });
    return out({ status: "ok", problem: r.kindName, rule: r.rule.name, verdict: r.verdictText,
      deadlines: r.deadlines.map((d) => ({ what: d.label, date: fd(d.due), days_left: d.left, state: d.state, basis: d.basis })),
      limit: { sdr_per_passenger: r.limit.sdr, krw: r.limit.krw, declared_value_krw: r.limit.declared, basis: r.rule.name + " " + r.rule.limitArt },
      loss_krw: r.loss, max_claim_krw: r.claimable, over_limit: r.overLimit, cautions: r.checks, todo: r.todo, evidence: r.evidence,
      sources: [x.scope === "domestic" ? "상법 제6편 항공운송 https://www.law.go.kr/법령/상법" : SOURCES.mc], note: "한도는 정액 보상이 아니라 책임의 상한이다. " + DISCLAIMER });
  });

  // 5) 여권
  server.registerTool("check_passport", {
    title: "여권·긴급여권 확인",
    description: "여권을 두고 왔거나 잃어버렸거나 훼손됐거나 유효기간이 모자랄 때, 또는 출발 전에 미리 점검할 때 부른다. 목적지가 긴급여권을 인정하는지(외교부 문서), 출발 전에 공항 여권민원센터가 열려 있는 시간, 수수료와 구비서류, 일반여권 무사증 입국 여부를 돌려준다.",
    inputSchema: {
      situation: z.enum(["forgot", "lost", "damaged", "expired", "check"]).describe("forgot=집 등에 두고 옴, lost=분실, damaged=훼손, expired=만료·유효기간 부족, check=출발 전 점검"),
      destination_country: z.string().optional().describe("목적지 나라·지역의 한국어 이름(예: 일본, 미국, 베트남)"),
      departure: z.string().describe("항공편 출발 일시 YYYY-MM-DDTHH:MM(한국 시각)"),
      now: z.string().optional().describe("지금 시각 YYYY-MM-DDTHH:MM(한국 시각). 사용자가 말했으면 넣고, 아니면 비워 둔다"),
      passport_expiry: z.string().optional().describe("여권 만료일 YYYY-MM-DD"),
      return_date: z.string().optional().describe("귀국일 YYYY-MM-DD"),
      humanitarian: z.boolean().optional().describe("친족 사망·위독으로 가고 증빙서류가 있음"),
      lost_3_times_in_5_years: z.boolean().optional(),
      today_is_public_holiday: z.boolean().optional(),
      center: z.enum(["icn1", "icn2", "pus"]).optional().describe("갈 수 있는 공항 민원센터가 정해져 있을 때만")
    }
  }, async (x) => {
    const rec = ppLookup(x.destination_country);
    const r = T.computePassport({ situation: x.situation, departAt: okDT(x.departure), now: okDT(x.now) || seoulNow(), center: x.center || "", expiry: okDate(x.passport_expiry), returnDate: okDate(x.return_date),
      humanitarian: x.humanitarian === true, lost3in5: x.lost_3_times_in_5_years === true, holidayToday: x.today_is_public_holiday === true, recog: rec });
    if (!r || r.status !== "ok") return out({ status: "ask", ask: r ? r.ask : "여권 상황을 다시 확인해 주세요." });
    const v = vfLookup(x.destination_country);
    const en = v ? T.computeEntry({ visa: v, departDate: okDT(x.departure).slice(0, 10), returnDate: okDate(x.return_date) }) : null;
    const er = r.emergency || {};
    return out({ status: "ok", situation: r.situationName, verdict: r.verdict, verdict_text: r.verdictText, minutes_to_departure: r.minutesToDeparture,
      destination: rec ? { name_in_document: rec.name, emergency_passport: rec.status, conditions_verbatim: rec.notes, document_as_of: rec.as_of } : { found: false, note: "외교부 문서에서 이 나라 이름을 찾지 못했다. 사용자에게 정확한 나라 이름을 물어본다." },
      centers: (r.centers || []).map((c) => ({ name: c.name, hours: c.hours, open_now: c.openNow, closed_today: c.closedToday, open_time_before_departure: c.openMinutesBeforeDeparture > 0 ? T.hmText(c.openMinutesBeforeDeparture) : "없음" })),
      fee_krw: x.situation === "check" ? undefined : er.fee, documents: x.situation === "check" ? undefined : er.docs, cannot_issue: er.blocked,
      passport_validity: r.validity ? { expired_at_departure: r.validity.expiredAtDeparture, expired_before_return: r.validity.expiredBeforeReturn, left_at_departure: r.validity.expiredAtDeparture ? null : r.validity.monthsLeft + "개월 " + r.validity.daysLeft + "일" } : null,
      visa_free_entry_with_regular_passport: en && v ? { name_in_table: v.name, result: en.cls, text: en.text, table_cell_verbatim: v.general, basis: v.basis, electronic_travel_authorisation: en.eta || null, my_stay: en.stayText || null, cautions: en.checks } : null,
      todo: r.todo, cautions: r.checks, phone: "영사안전콜센터 02-3210-0404",
      sources: [SOURCES.pp, SOURCES.vf], note: "발급에 걸리는 시간은 공식 안내에 숫자로 없다. 출발 전 열려 있는 시간은 민원센터 운영시간만 따진 값이다." });
  });

  // 6) 현장 문장
  const LANG = { en: "영어", ja: "일본어", zh: "중국어(간체)", vi: "베트남어", th: "태국어" };
  server.registerTool("get_field_phrases", {
    title: "현장에서 보여 줄 외국어 문장",
    description: "지연·결항, 수하물 사고, 해외 여권 분실 때 공항 카운터나 경찰서 직원에게 그대로 보여 줄 문장을 돌려준다. 영어·일본어·중국어(간체)·베트남어·태국어. 사용자가 현장에서 뭐라고 말할지 물으면 부른다. 목록에 없는 말은 모델이 직접 옮기되, 이 문장들의 말투를 따른다.",
    inputSchema: {
      situation: z.enum(["delay", "bag", "pass"]).describe("delay=지연·결항, bag=수하물, pass=해외 여권 분실"),
      language: z.enum(["en", "ja", "zh", "vi", "th"]).optional().describe("보여 줄 언어. 비우면 전부")
    }
  }, async (x) => {
    const set = SETS[x.situation];
    const langs = x.language ? [x.language] : Object.keys(LANG);
    return out({ situation: x.situation, groups: set.groups.map((g) => ({ where: g.t, phrases: g.items.map((it) => {
      const o = { korean: it.ko }; if (it.why) o.basis = it.why; langs.forEach((l) => { o[LANG[l]] = it[l]; }); return o;
    }) })), note: "준비된 문장은 따져봄이 옮긴 것으로 원어민 검수 전이다. 법적 의무가 아닌 요청은 요청이라고 말한다." });
  });

  // 7) 이의 신청
  server.registerTool("get_objection_guide", {
    title: "이의 신청 절차",
    description: "환불을 거절당했거나 늦어질 때, 지연 배상을 거절당했을 때 밟을 이의 신청 단계와 법정 기한을 돌려준다. 이의 신청이나 거절 대응 질문이면 부른다.",
    inputSchema: {
      situation: z.enum(["refused", "late", "delay"]).optional().describe("refused=환불 거절, late=환불이 늦음, delay=지연 배상 거절"),
      counterpart: z.enum(["airline", "agency"]).optional().describe("airline=항공사, agency=여행사(구매처)")
    }
  }, async (x) => {
    const sit = x.situation || "refused", who = x.counterpart || "airline";
    return out({ situation: sit, counterpart: who, steps: [
      "1) 증거 모으기: e-티켓 확인증, 결제 내역, 취소·접수 기록, 주고받은 채팅·메일, 따져봄 계산 결과" + (sit === "delay" ? ", 지연 안내 문자, 실제 출도착 시각 기록, 추가 비용 영수증" : ""),
      who === "airline" ? "2) 항공사에 기록이 남는 방법으로 피해구제 신청. 항공사업법 제61조: 접수일부터 14일 이내 결과 통지, 특별한 사유가 있으면 60일 이내, 처리가 곤란하거나 이용자가 요청하면 한국소비자원으로 이송" : "2) 구매처(여행사)에 기록이 남는 방법으로 요구. 항공사업법의 14일 통지 의무는 항공사·공항운영자 대상이라 여행사에는 답변 기한을 정해 요구",
      "3) 1372 소비자상담센터 상담: 국번 없이 1372(평일 09:00~18:00) 또는 1372소비자상담센터 누리집 상담신청",
      "4) 한국소비자원 피해구제 신청(소비자기본법 제55조): 온라인 신청 가능. 신청일부터 30일 안에 합의가 안 되면 소비자분쟁조정위원회로(제58조), 일부 사건은 60일 이내 연장",
      "5) 소비자분쟁조정위원회: 30일 이내 조정(연장 가능, 제66조). 결과를 받고 15일 안에 수락 여부를 알리고, 말이 없으면 수락으로 봄. 수락하면 재판상 화해와 같은 효력(제67조)",
      "6) 그래도 안 되면 법원 민사 절차(소액사건 절차 포함). 법률 상담 권장"
    ], note: "법률 자문이 아니라 법령에 적힌 절차 안내다." });
  });

  return server;
}

// ---------- HTTP ----------
const PORT = Number(process.env.PORT) || 8000;
http.createServer(async (req, res) => {
  const url = (req.url || "/").split("?")[0];
  if (req.method === "GET" && (url === "/" || url === "/health")) {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true, name: "ttajyeobom-calc", mcp: "/mcp" }));
  }
  if (url !== "/mcp") { res.writeHead(404).end(); return; }
  if (req.method !== "POST") {
    res.writeHead(405, { "Content-Type": "application/json", Allow: "POST" });
    return res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed (stateless server)" }, id: null }));
  }
  let body = "";
  req.on("data", (c) => { body += c; if (body.length > 1e6) req.destroy(); });
  req.on("end", async () => {
    let json;
    try { json = JSON.parse(body || "{}"); } catch (e) { res.writeHead(400).end(); return; }
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, json);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null }));
    }
  });
}).listen(PORT, "0.0.0.0", () => console.log("ttajyeobom-calc MCP on :" + PORT + "/mcp"));
