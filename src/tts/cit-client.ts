import axios, { AxiosError } from "axios";
import { writeFile } from "node:fs/promises";
import type { TtsClient } from "./tts-client.js";

export interface CitOpts {
  baseUrl: string;       // e.g. "http://127.0.0.1:8001"
  apiKey?: string;       // only needed when calling from another machine (LAN / tunnel)
  voice?: string;        // e.g. "Hải Đăng"; undefined = default voice of the running model
  speed: number;         // 0.5 - 2.0
  temperature: number;   // 0.1 - 1.2
  language?: string;     // e.g. "en"; only used by multilingual models
  seed?: number;         // same seed + text + voice = same audio
  usePronunciationDict: boolean;
  timeoutMs: number;
  /** Wait before each retry; its length is the number of retries. */
  retryDelaysMs?: number[];
}

interface CitSubtitleResponse {
  audio_base64: string;
  srt?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * CIT Voice Studio client (https://github.com/Cuongyd196/cit-voice-studio).
 * Offline Vietnamese TTS served by a desktop app on this machine — the app must
 * be open. API reference: docs/cit-voice-studio.md
 *
 * Always requests mp3, because the pipeline names scene audio `scene-<id>.mp3`.
 */
export class CitClient implements TtsClient {
  constructor(private cfg: CitOpts) {}

  async generate(text: string, audioOutPath: string, srtOutPath?: string): Promise<void> {
    const resp = await this.postWithRetry(text);
    const audio = Buffer.from(resp.audio_base64 ?? "", "base64");
    if (audio.length === 0) {
      throw new Error("CIT Voice Studio returned empty audio");
    }
    await writeFile(audioOutPath, audio);
    if (srtOutPath && resp.srt) {
      await writeFile(srtOutPath, resp.srt, "utf8");
    }
  }

  private async postWithRetry(text: string): Promise<CitSubtitleResponse> {
    const delays = this.cfg.retryDelaysMs ?? [2000, 4000, 8000];

    for (let attempt = 0; ; attempt++) {
      try {
        const resp = await axios.post<CitSubtitleResponse>(
          `${this.cfg.baseUrl}/api/tts/generate-with-subtitles`,
          {
            text,
            voice_id: this.cfg.voice,
            speed: this.cfg.speed,
            temperature: this.cfg.temperature,
            language: this.cfg.language,
            seed: this.cfg.seed,
            format: "mp3",
            use_pronunciation_dict: this.cfg.usePronunciationDict,
          },
          {
            headers: {
              "Content-Type": "application/json",
              ...(this.cfg.apiKey ? { "X-API-Key": this.cfg.apiKey } : {}),
            },
            timeout: this.cfg.timeoutMs,
          },
        );
        return resp.data;
      } catch (e) {
        // 5xx includes 503 while the model is still loading. Everything else
        // (app closed, unknown voice, bad key, timeout) will not fix itself.
        const status = (e as AxiosError).response?.status;
        const retryable = status !== undefined && status >= 500;
        if (!retryable || attempt >= delays.length) throw this.describe(e as AxiosError);
        await sleep(delays[attempt]);
      }
    }
  }

  private describe(e: AxiosError): Error {
    if (e.response) {
      const detail = (e.response.data as { detail?: unknown } | undefined)?.detail ?? e.response.data;
      const text = typeof detail === "string" ? detail : JSON.stringify(detail);
      return new Error(`CIT Voice Studio HTTP ${e.response.status}: ${text}`);
    }
    if (e.code === "ECONNABORTED" || e.code === "ETIMEDOUT") {
      return new Error(
        `CIT Voice Studio did not answer within ${this.cfg.timeoutMs / 1000}s. Increase CIT_TTS_TIMEOUT_SEC.`,
      );
    }
    return new Error(
      `Cannot connect to CIT Voice Studio at ${this.cfg.baseUrl} (${e.code ?? e.message}). ` +
      `Open the app (https://github.com/Cuongyd196/cit-voice-studio) and check CIT_TTS_BASE_URL, ` +
      `or set TTS_PROVIDER=edge-tts to use the free online voice.`,
    );
  }
}
