// 따져봄 답변 검증: 답 초안에 적힌 금액·날짜·비율·SDR·시각이 계산 도구 결과에서 나온 값인지 코드로 대조한다.
// 모델의 자기 비평이 아니라 같은 입력으로 계산을 다시 돌린 결과(외부 피드백)를 기준으로 삼는다.
const crypto = require("crypto");

// ---------- 글에서 값 뽑기 ----------
function amounts(text) {
  const out = [];
  const re = /(\d[\d,]*(?:\.\d+)?)\s*(만|천)?\s*원/g;
  let m;
  while ((m = re.exec(text))) {
    const n = parseFloat(m[1].replace(/,/g, ""));
    if (!isFinite(n)) continue;
    out.push({ value: Math.round(n * (m[2] === "만" ? 10000 : m[2] === "천" ? 1000 : 1)), text: m[0].trim() });
  }
  return out;
}
function bareNumbers(text) { // "70,000"처럼 쉼표가 들어간 숫자(단위 없이 적힌 금액)
  const out = [], re = /\d{1,3}(?:,\d{3})+/g;
  let m;
  while ((m = re.exec(text))) out.push(parseInt(m[0].replace(/,/g, ""), 10));
  return out;
}
function percents(text) {
  const out = [], re = /(\d+(?:\.\d+)?)\s*(?:%|퍼센트)/g;
  let m;
  while ((m = re.exec(text))) out.push({ value: parseFloat(m[1]), text: m[0].trim() });
  return out;
}
function sdrs(text) {
  const out = [], re = /(\d[\d,]*)\s*SDR/gi;
  let m;
  while ((m = re.exec(text))) out.push({ value: parseInt(m[1].replace(/,/g, ""), 10), text: m[0].trim() });
  return out;
}
function dates(text) {
  const out = [];
  let rest = text.replace(/(\d{4})\s*[-.년/]\s*(\d{1,2})\s*[-.월/]\s*(\d{1,2})\s*일?/g, (all, y, mo, d) => {
    out.push({ y: +y, m: +mo, d: +d, text: all.trim() }); return " ";
  });
  rest = rest.replace(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/g, (all, mo, d) => { out.push({ y: null, m: +mo, d: +d, text: all.trim() }); return " "; });
  rest.replace(/(\d{1,2})\.(\d{1,2})\s*\((?:월|화|수|목|금|토|일)\)/g, (all, mo, d) => { out.push({ y: null, m: +mo, d: +d, text: all.trim() }); return " "; });
  return out.filter((x) => x.m >= 1 && x.m <= 12 && x.d >= 1 && x.d <= 31);
}
function times(text) {
  const out = [], re = /(\d{1,2}):(\d{2})/g;
  let m;
  while ((m = re.exec(text))) out.push({ value: (+m[1]) * 60 + (+m[2]), text: m[0] });
  return out;
}
function koreanTimes(text) { // "오후 3시 55분", "15시 55분"
  const out = [], re = /(오전|오후)?\s*(\d{1,2})\s*시\s*(?:(\d{1,2})\s*분)?/g;
  let m;
  while ((m = re.exec(text))) {
    let h = +m[2];
    if (m[1] === "오후" && h < 12) h += 12;
    if (m[1] === "오전" && h === 12) h = 0;
    out.push(h * 60 + (m[3] ? +m[3] : 0));
  }
  return out;
}

// ---------- 근거 값 모으기 ----------
function evidence() { return { amounts: new Set(), percents: new Set(), sdrs: new Set(), dates: [], times: new Set() }; }
function addText(ev, text) {
  const t = String(text || "");
  amounts(t).forEach((a) => ev.amounts.add(a.value));
  bareNumbers(t).forEach((n) => ev.amounts.add(n));
  percents(t).forEach((p) => ev.percents.add(p.value));
  sdrs(t).forEach((s) => ev.sdrs.add(s.value));
  dates(t).forEach((d) => ev.dates.push(d));
  times(t).forEach((x) => ev.times.add(x.value));
}
function addObject(ev, obj, key) {
  if (obj === null || obj === undefined) return;
  if (typeof obj === "string") return addText(ev, obj);
  if (typeof obj === "number") {
    const k = String(key || "");
    if (/percent/i.test(k)) ev.percents.add(obj);
    else if (/sdr/i.test(k) && !/krw/i.test(k)) ev.sdrs.add(obj);
    else ev.amounts.add(Math.round(obj));
    return;
  }
  if (Array.isArray(obj)) return obj.forEach((v) => addObject(ev, v, key));
  if (typeof obj === "object") Object.keys(obj).forEach((k) => addObject(ev, obj[k], k));
}
const dateOk = (d, list) => list.some((a) => a.m === d.m && a.d === d.d && (d.y === null || a.y === null || a.y === d.y));

