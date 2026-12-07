import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CLIENT_INFO = { name: "antigravity-mcp-doctor", version: "0.1.0" };
const PROTOCOL_VERSION = "2025-06-18";

/** Resolve a bare command the way a Windows shell would (npx -> npx.cmd). */
export function resolveExecutable(command, { env = process.env, platform = process.platform } = {}) {
  if (platform !== "win32" || path.extname(command)) {
    return { command, note: null };
  }
  const extensions = (env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  const dirs = (env.PATH || env.Path || "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const cleanDir = dir.replace(/^"|"$/g, "");
    for (const extension of extensions) {
      const candidate = path.join(cleanDir, command + extension.toLowerCase());
      if (fs.existsSync(candidate)) {
        return { command: candidate, note: `resolved ${command} -> ${path.basename(candidate)}` };
      }
    }
    const exact = path.join(cleanDir, command);
    if (fs.existsSync(exact)) return { command: exact, note: null };
  }
  return { command, note: `\`${command}\` not found on PATH` };
}

function expandHome(value) {
  return value.startsWith("~") ? path.join(os.homedir(), value.slice(1)) : value;
}

function killTree(child) {
  if (!child || !child.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } else {
    try {
      child.kill("SIGKILL");
    } catch {
      /* already gone */
    }
  }
}

function result(name, transport, status, extra = {}) {
  return { name, transport, status, tools: null, tokens: null, latencyMs: null, detail: "", ...extra };
}

async function probeStdio(name, server, { timeoutMs, env, platform }) {
  const started = Date.now();
  const resolved = resolveExecutable(server.command, { env, platform });
  const args = Array.isArray(server.args) ? server.args : [];
  const cwd = server.cwd ? expandHome(server.cwd) : undefined;
  const childEnv = { ...env, ...(server.env || {}) };

  let child;
  try {
    child = spawn(resolved.command, args, {
      cwd,
      env: childEnv,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
  } catch (error) {
    return result(name, "stdio", "FAIL", { latencyMs: Date.now() - started, detail: `spawn failed: ${error.code || error.message}` });
  }

  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk.toString("utf8")).slice(-4000);
  });

  const pending = new Map();
  let buffer = "";
  let settled = false;
  let settle;
  const done = new Promise((resolve) => {
    settle = (outcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };
  });

  child.stdout.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      try {
        const message = JSON.parse(line);
        if (message.id != null && pending.has(message.id)) {
          pending.get(message.id)(message);
          pending.delete(message.id);
        }
      } catch {
        /* non-JSON noise on stdout is ignored */
      }
    }
  });

  child.on("error", (error) => settle({ status: "FAIL", detail: `spawn failed: ${error.code || error.message}` }));
  child.on("exit", (code, signal) => {
    settle({ status: "FAIL", detail: `server exited before the handshake finished (code=${code}${signal ? `, signal=${signal}` : ""})` });
  });

  const send = (message) => child.stdin.write(JSON.stringify(message) + "\n");
  const request = (id, method, params) =>
    new Promise((resolve, reject) => {
      pending.set(id, (message) => {
        if (message.error) reject(new Error(`${method}: ${message.error.message || JSON.stringify(message.error)}`));
        else resolve(message.result);
      });
      send({ jsonrpc: "2.0", id, method, params });
    });

  const timer = setTimeout(() => {
    settle({ status: "TIMEOUT", detail: `no complete handshake within ${Math.round(timeoutMs / 1000)}s` });
  }, timeoutMs);

  (async () => {
    try {
      const init = await request(1, "initialize", { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO });
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      const list = await request(2, "tools/list", {});
      const tools = Array.isArray(list?.tools) ? list.tools : [];
      const info = init?.serverInfo;
      settle({
        status: "OK",
        tools: tools.length,
        tokens: Math.ceil(JSON.stringify(tools).length / 4),
        detail: info ? `${info.name || "server"} v${info.version || "?"}` : "",
      });
    } catch (error) {
      settle({ status: "FAIL", detail: error.message });
    }
  })();

  const outcome = await done;
  clearTimeout(timer);
  try {
    child.stdin.end();
  } catch {
    /* closed */
  }
  killTree(child);

  const notes = [outcome.detail, resolved.note, stderr.trim() ? `stderr: ${stderr.trim().split("\n").slice(-2).join(" / ")}` : ""]
    .filter(Boolean)
    .join(" | ");
  return result(name, "stdio", outcome.status, {
    tools: outcome.tools ?? null,
    tokens: outcome.tokens ?? null,
    latencyMs: Date.now() - started,
    detail: notes.slice(0, 600),
  });
}

