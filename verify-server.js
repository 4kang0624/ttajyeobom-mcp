// 따져봄 검증 MCP 서버
// 에이전트가 답을 보내기 전에 부르는 verify_answer 도구 하나를 제공한다.
// 같은 입력으로 계산을 다시 돌리고(server.js의 계산 함수), 답 초안의 금액·날짜·비율이 그 결과와 맞는지 코드로 대조한다.
// MCP Streamable HTTP, 상태 없음. 주소: POST /mcp. 외부 패키지 없음.
const http = require("http");
const { HANDLERS, TOOL_BY_NAME, checkArgs, clean } = require("./server.js");
const { verify } = require("./src/verify.js");
const KNOWLEDGE = require("./src/knowledge-values.json");

const SERVER = { name: "ttajyeobom-verify", version: "1.7.0" };
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_ATTEMPTS = 3; // 처음 1번 + 고쳐서 다시 2번
const CALC_TOOLS = Object.keys(HANDLERS);
const FREE_TEXT = /^[가-힣A-Za-z0-9 .:\-()·T]{1,30}$/; // 나라 이름, 항공사 이름, 날짜·시각 글자만 받는다

const TOOLS = [{
  name: "verify_answer",
  title: "답변 검증",
  description: "답 초안에 적힌 금액·날짜·비율·SDR·시각을, 같은 입력으로 다시 계산한 결과와 대조해 일치 여부를 돌려주는 검증 도구. 근거를 찾지 못한 값(unsupported), 빠진 핵심 값(missing), 사용자가 말했는데 도구 입력에 없는 값(input_mismatch), 통과했을 때 답 끝에 붙는 확인 줄(trace), 마지막 시도에서도 맞지 않을 때의 계산 결과 원문(fallback_answer)을 돌려준다.",
  inputSchema: {
    type: "object",
    properties: {
      tool: { type: "string", enum: CALC_TOOLS, description: "답의 근거가 된 계산 도구 이름" },
      tool_args_json: { type: "string", description: "그 계산 도구에 넣은 입력(JSON 글자). 예: {\"delay_hours\":5,\"segment_fare_krw\":900000}" },
      draft: { type: "string", description: "검증할 답 초안" },
      user_message: { type: "string", description: "사용자가 말한 내용. 여기 있는 금액·날짜도 근거로 인정한다" },
      attempt: { type: "number", description: "검증 차수(1부터)" },
      second_tool: { type: "string", enum: CALC_TOOLS, description: "두 번째 계산 도구 이름(있을 때)" },
      second_tool_args_json: { type: "string", description: "두 번째 도구에 넣은 입력(JSON 글자)" }
    },
    required: ["tool", "tool_args_json", "draft"]
  }
}];

const asObject = (v) => { if (typeof v === "string") { try { return JSON.parse(v); } catch (e) { return null; } } return v && typeof v === "object" && !Array.isArray(v) ? v : null; };
async function rerun(tool, rawArgs) {
  // 오류를 알릴 때 받은 글자를 되돌려주지 않는다. 정해진 사유 코드와 입력 이름만 적는다.
  const def = Object.prototype.hasOwnProperty.call(TOOL_BY_NAME, tool) ? TOOL_BY_NAME[tool] : null;
  if (!def) return { error: "unknown_tool" };
  const args = asObject(rawArgs);
  if (!args) return { error: "args_not_json" };
  const a = clean(args), props = def.inputSchema.properties || {};
  const invalid = (def.inputSchema.required || []).filter((k) => a[k] === undefined);
  Object.keys(a).forEach((k) => {
    const p = props[k], v = a[k];
    if (!p) { delete a[k]; return; }
    if ((p.type && typeof v !== p.type) || (p.enum && p.enum.indexOf(v) < 0)) invalid.push(k);
    else if (p.type === "string" && !p.enum && !FREE_TEXT.test(v)) invalid.push(k);
  });
  if (invalid.length || checkArgs(def, a).length) return { error: "args_invalid", fields: invalid };
  const r = await HANDLERS[tool](a);
  return { tool, args: a, result: JSON.parse(r.content[0].text) };
}
async function verifyAnswer(x) {
  const calls = [], first = await rerun(x.tool, x.tool_args_json !== undefined ? x.tool_args_json : x.tool_args);
  if (first.error) return { verdict: "error", reason: first.error, invalid_fields: first.fields || [] };
  calls.push(first);
  if (x.second_tool) {
    const second = await rerun(x.second_tool, x.second_tool_args_json !== undefined ? x.second_tool_args_json : x.second_tool_args);
    if (second.error) return { verdict: "error", reason: "second_" + second.error, invalid_fields: second.fields || [] };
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
        instructions: "따져봄 답변 검증 도구" });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: TOOLS });
    case "tools/call": {
      const p = msg.params || {};
      if (p.name !== "verify_answer") return err(-32602, "Unknown tool: " + p.name);
      const x = p.arguments || {};
      if (typeof x.draft !== "string" || !x.draft.trim() || typeof x.tool !== "string") return ok({ content: [{ type: "text", text: JSON.stringify({ verdict: "error", reason: "missing_input" }) }], isError: true });
      console.log("verify_answer " + x.tool + " attempt=" + (x.attempt || 1) + " args=" + typeof (x.tool_args_json !== undefined ? x.tool_args_json : x.tool_args));
      try { const r = await verifyAnswer(x); return ok({ isError: false, content: [{ type: "text", text: JSON.stringify(r, null, 1) }] }); }
      catch (e) { console.error(e); return ok({ content: [{ type: "text", text: JSON.stringify({ verdict: "error", reason: "internal" }) }], isError: true }); }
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