// ---------- 도구별로 답에 꼭 들어가야 하는 값 ----------
const toInt = (v) => (typeof v === "number" ? Math.round(v) : parseInt(String(v || "").replace(/[^\d]/g, ""), 10));
function required(tool, r) {
  const need = [];
  if (!r || (r.status && r.status !== "ok")) return need;
  if (tool === "calculate_refund" && r.refund_krw != null) need.push({ kind: "amount", value: toInt(r.refund_krw), what: "환불 예상액 " + r.refund_krw + "원" });
  if (tool === "calculate_delay_compensation") {
    if (r.percent != null) need.push({ kind: "percent", value: r.percent, what: "배상 비율 " + r.percent + "%" });
    if (r.compensation_krw != null) need.push({ kind: "amount", value: toInt(r.compensation_krw), what: "배상액 " + r.compensation_krw + "원" });
  }
  if (tool === "calculate_baggage" && Array.isArray(r.deadlines) && r.deadlines[0]) {
    const d = dates(String(r.deadlines[0].date))[0];
    if (d) need.push({ kind: "date", value: d, what: r.deadlines[0].what + " " + r.deadlines[0].date });
  }
  if (tool === "predict_delay" && r.predicted_departure) {
    const t = times(String(r.predicted_departure))[0];
    if (t) need.push({ kind: "time", value: t.value, what: "예상 출발 시각 " + r.predicted_departure });
  }
  if (tool === "get_field_phrases" && Array.isArray(r.groups)) {
    const list = [];
    r.groups.forEach((g) => (g.phrases || []).forEach((p) => Object.keys(p).forEach((k) => { if (k !== "korean" && k !== "basis") list.push(String(p[k])); })));
    if (list.length) need.push({ kind: "phrase", value: list, what: "준비된 문장 가운데 하나를 글자 그대로" });
  }
  return need;
}

// ---------- 검증에 실패했을 때 그대로 보낼 수 있는 기본 답 ----------
const names = (sources) => (sources || []).map((s) => String(s).replace(/\s*https?:\/\/\S+/g, "").trim()).join(", ");
function fallback(tool, r) {
  if (!r) return "";
  if (r.status === "ask") return r.ask;
  if (r.status === "out_of_scope") return r.message;
  const L = [];
  if (tool === "calculate_refund") {
    L.push("환불 예상액은 " + r.refund_krw + "원입니다" + (r.paid_krw ? "(결제액 " + r.paid_krw + "원 기준)." : "."));
    L.push("항공사 위약금은 " + r.airline_penalty_total_krw + "원입니다(" + [r.band, r.fare, r.tier].filter(Boolean).join(", ") + ").");
    if (r.seller_fee_krw && r.seller_fee_krw !== "0") L.push((r.seller_fee_label || "구매처 수수료") + " " + r.seller_fee_krw + "원도 빠집니다.");
    if (r.penalty_rises) L.push(r.penalty_rises + ".");
    (r.checks || []).forEach((c) => L.push(c));
  } else if (tool === "calculate_delay_compensation") {
    if (r.status === "none") L.push(r.reason);
    else L.push("배상 기준은 지연된 구간 운임의 " + r.percent + "%" + (r.compensation_krw ? "인 " + r.compensation_krw + "원" : "") + "입니다(" + r.band + ").");
    (r.checks || []).forEach((c) => L.push(c));
    if (r.airport_requests) L.push(r.airport_requests);
  } else if (tool === "calculate_baggage") {
    if (r.verdict) L.push(r.verdict + ".");
    (r.deadlines || []).forEach((d) => L.push(d.what + ": " + d.date + " (" + d.basis + ")"));
    if (r.limit) L.push("책임 한도: " + Number(r.limit.sdr_per_passenger).toLocaleString("ko-KR") + " SDR (" + r.limit.basis + "). 실제 손해를 증명한 만큼만 받습니다.");
    (r.todo || []).forEach((t) => L.push("- " + t));
  } else if (tool === "check_passport") {
    if (r.verdict_text) L.push(r.verdict_text + ".");
    ((r.destination && r.destination.conditions_verbatim) || []).forEach((c) => L.push("조건: " + c));
    (r.centers || []).forEach((c) => L.push(c.name + " " + c.hours));
    (r.todo || []).forEach((t) => L.push("- " + t));
    (r.cautions || []).forEach((t) => L.push("- " + t));
    if (r.phone) L.push(r.phone);
  } else if (tool === "predict_delay") {
    if (r.risk) L.push(r.risk + ".");
    if (r.predicted_departure) L.push("예상 출발 시각: " + r.predicted_departure + " (예정 " + r.scheduled_departure + ")");
    (r.reasons || []).forEach((t) => L.push("- " + t));
  } else if (tool === "get_field_phrases") {
    (r.groups || []).forEach((g) => { L.push("[" + g.where + "]"); (g.phrases || []).forEach((p) => { Object.keys(p).forEach((k) => { if (k !== "korean" && k !== "basis") L.push(p[k]); }); L.push("(" + p.korean + ")"); }); });
  } else if (tool === "get_objection_guide") {
    (r.steps || []).forEach((s) => L.push(s));
  }
  (r.quotes || []).slice(0, 3).forEach((x) => L.push("> " + x.text + "\n> — " + x.from + " (" + x.captured + ")"));
  if (r.sources) L.push("근거: " + names(r.sources));
  if (r.note) L.push(r.note);
  return L.filter(Boolean).join("\n");
}

