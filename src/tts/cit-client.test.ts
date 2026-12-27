import { describe, it, expect, beforeEach, afterEach } from "vitest";
import nock from "nock";
import { existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CitClient, type CitOpts } from "./cit-client.js";

const HOST = "http://127.0.0.1:8001";
const PATH = "/api/tts/generate-with-subtitles";

const cfg: CitOpts = {
  baseUrl: HOST,
  voice: "Hải Đăng",
  speed: 1.1,
  temperature: 0.7,
  usePronunciationDict: true,
  timeoutMs: 5000,
  retryDelaysMs: [5, 5],
};

const ok = {
  audio_base64: Buffer.from("MP3DATA").toString("base64"),
  srt: "1\n00:00:00,000 --> 00:00:01,000\nxin chào\n",
};

let tmpDir: string;
let out: string;
let srt: string;

beforeEach(() => {
  nock.cleanAll();
  tmpDir = mkdtempSync(join(tmpdir(), "cit-test-"));
  out = join(tmpDir, "out.mp3");
  srt = join(tmpDir, "out.srt");
});

afterEach(() => {
  nock.cleanAll();
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("CitClient", () => {
  it("requests mp3 with the configured voice and writes audio + SRT", async () => {
    let body: any;
    nock(HOST).post(PATH, (b) => { body = b; return true; }).reply(200, ok);

    await new CitClient(cfg).generate("xin chào", out, srt);

    expect(body).toEqual({
      text: "xin chào",
      voice_id: "Hải Đăng",
      speed: 1.1,
      temperature: 0.7,
      format: "mp3",
      use_pronunciation_dict: true,
    });
    expect(readFileSync(out).toString()).toBe("MP3DATA");
    expect(readFileSync(srt, "utf8")).toBe(ok.srt);
  });

  it("omits voice_id when no voice is set, and sends language + seed when they are", async () => {
    let body: any;
    nock(HOST).post(PATH, (b) => { body = b; return true; }).reply(200, ok);

    await new CitClient({ ...cfg, voice: undefined, language: "en", seed: 0 }).generate("hi", out);

    expect(body).not.toHaveProperty("voice_id");
    expect(body.language).toBe("en");
    expect(body.seed).toBe(0);
  });

  it("sends X-API-Key only when an API key is set", async () => {
    nock(HOST, { reqheaders: { "x-api-key": "cit_abc" } }).post(PATH).reply(200, ok);
    await new CitClient({ ...cfg, apiKey: "cit_abc" }).generate("a", out);

    nock(HOST, { badheaders: ["x-api-key"] }).post(PATH).reply(200, ok);
    await new CitClient(cfg).generate("a", out);
  });

  it("retries on 503 while the model is loading", async () => {
    nock(HOST).post(PATH).reply(503, { detail: "Model not loaded" });
    nock(HOST).post(PATH).reply(200, ok);
    await new CitClient(cfg).generate("a", out);
    expect(readFileSync(out).toString()).toBe("MP3DATA");
  });

  it("gives up after the last retry", async () => {
    nock(HOST).post(PATH).times(3).reply(503, { detail: "Model not loaded" });
    await expect(new CitClient(cfg).generate("a", out)).rejects.toThrow(/503: Model not loaded/);
    expect(nock.isDone()).toBe(true);
  });

  it("does not retry on 400 and surfaces the server message", async () => {
    nock(HOST).post(PATH).reply(400, { detail: "Không có giọng 'X'" });
    nock(HOST).post(PATH).reply(200, ok);
    await expect(new CitClient(cfg).generate("a", out)).rejects.toThrow(/400: Không có giọng 'X'/);
    expect(nock.isDone()).toBe(false); // second interceptor untouched
  });

  it("tells the user to open the app when the connection is refused", async () => {
    nock(HOST).post(PATH).replyWithError(Object.assign(new Error("refused"), { code: "ECONNREFUSED" }));
    await expect(new CitClient(cfg).generate("a", out)).rejects.toThrow(/Open the app/);
  });

  it("rejects empty audio without leaving a file behind", async () => {
    nock(HOST).post(PATH).reply(200, { audio_base64: "", srt: "" });
    await expect(new CitClient(cfg).generate("a", out)).rejects.toThrow(/empty audio/);
    expect(existsSync(out)).toBe(false);
  });
});
