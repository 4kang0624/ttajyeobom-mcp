// 계산 결과와 함께 돌려줄 공식 원문.
// 글자는 공식 페이지 캡처(웹 체험판 img/ 폴더와 같은 캡처)에 적힌 그대로 옮겼다. 표는 해당 칸의 글자를 그대로 이어 적었다.
// 에이전트는 이 문장을 바꾸지 않고 답에 마크다운 인용(>)으로 옮긴다.
const KE_FROM = "대한항공 「한국 출발 항공편 환불 위약금」 일반석";
const KE_EX_FROM = "대한항공 「한국 출발 국제선 일반(유상) 환불 위약금 및 수수료 면제 대상」";
const LAW_FROM = "소비자분쟁해결기준 [별표 Ⅱ] 항공(국제여객)";
const MRT_FROM = "마이리얼트립 고객지원 「[국제선] 취소/환불하고 싶은데 어떻게 해야 하나요?」";
const TRIP_FROM = "트립닷컴(TRIP.COM) 이용약관 (시행일자 2026년 9월 29일)";
const CAP = "2026.11.29 캡처";

const BAND_KO = { short: "단거리", mid: "중거리", long: "장거리" };
const FARE_COL = {
  short: { flex: "플렉스 B, M", std: "스탠다드 S, H, E, K, L, U, Q, T", saver: "세이버 L, U, Q, T" },
  mid: { flex: "플렉스 B, M", std: "스탠다드 S, H, E, K, L, U, Q, T", saver: "세이버 L, U, Q, T" },
  long: { flex: "플렉스 B, M, W", std: "스탠다드 S, H, E, K, L, U, Q, T", saver: "세이버 L, U, Q, T" }
};
const KE_EXEMPT = [
  "출발일 기준 91일 이전 환불하는 최초 한국 출발 국제선 항공권",
  "고객 사정에 의한 환불이 아닌 경우 (예: 항공편 운항 취소, 대한항공 운항편 31분 이상 변경, 타 항공사 운항편 121분 이상 변경 등)",
  "구매 후 24시간 이내 환불 접수된 전체 미사용 항공권 (단, 재발행 항공권 제외)"
];
const won = (n) => (n === 0 ? "무료" : Math.round(n).toLocaleString("ko-KR") + "원");
const q = (from, text, captured) => ({ from, text, captured: captured || CAP });

function refundQuotes(inp, r) {
  const out = [];
  if (r.status !== "ok") return out;
  if (r.exempt) {
    (r.exemptions || []).forEach((e, i) => { if (e.status === "yes" && KE_EXEMPT[i]) out.push(q(KE_EX_FROM, KE_EXEMPT[i])); });
  } else if (BAND_KO[inp.band] && FARE_COL[inp.band][inp.fare] && r.tierLabel) {
    out.push(q(KE_FROM + " 표 (" + BAND_KO[inp.band] + ", 발권일 기준 2024년 9월 4일 부 적용)",
      "출발일 기준 환불 접수일 " + r.tierLabel + " | " + FARE_COL[inp.band][inp.fare] + " | " + won(r.penaltyPer)));
  }
  out.push(q(LAW_FROM + " 2) 항공권 미사용 시 환급조건",
    "여객사정으로 항공권 유효기간 만료 전(또는 약관에서 별도로 정한 기간 이내) 환급 요구 시 · 항공권 전부 미사용 시: 항공권 구입금액에서 취소수수료를 공제한 차액환급"));
  if (inp.seller === "mrt") {
    out.push(q(MRT_FROM + " ※ 여행사 취급 수수료",
      "마이리얼트립을 통해 (일정변경/영문변경/환불) 시에는 운임규정과 별도로 1인당 여행사 취급 수수료가 매회 발생되며, 환불 요청 시에는 취급 수수료가 선 결제됩니다. ▶취급 수수료 : 성인/소아 > 1인당 3만원, 유아 > 1인당 1만원"));
    if (r.mrtSameDay) out.push(q(MRT_FROM + " ※ 환불 접수 시간",
      "발권 일자(결제요청일자) 와 환불 요청 일자가 동일한 경우 항공사 환불 수수료없이 전액 환불이 가능합니다. (여행사 발권 수수료 1인 1만원은 환불이 불가합니다.)"));
  }
  if (inp.seller === "trip") {
    out.push(q(TRIP_FROM, "당사는 통신판매중개 서비스 및 부수 서비스만을 제공하며, 사용자와 공급업체 간의 거래를 중개하는 역할만 수행하므로 사용자가 당사 사이트를 통해 예약한 여행 상품에 대하여 성립하는 구매 계약의 당사자가 아닙니다."));
    out.push(q(TRIP_FROM, "예약 진행 시 항공권을 일정 변경 및 취소할 수 있는 권리(관련 비용 포함)에 대한 정보를 제공합니다."));
  }
  return out;
}

