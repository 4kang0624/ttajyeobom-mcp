// 따져봄 계산 MCP 서버
// 웹 체험판과 같은 계산 코드(src/calc.js)와 외교부 자료(src/data.js)를 MCP 도구로 내보낸다.
// MCP Streamable HTTP, 상태 없음(stateless). 주소: POST /mcp
// 외부 패키지 없이 Node.js 기본 모듈만 쓴다. 도구 정의(이름, 설명, 입력 형식)는 src/tools.json에 있다.
const http = require("http");
const vm = require("vm");
const fs = require("fs");
const path = require("path");
const TOOLS = require("./src/tools.json");
const { SETS } = require("./src/phrases.js");
const { PP_ALIAS, VF_ALIAS } = require("./src/aliases.js");
const QUOTES = require("./src/quotes.js");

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

const HANDLERS = {};

// 1) 취소 환불
HANDLERS.calculate_refund = async (x) => {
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
  o.quotes = QUOTES.refundQuotes(inp, r);
  o.sources = [SOURCES.ke, SOURCES.law].concat(x.seller === "mrt" ? [SOURCES.mrt] : x.seller === "trip" ? [SOURCES.trip] : []);
  o.note = DISCLAIMER;
  return out(o);
};

// 2) 지연 배상
HANDLERS.calculate_delay_compensation = async (x) => {
  const d = T.computeDelay({ hours: x.delay_hours, fare: x.segment_fare_krw == null ? "" : x.segment_fare_krw, excuse: x.airline_proved_excuse || "unknown" });
  return out({ status: d.status, reason: d.stop || null, band: d.bandLabel || null, percent: d.pct || null, compensation_krw: d.amount == null ? null : won(d.amount), checks: d.checks,
    airport_requests: "체재가 필요하면 적정 숙식비 등 경비부담(같은 기준). 탑승구 대기 중 식사 쿠폰은 국내 규정상 의무가 아니라 요청이다. 한국 공항에서 기내 대기가 2시간을 넘으면 항공사업법상 음식물 제공 대상이다.",
    quotes: QUOTES.delayQuotes(d), sources: [SOURCES.law + " 5) 운송지연"], note: DISCLAIMER });
};

// 3) 지연 예측
HANDLERS.predict_delay = async (x) => {
  const p = T.predictDelay({ schedDep: okDT(x.scheduled_departure), inboundStatus: x.inbound_status || "", inboundEta: okDT(x.inbound_eta), inboundDep: okDT(x.inbound_departure),
    inboundBlockMin: x.inbound_block_minutes || "", size: x.aircraft_size || "narrow", turnMin: x.turnaround_minutes || "" });
  return out({ status: p.status, ask: p.ask || null, risk: p.riskLabel || null, predicted_departure: p.pred ? T.fmtTime(p.pred) : null, scheduled_departure: p.sched ? T.fmtTime(p.sched) : null,
    delay_minutes: p.delayMin == null ? null : p.delayMin, assumed_turnaround_minutes: p.turnMin || null, reasons: p.reasons, note: "참고 어림값이며 실시간 운항 정보를 조회한 것이 아니다." });
};

// 4) 수하물
HANDLERS.calculate_baggage = async (x) => {
  const r = T.computeBaggage({ kind: x.kind, scope: x.scope === "domestic" ? "domestic" : "intl", arrived: okDate(x.arrived_date), received: x.kind === "lost" ? "" : okDate(x.received_date),
    noticed: okDate(x.noticed_date), loss: num(x.loss_krw), sdrKrw: num(x.sdr_krw), declared: num(x.declared_krw), carryOn: x.carry_on === true, today: okDate(x.today) || seoulNow().slice(0, 10) });
  if (!r || r.status !== "ok") return out({ status: "ask", ask: r ? r.ask : "수하물 정보를 다시 확인해 주세요." });
  return out({ status: "ok", problem: r.kindName, rule: r.rule.name, verdict: r.verdictText,
    deadlines: r.deadlines.map((d) => ({ what: d.label, date: fd(d.due), days_left: d.left, state: d.state, basis: d.basis })),
    limit: { sdr_per_passenger: r.limit.sdr, krw: r.limit.krw, declared_value_krw: r.limit.declared, basis: r.rule.name + " " + r.rule.limitArt },
    loss_krw: r.loss, max_claim_krw: r.claimable, over_limit: r.overLimit, cautions: r.checks, todo: r.todo, evidence: r.evidence,
    quotes: QUOTES.baggageQuotes(PRE["img/bag_captures.json"] || {}, r.deadlines, x.scope === "domestic" ? "domestic" : "intl"),
    sources: [x.scope === "domestic" ? "상법 제6편 항공운송 https://www.law.go.kr/법령/상법" : SOURCES.mc], note: "한도는 정액 보상이 아니라 책임의 상한이다. " + DISCLAIMER });
};

