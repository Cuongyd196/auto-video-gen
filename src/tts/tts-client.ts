/**
 * Common TTS client interface.
 *
 * All providers implement this so the pipeline
 * can swap providers without changing orchestration logic.
 */
export interface TtsClient {
  /**
   * Generate speech audio for `text` and write to `audioOutPath` (mp3 or wav).
   * If `srtOutPath` is provided AND the provider supports subtitles,
   * write the SRT to that path. Otherwise silently skip.
   */
  generate(text: string, audioOutPath: string, srtOutPath?: string): Promise<void>;
}

import type { Config } from "../config.js";
import { CitClient } from "./cit-client.js";
import { EdgeTtsClient } from "./edge-tts-client.js";
import { LucylabClient } from "./lucylab-client.js";
import { ElevenLabsClient } from "./elevenlabs-client.js";
import { VbeeClient } from "./vbee-client.js";

export function createTtsClient(cfg: Config): TtsClient {
  switch (cfg.ttsProvider) {
    case "cit":
      return new CitClient({
        baseUrl: cfg.citBaseUrl,
        apiKey: cfg.citApiKey,
        voice: cfg.citVoice,
        speed: cfg.citSpeed,
        temperature: cfg.citTemperature,
        language: cfg.citLanguage,
        seed: cfg.citSeed,
        usePronunciationDict: cfg.citUsePronunciationDict,
        timeoutMs: cfg.citTimeoutMs,
      });
    case "edge-tts":
      return new EdgeTtsClient({
        voice: cfg.edgeTtsVoice,
        rate: cfg.edgeTtsRate,
        pitch: cfg.edgeTtsPitch,
        volume: cfg.edgeTtsVolume,
      });
    case "lucylab":
      return new LucylabClient({
        apiKey: cfg.lucylabApiKey!,
        voiceId: cfg.lucylabVoiceId!,
        endpoint: cfg.lucylabEndpoint,
        pollIntervalMs: cfg.lucylabPollIntervalMs,
        pollTimeoutMs: cfg.lucylabPollTimeoutMs,
      });
    case "elevenlabs":
      return new ElevenLabsClient({
        apiKey: cfg.elevenlabsApiKey!,
        voiceId: cfg.elevenlabsVoiceId!,
        modelId: cfg.elevenlabsModelId,
        endpoint: cfg.elevenlabsEndpoint,
      });
    case "vbee":
      return new VbeeClient({
        appId: cfg.vbeeAppId!,
        accessToken: cfg.vbeeAccessToken!,
        endpoint: cfg.vbeeEndpoint,
        voiceCode: cfg.vbeeVoiceCode,
        speedRate: cfg.vbeeSpeedRate,
        pollIntervalMs: cfg.vbeePollIntervalMs,
        pollTimeoutMs: cfg.vbeePollTimeoutMs,
      });
    default: {
      const _never: never = cfg.ttsProvider;
      throw new Error(`Unknown TTS provider: ${_never}`);
    }
  }
}