const DELAY_ROW = {
  10: "- 2시간 이상~4시간 이내 운송지연: ○ 지연된 해당 구간 운임의 10% 배상",
  20: "- 4시간 이상~12시간 이내 운송지연: ○ 지연된 해당 구간 운임의 20% 배상",
  30: "- 12시간 초과 운송지연: ○ 지연된 해당 구간 운임의 30% 배상"
};
function delayQuotes(d) {
  const out = [];
  if (d.status === "ok" && DELAY_ROW[d.pct]) out.push(q(LAW_FROM + " 5) 운송지연", DELAY_ROW[d.pct]));
  out.push(q(LAW_FROM + " 5) 운송지연",
    "5) 운송지연. 다만, 국토교통부에서 정하고 있는 항공기 점검을 하였거나 기상사정, 공항사정, 항공기 접속관계, 안정운항을 위한 예견하지 못한 조치 등을 증명한 경우에는 제외"));
  return out;
}

function baggageQuotes(caps, deadlines, scope) {
  const MC = "몬트리올 협약(국제항공운송에 있어서의 일부 규칙 통일에 관한 협약)", SB = "상법";
  const pick = (basis) => {
    const b = String(basis || "");
    if (/몬트리올 협약 제31조/.test(b)) return ["bag_mc31", MC + " 제31조 제2항"];
    if (/몬트리올 협약 제17조/.test(b)) return ["bag_mc17", MC + " 제17조 제3항"];
    if (/몬트리올 협약 제35조/.test(b)) return ["bag_mc35", MC + " 제35조 제1항"];
    if (/상법 제911조 제1항/.test(b)) return ["bag_sb911_1", SB + " 제911조 제1항"];
    if (/상법 제911조 제2항/.test(b)) return ["bag_sb911", SB + " 제911조 제2항"];
    if (/상법 제902조/.test(b)) return ["bag_sb902", SB + " 제902조"];
    return null;
  };
  const out = [], seen = {};
  (deadlines || []).forEach((d) => {
    const p = pick(d.basis);
    if (!p || seen[p[0]] || !caps[p[0]]) return;
    seen[p[0]] = 1;
    out.push(q(p[1], caps[p[0]].quote, String(caps[p[0]].captured_at || "").slice(0, 10).replace(/-/g, ".") + " 캡처"));
  });
  if (scope === "domestic" && caps.bag_sb910) out.push(q(SB + " 제910조 제1항", caps.bag_sb910.quote, "2026.11.30 캡처"));
  return out;
}

function passportQuotes(caps, rec, fee, blocked) {
  const out = [];
  if (rec) out.push(q("외교부 「비전자여권 국가별 인정현황(" + "2026.11.11. 기준)」 " + rec.name, rec.status + (rec.notes && rec.notes.length ? ": " + rec.notes.join(" / ") : ""), "2026.11.30 내려받음"));
  if (fee && caps.pp_fee) out.push(q("외교부 여권안내 긴급여권 발급 수수료", caps.pp_fee.quote, "2026.11.30 캡처"));
  if (blocked && caps.pp_block) out.push(q("외교부 여권안내 긴급여권 발급 제한", caps.pp_block.quote, "2026.11.30 캡처"));
  return out;
}

const OBJ = {
  law61_3: q("항공사업법 제61조 제3항", "항공교통사업자는 항공교통이용자의 피해구제 신청을 신속ㆍ공정하게 처리하여야 하며, 그 신청을 접수한 날부터 14일 이내에 결과를 통지하여야 한다."),
  law61_5: q("항공사업법 제61조 제5항", "제3항 및 제4항에 따른 처리기한 내에 피해구제 신청의 처리가 곤란하거나 항공교통이용자의 요청이 있을 경우에는 그 피해구제 신청서를 「소비자기본법」에 따른 한국소비자원에 이송하여야 한다."),
  law55_1: q("소비자기본법 제55조 제1항", "소비자는 물품등의 사용으로 인한 피해의 구제를 한국소비자원에 신청할 수 있다."),
  law58_1: q("소비자기본법 제58조 제1항", "원장은 제55조제1항 내지 제3항의 규정에 따라 피해구제의 신청을 받은 날부터 30일 이내에 제57조의 규정에 따른 합의가 이루어지지 아니하는 때에는 지체 없이 제60조의 규정에 따른 소비자분쟁조정위원회에 분쟁조정을 신청하여야 한다."),
  law66_1: q("소비자기본법 제66조 제1항", "조정위원회는 제58조제1항 또는 제65조제1항의 규정에 따라 분쟁조정을 신청받은 때에는 그 신청을 받은 날부터 30일 이내에 그 분쟁조정을 마쳐야 한다."),
  law67_2: q("소비자기본법 제67조 제2항", "제1항의 규정에 따른 통지를 받은 당사자는 그 통지를 받은 날부터 15일 이내에 분쟁조정의 내용에 대한 수락 여부를 조정위원회에 통보하여야 한다. 이 경우 15일 이내에 의사표시가 없는 때에는 수락한 것으로 본다."),
  law67_4: q("소비자기본법 제67조 제4항", "제2항의 규정에 따라 당사자가 분쟁조정의 내용을 수락하거나 수락한 것으로 보는 때에는 그 분쟁조정의 내용은 재판상 화해와 동일한 효력을 갖는다.")
};
function objectionQuotes(who) {
  const out = who === "airline" ? [OBJ.law61_3, OBJ.law61_5] : [];
  return out.concat([OBJ.law55_1, OBJ.law58_1, OBJ.law66_1, OBJ.law67_2, OBJ.law67_4]);
}

module.exports = { refundQuotes, delayQuotes, baggageQuotes, passportQuotes, objectionQuotes };