async function readJsonRpc(response, id) {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("text/event-stream")) {
    const text = await response.text();
    for (const block of text.split(/\n\n/)) {
      const data = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .join("\n");
      if (!data) continue;
      try {
        const message = JSON.parse(data);
        if (message.id === id) return message;
      } catch {
        /* keep scanning */
      }
    }
    return null;
  }
  const payload = await response.json();
  if (Array.isArray(payload)) return payload.find((message) => message.id === id) || null;
  return payload.id === id ? payload : payload;
}

async function probeRemote(name, server, { timeoutMs, fetchImpl }) {
  const started = Date.now();
  const url = server.serverUrl || server.url;
  const baseHeaders = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    connection: "close",
    ...(server.headers || {}),
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const initResponse = await fetchImpl(url, {
      method: "POST",
      headers: baseHeaders,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO } }),
      signal: controller.signal,
    });
    if (initResponse.status === 401 || initResponse.status === 403) {
      return result(name, "remote", "AUTH", { latencyMs: Date.now() - started, detail: `HTTP ${initResponse.status} - authenticate in Antigravity (OAuth) or add headers` });
    }
    if (!initResponse.ok) {
      return result(name, "remote", "FAIL", { latencyMs: Date.now() - started, detail: `initialize HTTP ${initResponse.status}` });
    }
    const sessionId = initResponse.headers.get("mcp-session-id");
    const initMessage = await readJsonRpc(initResponse, 1);
    if (initMessage?.error) {
      return result(name, "remote", "FAIL", { latencyMs: Date.now() - started, detail: `initialize: ${initMessage.error.message || JSON.stringify(initMessage.error)}` });
    }
    const sessionHeaders = sessionId ? { ...baseHeaders, "mcp-session-id": sessionId } : baseHeaders;
    await fetchImpl(url, {
      method: "POST",
      headers: sessionHeaders,
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      signal: controller.signal,
    }).catch(() => {});
    const listResponse = await fetchImpl(url, {
      method: "POST",
      headers: sessionHeaders,
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      signal: controller.signal,
    });
    if (!listResponse.ok) {
      return result(name, "remote", "FAIL", { latencyMs: Date.now() - started, detail: `tools/list HTTP ${listResponse.status}` });
    }
    const listMessage = await readJsonRpc(listResponse, 2);
    const tools = Array.isArray(listMessage?.result?.tools) ? listMessage.result.tools : [];
    const info = initMessage?.result?.serverInfo;
    return result(name, "remote", "OK", {
      tools: tools.length,
      tokens: Math.ceil(JSON.stringify(tools).length / 4),
      latencyMs: Date.now() - started,
      detail: info ? `${info.name || "server"} v${info.version || "?"}` : "",
    });
  } catch (error) {
    const timedOut = error.name === "AbortError" || error.name === "TimeoutError";
    const cause = error.cause?.code ? ` (${error.cause.code})` : "";
    return result(name, "remote", timedOut ? "TIMEOUT" : "FAIL", {
      latencyMs: Date.now() - started,
      detail: timedOut ? `no response within ${Math.round(timeoutMs / 1000)}s` : `${error.message}${cause}`,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function probeServer(name, server, options = {}) {
  const { timeoutMs = 20000, env = process.env, platform = process.platform, fetchImpl = globalThis.fetch } = options;
  if (!server || typeof server !== "object") {
    return result(name, "-", "INVALID", { detail: "server entry is not an object" });
  }
  if (server.disabled === true) {
    return result(name, "-", "SKIP", { detail: "disabled in config" });
  }
  if (server.command) return probeStdio(name, server, { timeoutMs, env, platform });
  if (server.serverUrl || server.url) return probeRemote(name, server, { timeoutMs, fetchImpl });
  return result(name, "-", "INVALID", { detail: "no transport (command or serverUrl)" });
}
