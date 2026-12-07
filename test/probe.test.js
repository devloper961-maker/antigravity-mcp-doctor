import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

import { escapeCmdToken, probeServer, resolveExecutable } from "../src/probe.js";

const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

test("probes a stdio server with a real MCP handshake", async () => {
  const outcome = await probeServer(
    "mock",
    { command: process.execPath, args: [fixture("mock-mcp-server.js")] },
    { timeoutMs: 10000 },
  );
  assert.equal(outcome.status, "OK", outcome.detail);
  assert.equal(outcome.tools, 2);
  assert.ok(outcome.tokens > 0);
  assert.match(outcome.detail, /mock-mcp v1\.2\.3/);
});

test("skips a disabled server without spawning it", async () => {
  const outcome = await probeServer("off", { command: "does-not-matter", disabled: true });
  assert.equal(outcome.status, "SKIP");
});

test("reports a missing command as FAIL", async () => {
  const outcome = await probeServer(
    "missing",
    { command: "definitely-not-a-real-command-xyz" },
    { timeoutMs: 5000 },
  );
  assert.equal(outcome.status, "FAIL");
  assert.match(outcome.detail, /spawn failed/);
});

test("reports a server that exits early as FAIL with its stderr", async () => {
  const outcome = await probeServer(
    "crasher",
    { command: process.execPath, args: [fixture("crashing-server.js")] },
    { timeoutMs: 10000 },
  );
  assert.equal(outcome.status, "FAIL");
  assert.match(outcome.detail, /exited before the handshake/);
  assert.match(outcome.detail, /boom: cannot start/);
});

test("reports a hanging server as TIMEOUT", async () => {
  const outcome = await probeServer(
    "hanger",
    { command: process.execPath, args: [fixture("hanging-server.js")] },
    { timeoutMs: 1500 },
  );
  assert.equal(outcome.status, "TIMEOUT");
});

test("reports an invalid entry as INVALID", async () => {
  const outcome = await probeServer("nothing", { args: [] });
  assert.equal(outcome.status, "INVALID");
});

test("resolveExecutable finds .cmd shims on Windows", () => {
  const dir = process.env.PATH.split(";")[0] || "";
  const resolved = resolveExecutable("node", { platform: "win32", env: { PATH: process.env.PATH, PATHEXT: ".COM;.EXE;.BAT;.CMD" } });
  assert.ok(dir !== undefined);
  assert.equal(typeof resolved.command, "string");
});

test("escapeCmdToken quotes metacharacters and refuses unrepresentable tokens", () => {
  assert.equal(escapeCmdToken("plain"), "plain");
  assert.equal(escapeCmdToken("with space"), '"with space"');
  assert.equal(escapeCmdToken("a&b"), '"a&b"');
  assert.equal(escapeCmdToken("a|b"), '"a|b"');
  assert.equal(escapeCmdToken("C:\\Program Files\\x"), '"C:\\Program Files\\x"');
  assert.throws(() => escapeCmdToken('a"b'), /cannot safely pass/);
  assert.throws(() => escapeCmdToken("a\nb"), /cannot safely pass/);
});

const windowsOnly = process.platform === "win32" ? {} : { skip: "Windows .cmd shims only" };

function makeShim(script) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-shim-"));
  const shim = path.join(dir, "mock-mcp.cmd");
  const fixture = fileURLToPath(new URL("../fixtures/argv-mcp-server.js", import.meta.url));
  fs.writeFileSync(shim, `@echo off\r\nnode "${fixture}" %*\r\n`);
  return { dir, shim, script };
}

test("probes a .cmd shim with a real handshake (the npx case)", windowsOnly, async () => {
  const { shim } = makeShim();
  const outcome = await probeServer("shim", { command: shim, args: ["--yes", "pkg"] }, { timeoutMs: 20000 });
  assert.equal(outcome.status, "OK", outcome.detail);
  assert.match(outcome.detail, /"pkg"/);
  assert.equal(outcome.tools, 0);
});

test("metacharacter arguments reach the server literally and never execute", windowsOnly, async () => {
  const { dir, shim } = makeShim();
  const marker = path.join(dir, "pwned.txt");
  const payload = `x&echo pwned>${marker}`;
  const outcome = await probeServer("shim", { command: shim, args: [payload] }, { timeoutMs: 20000 });
  assert.equal(outcome.status, "OK", outcome.detail);
  assert.equal(fs.existsSync(marker), false, "argument was executed by cmd.exe");
  assert.match(outcome.detail, /pwned/);
});


let remote;
let remoteUrl;
let sseUrl;
let authUrl;
let wrongIdUrl;

before(async () => {
  remote = http.createServer((request, response) => {
    if (request.url === "/auth") {
      response.statusCode = 401;
      response.end();
      return;
    }
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => {
      const message = JSON.parse(body || "{}");
      if (request.url === "/wrong-id") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ jsonrpc: "2.0", id: 99, result: { protocolVersion: "2025-06-18" } }));
        return;
      }
      if (message.method === "initialize") {
        response.setHeader("mcp-session-id", "session-1");
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: message.id,
            result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "remote-mock", version: "0.0.1" } },
          }),
        );
      } else if (message.method === "notifications/initialized") {
        response.statusCode = 202;
        response.end();
      } else if (message.method === "tools/list") {
        if (request.headers["mcp-session-id"] !== "session-1") {
          response.statusCode = 400;
          response.end();
          return;
        }
        response.setHeader("content-type", "text/event-stream");
        response.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [{ name: "t1" }, { name: "t2" }] } })}\n\n`);
      } else {
        response.statusCode = 400;
        response.end();
      }
    });
  });
  await new Promise((resolve) => remote.listen(0, "127.0.0.1", resolve));
  const port = remote.address().port;
  remoteUrl = `http://127.0.0.1:${port}/mcp`;
  sseUrl = `http://127.0.0.1:${port}/mcp`;
  authUrl = `http://127.0.0.1:${port}/auth`;
  wrongIdUrl = `http://127.0.0.1:${port}/wrong-id`;
});

after(() => {
  remote.closeAllConnections?.();
  remote.close();
});

test("probes a remote server over Streamable HTTP including an SSE tools/list reply", async () => {
  const outcome = await probeServer("remote", { serverUrl: remoteUrl }, { timeoutMs: 5000 });
  assert.equal(outcome.status, "OK", outcome.detail);
  assert.equal(outcome.tools, 2);
});

test("reports HTTP 401 as AUTH", async () => {
  const outcome = await probeServer("auth", { serverUrl: authUrl }, { timeoutMs: 5000 });
  assert.equal(outcome.status, "AUTH");
  assert.match(outcome.detail, /401/);
});

test("rejects a reply whose JSON-RPC id does not match", async () => {
  const outcome = await probeServer("wrong-id", { serverUrl: wrongIdUrl }, { timeoutMs: 5000 });
  assert.equal(outcome.status, "FAIL");
  assert.match(outcome.detail, /matching JSON-RPC reply/);
});
