// Knowledge 정리 문서(.md)에 적힌 금액·비율·SDR·날짜·시각을 뽑아 src/knowledge-values.json으로 저장한다.
// 검증 도구는 이 값을 "공식 기준 문서에 있는 값"으로 인정한다(도구 결과보다 약한 근거).
// 사용: node tools/build-knowledge-values.js <Knowledge 폴더>
const fs = require("fs"), path = require("path");
const { evidence, addText } = require("../src/verify.js");
const dir = process.argv[2];
if (!dir) { console.error("Knowledge 폴더 경로를 넣어 주세요"); process.exit(1); }
const ev = evidence(), files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
files.forEach((f) => addText(ev, fs.readFileSync(path.join(dir, f), "utf8")));
const uniqDates = {}; ev.dates.forEach((d) => { uniqDates[[d.y, d.m, d.d].join("-")] = { y: d.y, m: d.m, d: d.d }; });
const sorted = (s) => Array.from(s).sort((a, b) => a - b);
const out = { files, amounts: sorted(ev.amounts), percents: sorted(ev.percents), sdrs: sorted(ev.sdrs), dates: Object.values(uniqDates), times: sorted(ev.times) };
fs.writeFileSync(path.join(__dirname, "../src/knowledge-values.json"), JSON.stringify(out));
console.log(files.length + "개 문서, 금액 " + out.amounts.length + " · 비율 " + out.percents.length + " · SDR " + out.sdrs.length + " · 날짜 " + out.dates.length + " · 시각 " + out.times.length);
