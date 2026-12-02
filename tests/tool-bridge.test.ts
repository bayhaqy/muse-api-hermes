// muse-api-hermes · (c) 2026 Bayhaqy · https://github.com/bayhaqy/muse-api-hermes
import test from "node:test";
import assert from "node:assert/strict";
import { buildToolPrelude, extractTools, flattenWithTools, parseToolCalls } from "../src/server/tool-bridge.js";

const tools = [{ type: "function", function: { name: "browser_navigate", description: "Open a URL. More text.", parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] } } }];
const defs = extractTools(tools);

test("prelude lists tools compactly", () => {
  const p = buildToolPrelude(defs, "required");
  assert.match(p, /browser_navigate\(url:string\*\) — Open a URL\./);
  assert.match(p, /MUST call at least one/);
});
test("parses tool_call blocks, prose before, unclosed tag, bad names", () => {
  const r = parseToolCalls('Opening it.\n<tool_call>{"name":"browser_navigate","arguments":{"url":"https://a.b"}}</tool_call>', defs);
  assert.equal(r.content, "Opening it.");
  assert.equal(r.calls[0]?.name, "browser_navigate");
  assert.deepEqual(JSON.parse(r.calls[0]!.arguments), { url: "https://a.b" });
  assert.equal(parseToolCalls('<tool_call>{"name":"browser_navigate","parameters":"{\\"url\\":\\"x\\"}"}', defs).calls.length, 1);
  assert.equal(parseToolCalls('<tool_call>{"name":"nope","arguments":{}}</tool_call>', defs).calls.length, 0);
  assert.equal(parseToolCalls("just text", defs).content, "just text");
});
test("bare json and tool_calls wrapper", () => {
  assert.equal(parseToolCalls('{"tool_calls":[{"name":"browser_navigate","arguments":{"url":"u"}}]}', defs).calls.length, 1);
});
test("history replay", () => {
  const out = flattenWithTools([
    { role: "user", content: "go" },
    { role: "assistant", content: null, tool_calls: [{ id: "c1", function: { name: "browser_navigate", arguments: '{"url":"u"}' } }] } as never,
    { role: "tool", tool_call_id: "c1", content: "ok" } as never,
  ], "PRE");
  assert.match(out, /<tool_call>\{"name":"browser_navigate","arguments":\{"url":"u"\}\}<\/tool_call>/);
  assert.match(out, /<tool_response name="browser_navigate">ok<\/tool_response>/);
});
