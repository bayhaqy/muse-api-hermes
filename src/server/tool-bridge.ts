// muse-api-hermes · (c) 2026 Bayhaqy · https://github.com/bayhaqy/muse-api-hermes
// Prompt-based tool calling for a backend with no native function calling.
// Tools go into the prompt as a compact protocol; the reply text is parsed back into OpenAI tool_calls.
import { randomBytes } from "node:crypto";
import type { ChatMessage, ContentBlock } from "./common.js";

export interface ToolDef { name: string; description: string; params: Record<string, unknown>; required: string[]; }
export interface ParsedCall { id: string; name: string; arguments: string; }

export function extractTools(tools: unknown): ToolDef[] {
  if (!Array.isArray(tools)) return [];
  const out: ToolDef[] = [];
  for (const t of tools) {
    const fn = (t as { function?: Record<string, unknown> } | null)?.function;
    if (!fn || typeof fn["name"] !== "string") continue;
    const p = (fn["parameters"] ?? {}) as { properties?: Record<string, unknown>; required?: unknown };
    out.push({
      name: fn["name"] as string,
      description: typeof fn["description"] === "string" ? (fn["description"] as string) : "",
      params: p.properties && typeof p.properties === "object" ? p.properties : {},
      required: Array.isArray(p.required) ? (p.required as unknown[]).filter((x): x is string => typeof x === "string") : [],
    });
  }
  return out;
}

function firstSentence(s: string, max = 160): string {
  const one = s.replace(/\s+/g, " ").trim();
  const m = /^(.+?[.!?])(\s|$)/.exec(one);
  const r = m ? (m[1] as string) : one;
  return r.length > max ? `${r.slice(0, max - 1)}…` : r;
}

function paramSig(def: ToolDef): string {
  return Object.entries(def.params)
    .map(([k, v]) => {
      const ty = typeof (v as { type?: unknown })?.type === "string" ? (v as { type: string }).type : "any";
      return `${k}:${ty}${def.required.includes(k) ? "*" : ""}`;
    })
    .join(", ");
}

export function buildToolPrelude(defs: ToolDef[], toolChoice: unknown): string {
  const lines = [
    "[tool protocol]",
    "You are connected to an external agent that can run tools for you. To use a tool, output exactly this and nothing after it:",
    '<tool_call>{"name":"TOOL","arguments":{...}}</tool_call>',
    "Several calls = several <tool_call> blocks. Arguments must be valid JSON matching the parameters (* = required).",
    "Rules: do NOT use your own sandbox/VM tools for these tasks, do not describe the call, do not invent results, no code fences.",
    "After a call, stop and wait: the result comes back in a later message as <tool_response name=\"...\">. Never write <tool_response> yourself.",
    "If no tool is needed, answer normally and completely.",
    "Tools:",
    ...defs.map((d) => `- ${d.name}(${paramSig(d)}) — ${firstSentence(d.description)}`),
  ];
  if (toolChoice === "required") lines.push("You MUST call at least one tool in this reply.");
  else if (toolChoice && typeof toolChoice === "object") {
    const n = (toolChoice as { function?: { name?: unknown } }).function?.name;
    if (typeof n === "string") lines.push(`You MUST call the tool ${n} in this reply.`);
  }
  return lines.join("\n");
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((b): b is ContentBlock => typeof b === "object" && b !== null && (b as ContentBlock).type === "text")
      .map((b) => (typeof b.text === "string" ? b.text : ""))
      .join("");
  }
  return "";
}

const MAX_RESULT = 6000;

// Like flattenMessages, but keeps tool_calls / tool results as protocol text so the model sees the loop.
export function flattenWithTools(messages: ChatMessage[], prelude: string): string {
  const names = new Map<string, string>();
  const out: string[] = [prelude];
  for (const raw of messages) {
    const m = raw as ChatMessage & { tool_calls?: unknown; tool_call_id?: string; name?: string };
    const text = textOf(m.content);
    if (m.role === "tool") {
      const nm = (m.tool_call_id && names.get(m.tool_call_id)) || m.name || "tool";
      const body = text.length > MAX_RESULT ? `${text.slice(0, MAX_RESULT)}\n…[truncated ${text.length - MAX_RESULT} chars]` : text;
      out.push(`<tool_response name="${nm}">${body}</tool_response>`);
      continue;
    }
    if (m.role === "assistant") {
      const parts: string[] = [];
      if (text.trim()) parts.push(text);
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls as Array<{ id?: string; function?: { name?: string; arguments?: string } }>) {
          const nm = tc.function?.name ?? "";
          if (tc.id) names.set(tc.id, nm);
          let args: unknown = {};
          try { args = JSON.parse(tc.function?.arguments || "{}"); } catch { args = {}; }
          parts.push(`<tool_call>${JSON.stringify({ name: nm, arguments: args })}</tool_call>`);
        }
      }
      if (parts.length) out.push(`[assistant previous turn]\n${parts.join("\n")}`);
      continue;
    }
    if (!text.trim()) continue;
    out.push(m.role === "system" ? `[system]\n${text}` : text);
  }
  return out.join("\n\n");
}

function tryJson(s: string): unknown {
  try { return JSON.parse(s); } catch { /* repair below */ }
  const fixed = s
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/^```(?:json)?\s*|\s*```$/g, "")
    .trim();
  try { return JSON.parse(fixed); } catch { return undefined; }
}

function toCall(obj: unknown, defs: ToolDef[]): ParsedCall | null {
  if (!obj || typeof obj !== "object") return null;
  const o = obj as Record<string, unknown>;
  const name = o["name"];
  if (typeof name !== "string" || !defs.some((d) => d.name === name)) return null;
  let args: unknown = o["arguments"] ?? o["parameters"] ?? {};
  if (typeof args === "string") { const j = tryJson(args); args = j === undefined ? {} : j; }
  if (typeof args !== "object" || args === null) args = {};
  return { id: `call_${randomBytes(8).toString("hex")}`, name, arguments: JSON.stringify(args) };
}

// Returns the leading prose and the parsed calls. Unparseable output is returned as plain content.
export function parseToolCalls(text: string, defs: ToolDef[]): { content: string; calls: ParsedCall[] } {
  const calls: ParsedCall[] = [];
  let content = text;
  const re = /<tool_call>([\s\S]*?)(?:<\/tool_call>|$)/g;
  let m: RegExpExecArray | null;
  let firstIdx = -1;
  while ((m = re.exec(text)) !== null) {
    const c = toCall(tryJson((m[1] ?? "").trim()), defs);
    if (c) { calls.push(c); if (firstIdx < 0) firstIdx = m.index; }
    if (m[0].length === 0) re.lastIndex++;
  }
  if (calls.length > 0) {
    content = text.slice(0, firstIdx).trim();
    return { content, calls };
  }
  // Bare JSON object that is the whole reply (optionally fenced).
  const t = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  if (t.startsWith("{") && t.endsWith("}")) {
    const j = tryJson(t) as Record<string, unknown> | undefined;
    const list = j && Array.isArray(j["tool_calls"]) ? (j["tool_calls"] as unknown[]) : j ? [j] : [];
    for (const x of list) {
      const inner = (x as { function?: unknown })?.function ?? x;
      const c = toCall(inner, defs);
      if (c) calls.push(c);
    }
    if (calls.length > 0) return { content: "", calls };
  }
  return { content: text, calls: [] };
}
