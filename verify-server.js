// 따져봄 검증 MCP 서버
// 에이전트가 답을 보내기 전에 부르는 verify_answer 도구 하나를 제공한다.
// 같은 입력으로 계산을 다시 돌리고(server.js의 계산 함수), 답 초안의 금액·날짜·비율이 그 결과와 맞는지 코드로 대조한다.
// MCP Streamable HTTP, 상태 없음. 주소: POST /mcp. 외부 패키지 없음.
const http = require("http");
const { HANDLERS, TOOL_BY_NAME, checkArgs, clean } = require("./server.js");
const { verify } = require("./src/verify.js");
const KNOWLEDGE = require("./src/knowledge-values.json");

const SERVER = { name: "ttajyeobom-verify", version: "1.1.0" };
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_ATTEMPTS = 3; // 처음 1번 + 고쳐서 다시 2번
const CALC_TOOLS = Object.keys(HANDLERS);

const TOOLS = [{
  name: "verify_answer",
  title: "답변 검증",
  description: "계산 도구를 써서 만든 답을 사용자에게 보내기 전에 반드시 부른다. 같은 입력으로 계산을 다시 돌려, 초안에 적힌 금액·날짜·비율·SDR·시각이 계산 결과(또는 사용자가 말한 값, 공식 기준 문서의 값)와 맞는지 코드로 대조한다. verdict가 pass면 초안 끝에 trace 줄을 붙여 보낸다. fail이면 unsupported와 missing을 보고 고친 뒤 attempt를 1 올려 다시 부른다. attempt 3에서도 fail이면 fallback_answer를 그대로 보낸다.",
  inputSchema: {
    type: "object",
    properties: {
      tool: { type: "string", enum: CALC_TOOLS, description: "답의 근거가 된 계산 도구 이름" },
      tool_args_json: { type: "string", description: "그 계산 도구를 부를 때 넣은 입력을 JSON 글자로 적은 것. 예: {\"delay_hours\":5,\"segment_fare_krw\":900000}" },
      draft: { type: "string", description: "사용자에게 보내려는 답 초안 전체(처리 경로 줄은 빼고)" },
      user_message: { type: "string", description: "사용자가 이번 대화에서 말한 내용 원문. 사용자가 말한 금액·날짜를 근거로 인정하는 데 쓴다" },
      attempt: { type: "number", description: "몇 번째 검증인지. 처음이면 1" },
      second_tool: { type: "string", enum: CALC_TOOLS, description: "답에 계산 도구를 두 개 썼을 때 두 번째 도구 이름" },
      second_tool_args_json: { type: "string", description: "두 번째 도구에 넣은 입력을 JSON 글자로 적은 것" }
    },
    required: ["tool", "tool_args_json", "draft"]
  }
}];

const asObject = (v) => { if (typeof v === "string") { try { return JSON.parse(v); } catch (e) { return null; } } return v && typeof v === "object" && !Array.isArray(v) ? v : null; };
async function rerun(tool, rawArgs) {
  const def = TOOL_BY_NAME[tool];
  if (!def) return { error: "모르는 도구 이름이에요: " + tool };
  const args = asObject(rawArgs);
  if (!args) return { error: tool + "의 입력(tool_args_json)을 JSON으로 읽을 수 없어요. 계산 도구에 넣은 입력을 {\"키\":값} 형태의 글자로 넣어 주세요" };
  const a = clean(args), bad = checkArgs(def, a);
  if (bad.length) return { error: tool + " 입력을 확인해 주세요. " + bad.join(" / ") };
  const r = await HANDLERS[tool](a);
  return { tool, args: a, result: JSON.parse(r.content[0].text) };
}
async function verifyAnswer(x) {
  const calls = [], first = await rerun(x.tool, x.tool_args_json !== undefined ? x.tool_args_json : x.tool_args);
  if (first.error) return { verdict: "error", message: first.error, next: "계산 도구에 넣었던 입력을 JSON 글자로 그대로 넣어 다시 부른다." };
  calls.push(first);
  if (x.second_tool) {
    const second = await rerun(x.second_tool, x.second_tool_args_json !== undefined ? x.second_tool_args_json : x.second_tool_args);
    if (second.error) return { verdict: "error", message: second.error, next: "두 번째 도구의 입력을 그대로 넣어 다시 부른다." };
    calls.push(second);
  }
  return verify({ calls, draft: x.draft, userMessage: x.user_message, knowledge: KNOWLEDGE, attempt: x.attempt, maxAttempts: MAX_ATTEMPTS });
}

async function handle(msg) {
  const id = msg.id, isRequest = id !== undefined && id !== null && typeof msg.method === "string";
  const ok = (result) => ({ jsonrpc: "2.0", id, result });
  const err = (code, message) => ({ jsonrpc: "2.0", id: id === undefined ? null : id, error: { code, message } });
  if (msg.jsonrpc !== "2.0" || (typeof msg.method !== "string" && id === undefined)) return err(-32600, "Invalid Request");
  if (!isRequest) return null;
  switch (msg.method) {
    case "initialize": {
      const want = msg.params && msg.params.protocolVersion;
      return ok({ protocolVersion: PROTOCOLS.indexOf(want) >= 0 ? want : PROTOCOLS[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER,
        instructions: "따져봄 검증 도구. 계산 도구 결과로 쓴 답은 보내기 전에 verify_answer로 대조한다." });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: TOOLS });
    case "tools/call": {
      const p = msg.params || {};
      if (p.name !== "verify_answer") return err(-32602, "Unknown tool: " + p.name);
      const x = p.arguments || {};
      if (typeof x.draft !== "string" || !x.draft.trim() || typeof x.tool !== "string") return ok({ content: [{ type: "text", text: "tool, tool_args_json, draft는 꼭 필요해요." }], isError: true });
      console.log("verify_answer " + x.tool + " attempt=" + (x.attempt || 1) + " args=" + typeof (x.tool_args_json !== undefined ? x.tool_args_json : x.tool_args));
      try { const r = await verifyAnswer(x); return ok({ isError: false, content: [{ type: "text", text: JSON.stringify(r, null, 1) }] }); }
      catch (e) { console.error(e); return ok({ content: [{ type: "text", text: "검증 중 오류가 났어요: " + (e && e.message ? e.message : "알 수 없는 오류") }], isError: true }); }
    }
    default: return err(-32601, "Method not found: " + msg.method);
  }
}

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
      if (Array.isArray(json)) { const out = (await Promise.all(json.map(handle))).filter(Boolean); return out.length ? send(res, 200, out) : send(res, 202); }
      const r = await handle(json || {});
      return r ? send(res, 200, r) : send(res, 202);
    } catch (e) { console.error(e); return send(res, 500, { jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null }); }
  });
});
if (require.main === module) httpServer.listen(PORT, "0.0.0.0", () => console.log(SERVER.name + " MCP on :" + PORT + "/mcp"));
module.exports = { verifyAnswer, TOOLS, handle };