// 5) 여권
HANDLERS.check_passport = async (x) => {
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
    quotes: QUOTES.passportQuotes(PRE["img/pp_captures.json"] || {}, rec, x.situation === "check" ? null : er.fee, er.blocked && er.blocked.length > 0),
    sources: [SOURCES.pp, SOURCES.vf], note: "발급에 걸리는 시간은 공식 안내에 숫자로 없다. 출발 전 열려 있는 시간은 민원센터 운영시간만 따진 값이다." });
};

// 6) 현장 문장
const LANG = { en: "영어", ja: "일본어", zh: "중국어(간체)", vi: "베트남어", th: "태국어" };
HANDLERS.get_field_phrases = async (x) => {
  const set = SETS[x.situation];
  const langs = x.language ? [x.language] : Object.keys(LANG);
  return out({ situation: x.situation, groups: set.groups.map((g) => ({ where: g.t, phrases: g.items.map((it) => {
    const o = { korean: it.ko }; if (it.why) o.basis = it.why; langs.forEach((l) => { o[LANG[l]] = it[l]; }); return o;
  }) })), note: "준비된 문장은 따져봄이 옮긴 것으로 원어민 검수 전이다. 법적 의무가 아닌 요청은 요청이라고 말한다." });
};

// 7) 이의 신청
HANDLERS.get_objection_guide = async (x) => {
  const sit = x.situation || "refused", who = x.counterpart || "airline";
  return out({ situation: sit, counterpart: who, steps: [
    "1) 증거 모으기: e-티켓 확인증, 결제 내역, 취소·접수 기록, 주고받은 채팅·메일, 따져봄 계산 결과" + (sit === "delay" ? ", 지연 안내 문자, 실제 출도착 시각 기록, 추가 비용 영수증" : ""),
    who === "airline" ? "2) 항공사에 기록이 남는 방법으로 피해구제 신청. 항공사업법 제61조: 접수일부터 14일 이내 결과 통지, 특별한 사유가 있으면 60일 이내, 처리가 곤란하거나 이용자가 요청하면 한국소비자원으로 이송" : "2) 구매처(여행사)에 기록이 남는 방법으로 요구. 항공사업법의 14일 통지 의무는 항공사·공항운영자 대상이라 여행사에는 답변 기한을 정해 요구",
    "3) 1372 소비자상담센터 상담: 국번 없이 1372(평일 09:00~18:00) 또는 1372소비자상담센터 누리집 상담신청",
    "4) 한국소비자원 피해구제 신청(소비자기본법 제55조): 온라인 신청 가능. 신청일부터 30일 안에 합의가 안 되면 소비자분쟁조정위원회로(제58조), 일부 사건은 60일 이내 연장",
    "5) 소비자분쟁조정위원회: 30일 이내 조정(연장 가능, 제66조). 결과를 받고 15일 안에 수락 여부를 알리고, 말이 없으면 수락으로 봄. 수락하면 재판상 화해와 같은 효력(제67조)",
    "6) 그래도 안 되면 법원 민사 절차(소액사건 절차 포함). 법률 상담 권장"
  ], quotes: QUOTES.objectionQuotes(who), note: "법률 자문이 아니라 법령에 적힌 절차 안내다." });
};


// ---------- MCP (JSON-RPC over Streamable HTTP) ----------
const SERVER = { name: "ttajyeobom-calc", version: "1.2.0" };
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const TOOL_BY_NAME = {};
TOOLS.forEach((t) => { TOOL_BY_NAME[t.name] = t; });