// ---------- 검증 ----------
// calls: [{ tool, args, result }]  result는 같은 입력으로 다시 계산한 값
// 사용자가 말한 값 가운데 도구 입력에 없는 것을 찾는다. 받은 글자는 돌려주지 않고 읽어 낸 값만 적는다.
function checkInputs(calls, userText, show) {
  const out = [];
  if (!userText) return out;
  const argDates = [], krw = new Set();
  let hasDateArg = false, hours = null;
  calls.forEach((c) => Object.keys(c.args || {}).forEach((k) => {
    const v = c.args[k];
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) { hasDateArg = true; dates(v.slice(0, 10)).forEach((d) => argDates.push(d)); }
    if (typeof v === "number" && /_krw$/.test(k)) krw.add(v);
    if (typeof v === "number" && k === "delay_hours") hours = v;
  }));
  if (hasDateArg) dates(userText).forEach((d) => {
    const ok = argDates.some((a) => a.m === d.m && a.d === d.d && (d.y === null || a.y === d.y));
    if (!ok) out.push({ kind: "날짜", value: show["날짜"](d) });
  });
  const said = amounts(userText);
  if (krw.size && said.length && !said.some((a) => krw.has(a.value))) said.forEach((a) => out.push({ kind: "금액", value: show["금액"](a) }));
  if (hours !== null) {
    const hs = [], re = /(\d+(?:\.\d+)?)\s*시간(?:\s*(\d{1,2})\s*분)?/g;
    let m;
    while ((m = re.exec(userText))) hs.push(parseFloat(m[1]) + (m[2] ? (+m[2]) / 60 : 0));
    if (hs.length && !hs.some((h) => Math.abs(h - hours) < 0.01)) out.push({ kind: "지연 시간", value: hs[0] + "시간" });
  }
  return out;
}

