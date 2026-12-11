import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { isLoopbackUrl, proxyInUse, assertLocal } from "../src/net.js";
import { createEngine, transcribeFile } from "../src/transcribe.js";
import { LocalOnlyError } from "../src/errors.js";
import { tempDir, fakeAudio } from "./helpers.js";

test("isLoopbackUrl accepts only this machine", () => {
  for (const u of ["http://127.0.0.1:8080", "http://localhost:8080/", "https://127.5.6.7", "http://[::1]:9000"]) assert.equal(isLoopbackUrl(u), true, u);
  for (const u of [
    "http://192.168.1.10:8080",
    "http://10.0.0.2",
    "http://example.com",
    "http://127.0.0.1.example.com",
    "http://localhost.example.com",
    "http://user:pw@127.0.0.1",
    "ftp://127.0.0.1",
    "http://0.0.0.0:8080",
    "http://[::ffff:8.8.8.8]",
    "not a url",
    "http://128.0.0.1",
  ])
    assert.equal(isLoopbackUrl(u), false, u);
});

test("proxyInUse sees Node's environment proxy mode", () => {
  assert.equal(proxyInUse({ env: {}, execArgv: [] }), false);
  assert.equal(proxyInUse({ env: { HTTP_PROXY: "http://p:3128" }, execArgv: [] }), false);
  assert.equal(proxyInUse({ env: { HTTP_PROXY: "http://p:3128", NODE_USE_ENV_PROXY: "1" }, execArgv: [] }), true);
  assert.equal(proxyInUse({ env: { https_proxy: "http://p:3128" }, execArgv: ["--use-env-proxy"] }), true);
  assert.equal(proxyInUse({ env: { HTTPS_PROXY: "http://p", NODE_OPTIONS: "--max-old-space-size=99 --use-env-proxy" }, execArgv: [] }), true);
  assert.equal(proxyInUse({ env: { NODE_USE_ENV_PROXY: "1" }, execArgv: [] }), false);
});

test("assertLocal refuses remote servers and proxies", () => {
  assert.throws(() => assertLocal("https://api.example.com/v1", { env: {}, execArgv: [] }), LocalOnlyError);
  assert.throws(() => assertLocal("http://127.0.0.1:8080", { env: { NODE_USE_ENV_PROXY: "true", HTTP_PROXY: "http://p" }, execArgv: [] }), /proxy/);
  assert.equal(assertLocal("http://127.0.0.1:8080", { env: {}, execArgv: [] }), "http://127.0.0.1:8080");
});

// A just-started server can refuse the first connection on a busy machine: try again a few times.
async function retry(fn) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= 4 || !/Cannot reach .*ECONNREFUSED/.test(e.message)) throw e;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

function server(handler) {
  return new Promise((resolve) => {
    const s = http.createServer(handler);
    s.listen(0, "127.0.0.1", () => resolve({ s, url: `http://127.0.0.1:${s.address().port}` }));
  });
}

test("whisper-server engine refuses a remote address before reading any audio", async () => {
  await assert.rejects(createEngine({ engine: "whisper-server", url: "http://203.0.113.5:8080", env: {} }), LocalOnlyError);
  await assert.rejects(createEngine({ engine: "whisper-server", url: "http://127.0.0.1:8080", env: { NODE_USE_ENV_PROXY: "1", HTTPS_PROXY: "http://p" } }), LocalOnlyError);
});

test("whisper-server engine sends the audio as a form and reads verbose_json", async () => {
  let seen;
  const { s, url } = await server((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen = { method: req.method, path: req.url, type: req.headers["content-type"], body: Buffer.concat(chunks).toString("utf8") };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ language: "arabic", segments: [{ start: 0, end: 1.5, text: " مرحبا \u200Fبكم" }, { start: 1.5, end: 3, text: "شكرا" }] }));
    });
  });
  try {
    const dir = tempDir();
    const engine = await createEngine({ engine: "whisper-server", url: `${url}/`, lang: "ar", env: {} });
    const t = await retry(() => transcribeFile(engine, fakeAudio(dir, "a.wav", "x")));
    assert.equal(seen.method, "POST");
    assert.equal(seen.path, "/inference");
    assert.match(seen.type, /^multipart\/form-data/);
    assert.match(seen.body, /name="response_format"\r\n\r\nverbose_json/);
    assert.match(seen.body, /name="language"\r\n\r\nar/);
    assert.match(seen.body, /filename="audio.wav"/);
    assert.deepEqual(t.segments, [{ start: 0, end: 1.5, text: "مرحبا بكم" }, { start: 1.5, end: 3, text: "شكرا" }]);
    assert.equal(t.language, "arabic");
    assert.equal(t.engine, "whisper-server");
  } finally {
    s.close();
  }
});

test("whisper-server engine refuses redirects and reports server errors", async () => {
  const { s, url } = await server((req, res) => {
    req.resume();
    req.on("end", () => {
      if (req.url.startsWith("/r/")) {
        res.writeHead(307, { location: "http://203.0.113.5/inference" });
        res.end();
      } else if (req.url.startsWith("/e/")) {
        res.writeHead(500);
        res.end("model not loaded");
      } else if (req.url.startsWith("/j/")) {
        res.end("<html>");
      } else {
        res.end(JSON.stringify({ error: "bad audio" }));
      }
    });
  });
  try {
    const dir = tempDir();
    const audio = fakeAudio(dir, "a.wav", "x");
    const make = (p) => createEngine({ engine: "whisper-server", url: `${url}${p}`, env: {} });
    await assert.rejects(retry(async () => transcribeFile(await make("/r"), audio)), (e) => e instanceof LocalOnlyError && /redirect/.test(e.message));
    await assert.rejects(retry(async () => transcribeFile(await make("/e"), audio)), /answered 500: model not loaded/);
    await assert.rejects(retry(async () => transcribeFile(await make("/j"), audio)), /not JSON/);
    await assert.rejects(retry(async () => transcribeFile(await make("/x"), audio)), /whisper-server: bad audio/);
  } finally {
    s.close();
  }
});

test("whisper-server engine says clearly when nothing is listening", async () => {
  const { s, url } = await server(() => {});
  s.close();
  const dir = tempDir();
  const engine = await createEngine({ engine: "whisper-server", url, env: {} });
  await assert.rejects(transcribeFile(engine, fakeAudio(dir, "a.wav", "x")), /Is whisper-server running/);
});