// 입력 형식 검사: 필수 값, 자료형, 고를 수 있는 값
function checkArgs(tool, args) {
  const sch = tool.inputSchema, props = sch.properties || {}, bad = [];
  (sch.required || []).forEach((k) => { if (args[k] === undefined || args[k] === null) bad.push(k + ": 꼭 필요한 값이에요"); });
  Object.keys(args).forEach((k) => {
    const p = props[k], v = args[k];
    if (!p || v === undefined || v === null) return;
    if (p.type && typeof v !== p.type) bad.push(k + ": " + p.type + " 형식이어야 해요");
    else if (p.enum && p.enum.indexOf(v) < 0) bad.push(k + ": " + p.enum.join(", ") + " 중 하나여야 해요");
  });
  return bad;
}
function clean(args) { const o = {}; Object.keys(args || {}).forEach((k) => { if (args[k] !== null) o[k] = args[k]; }); return o; }

async function handle(msg) {
  const id = msg.id, isRequest = id !== undefined && id !== null && typeof msg.method === "string";
  const ok = (result) => ({ jsonrpc: "2.0", id, result });
  const err = (code, message) => ({ jsonrpc: "2.0", id: id === undefined ? null : id, error: { code, message } });
  if (msg.jsonrpc !== "2.0" || (typeof msg.method !== "string" && id === undefined)) return err(-32600, "Invalid Request");
  if (!isRequest) return null; // 알림이나 응답에는 답하지 않는다
  switch (msg.method) {
    case "initialize": {
      const want = msg.params && msg.params.protocolVersion;
      return ok({ protocolVersion: PROTOCOLS.indexOf(want) >= 0 ? want : PROTOCOLS[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER,
        instructions: "따져봄 계산 도구. 금액·날짜·기한은 이 도구들의 결과만 인용한다." });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: TOOLS });
    case "tools/call": {
      const p = msg.params || {}, tool = TOOL_BY_NAME[p.name];
      if (!tool) return err(-32602, "Unknown tool: " + p.name);
      const args = clean(p.arguments);
      const bad = checkArgs(tool, args);
      if (bad.length) return ok({ content: [{ type: "text", text: "입력 값을 확인해 주세요. " + bad.join(" / ") }], isError: true });
      try { const r = await HANDLERS[p.name](args); return ok(Object.assign({ isError: false }, r)); }
      catch (e) { console.error(e); return ok({ content: [{ type: "text", text: "계산 중 오류가 났어요: " + (e && e.message ? e.message : "알 수 없는 오류") }], isError: true }); }
    }
    default: return err(-32601, "Method not found: " + msg.method);
  }
}

// ---------- HTTP ----------
const PORT = Number(process.env.PORT) || 8000;
function send(res, status, body) {
  if (body === undefined) { res.writeHead(status); return res.end(); }
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}
const httpServer = http.createServer((req, res) => {
  const url = (req.url || "/").split("?")[0].replace(/\/+$/, "") || "/";
  if (req.method === "GET" && (url === "/" || url === "/health")) return send(res, 200, { ok: true, name: SERVER.name, version: SERVER.version, mcp: "/mcp" });
  if (url !== "/mcp") return send(res, 404, { error: "not found" });
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return send(res, 405, { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null }); }
  let body = "", tooBig = false;
  req.on("data", (c) => { body += c; if (body.length > 1e6) { tooBig = true; req.destroy(); } });
  req.on("end", async () => {
    if (tooBig) return;
    let json;
    try { json = JSON.parse(body); } catch (e) { return send(res, 400, { jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }); }
    try {
      if (Array.isArray(json)) {
        const out = (await Promise.all(json.map(handle))).filter(Boolean);
        return out.length ? send(res, 200, out) : send(res, 202);
      }
      const r = await handle(json || {});
      return r ? send(res, 200, r) : send(res, 202);
    } catch (e) {
      console.error(e);
      return send(res, 500, { jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
    }
  });
});
// 직접 실행할 때만 포트를 연다. 검증 서버(verify-server.js)와 테스트는 계산 함수만 가져다 쓴다.
if (require.main === module) httpServer.listen(PORT, "0.0.0.0", () => console.log(SERVER.name + " MCP on :" + PORT + "/mcp"));
module.exports = { HANDLERS, TOOLS, TOOL_BY_NAME, checkArgs, clean };