function verify({ calls, draft, userMessage, knowledge, attempt, maxAttempts }) {
  const text = String(draft || "");
  const strong = evidence(), weak = evidence();
  calls.forEach((c) => { addObject(strong, c.result); addObject(strong, c.args); });
  addText(strong, userMessage || "");
  if (knowledge) {
    (knowledge.amounts || []).forEach((v) => weak.amounts.add(v));
    (knowledge.percents || []).forEach((v) => weak.percents.add(v));
    (knowledge.sdrs || []).forEach((v) => weak.sdrs.add(v));
    (knowledge.dates || []).forEach((v) => weak.dates.push(v));
    (knowledge.times || []).forEach((v) => weak.times.add(v));
  }
  const found = { amounts: amounts(text), percents: percents(text), sdrs: sdrs(text), dates: dates(text), times: times(text) };
  const unsupported = [];
  let fromKnowledge = 0;
  // 초안의 글자를 그대로 되돌려주지 않는다. 서버가 읽어 낸 값만 정해진 형식으로 적는다.
  const p2 = (n) => (n < 10 ? "0" : "") + n;
  const show = {
    "금액": (x) => Number(x.value).toLocaleString("ko-KR") + "원",
    "비율": (x) => Number(x.value) + "%",
    "SDR": (x) => Number(x.value).toLocaleString("ko-KR") + " SDR",
    "날짜": (x) => (x.y ? x.y + "년 " : "") + x.m + "월 " + x.d + "일",
    "시각": (x) => p2(Math.floor(x.value / 60)) + ":" + p2(x.value % 60)
  };
  const check = (kind, list, has, hasWeak) => list.forEach((x) => {
    if (has(x)) return;
    if (hasWeak(x)) { fromKnowledge++; return; }
    unsupported.push({ kind, value: show[kind](x) });
  });
  check("금액", found.amounts, (x) => strong.amounts.has(x.value), (x) => weak.amounts.has(x.value));
  check("비율", found.percents, (x) => strong.percents.has(x.value), (x) => weak.percents.has(x.value));
  check("SDR", found.sdrs, (x) => strong.sdrs.has(x.value), (x) => weak.sdrs.has(x.value));
  check("날짜", found.dates, (x) => dateOk(x, strong.dates), (x) => dateOk(x, weak.dates));
  check("시각", found.times, (x) => strong.times.has(x.value), (x) => weak.times.has(x.value));

  // 입력 대조: 사용자가 숫자로 말한 날짜·금액·지연 시간이 도구 입력에 그대로 들어갔는지 본다.
  // 첫 검증에서만 본다. 입력에 넣을 값이 아닌 숫자(사용자가 물어본 다른 날짜 등) 때문에 반복이 끝나지 않는 일을 막는다.
  const n0 = Number(attempt) > 0 ? Math.floor(Number(attempt)) : 1;
  const inputMismatch = n0 === 1 ? checkInputs(calls, String(userMessage || ""), show) : [];

  const missing = [];
  const flat = text.replace(/\s+/g, "");
  const draftTimes = new Set(found.times.map((x) => x.value).concat(koreanTimes(text)));
  let phraseHits = 0;
  calls.forEach((c) => required(c.tool, c.result).forEach((n) => {
    let ok = false;
    if (n.kind === "amount") ok = found.amounts.some((x) => x.value === n.value);
    else if (n.kind === "percent") ok = found.percents.some((x) => x.value === n.value);
    else if (n.kind === "date") ok = found.dates.some((x) => x.m === n.value.m && x.d === n.value.d && (x.y === null || n.value.y === null || x.y === n.value.y));
    else if (n.kind === "time") ok = draftTimes.has(n.value);
    else if (n.kind === "phrase") { const hit = n.value.filter((p) => flat.indexOf(p.replace(/\s+/g, "")) >= 0).length; phraseHits += hit; ok = hit > 0; }
    if (!ok) missing.push({ tool: c.tool, what: n.what });
  }));

  const pass = unsupported.length === 0 && missing.length === 0 && inputMismatch.length === 0;
  const n = Number(attempt) > 0 ? Math.floor(Number(attempt)) : 1;
  const max = maxAttempts || 3;
  const counts = { 금액: found.amounts.length, 날짜: found.dates.length, 비율: found.percents.length, SDR: found.sdrs.length, 시각: found.times.length, 문장: phraseHits };
  // 검증번호는 도구와 핵심 결과 값으로만 만든다. 같은 결론이면 다시 실행해도 같은 번호가 나온다.
  const id = crypto.createHash("sha256").update(JSON.stringify(calls.map((c) => [c.tool, required(c.tool, c.result).map((r) => r.what)]))).digest("hex").slice(0, 6).toUpperCase();
  const path = calls.map((c) => c.tool).join(" + ");
  const summary = Object.keys(counts).filter((k) => counts[k]).map((k) => k + " " + counts[k]).join(" · ") || "숫자 없음";
  // 결과에는 사실만 담는다. 통과·불일치 때 무엇을 할지는 에이전트 지시문이 정한다.
  const out = { verdict: pass ? "pass" : "fail", attempt: n, max_attempts: max, checked: counts, values_from_knowledge: fromKnowledge, unsupported, missing, input_mismatch: inputMismatch };
  if (pass) {
    // 확인 줄에는 실행마다 달라지는 개수를 넣지 않는다. 같은 결론이면 같은 줄이 나온다. 개수는 checked에 있다.
    // 사용자가 읽는 줄이라 도구 이름을 적지 않는다.
    const kinds = calls.map((c) => c.tool);
    const what = kinds.every((t) => t === "get_field_phrases") ? "이 답의 문장은 준비된 문장과 대조했어요."
      : kinds.every((t) => t === "get_objection_guide") ? "이 답의 내용은 기준 자료와 대조했어요."
      : "이 답의 금액과 날짜는 계산 결과와 대조했어요.";
    out.trace = "확인: " + what + " (확인번호 " + id + ")";
  } else if (n >= max) {
    out.trace = "확인: 계산 결과를 그대로 안내했어요. (확인번호 " + id + ")";
    out.fallback_answer = calls.map((c) => fallback(c.tool, c.result)).filter(Boolean).join("\n\n");
  }
  return out;
}

module.exports = { verify, required, fallback, amounts, percents, sdrs, dates, times, koreanTimes, evidence, addText, addObject };
