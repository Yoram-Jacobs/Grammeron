import type { RequiredAudioFormat } from '../shared/providerRegistry';
import { normalizeSpeechBuffer } from './audioDynamics';

export interface RecordedAudioPayload {
  audioBase64: string;
  mimeType: string;
  pcm16k: number[];
}

export interface ActiveAudioRecording {
  stop: () => Promise<RecordedAudioPayload>;
  cancel: () => void;
}

const TARGET_SAMPLE_RATE = 16_000;
const MAX_WAV_PCM_SAMPLES = 4_000_000; // ~4m10s @ 16kHz mono (~8 MB WAV, safely within 20MB base64 limit)

function arrayBufferToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Downmixes multi-channel float samples to mono and resamples to 16 kHz via
 * linear interpolation (used as a pure fallback when OfflineAudioContext is absent).
 */
export function resampleTo16kMono(
  channels: Float32Array[],
  sourceSampleRate: number,
): Float32Array {
  if (channels.length === 0 || channels[0].length === 0) {
    return new Float32Array(0);
  }
  const sourceLen = channels[0].length;
  const mono = new Float32Array(sourceLen);
  const channelCount = channels.length;
  for (let i = 0; i < sourceLen; i += 1) {
    let sum = 0;
    for (let c = 0; c < channelCount; c += 1) {
      sum += channels[c][i] ?? 0;
    }
    mono[i] = sum / channelCount;
  }

  if (!Number.isFinite(sourceSampleRate) || sourceSampleRate <= 0 || sourceSampleRate === TARGET_SAMPLE_RATE) {
    return mono;
  }

  const ratio = sourceSampleRate / TARGET_SAMPLE_RATE;
  const targetLen = Math.max(1, Math.round(sourceLen / ratio));
  const output = new Float32Array(targetLen);
  for (let i = 0; i < targetLen; i += 1) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = mono[Math.min(idx, sourceLen - 1)];
    const s1 = mono[Math.min(idx + 1, sourceLen - 1)];
    output[i] = s0 + (s1 - s0) * frac;
  }
  return output;
}

/**
 * Removes DC offset & low-frequency rumble (~80 Hz HPF), detects dead-silent
 * clips, trims excess leading/trailing silence (keeping 200ms onset/offset
 * padding), and boosts quiet microphone speech via active-RMS targeting and
 * soft-knee peak limiting so STT models hear consonants clearly.
 */
export function preprocessSpeechPcm16k(samples: Float32Array): {
  samples: Float32Array;
  isSilent: boolean;
} {
  if (samples.length === 0) {
    return { samples, isSilent: true };
  }

  let mean = 0;
  for (let i = 0; i < samples.length; i += 1) {
    mean += samples[i];
  }
  mean /= samples.length;

  const filtered = new Float32Array(samples.length);
  const hpAlpha = 0.968; // ~82 Hz 1st-order HPF @ 16 kHz strips desk hum/rumble
  let prevIn = 0;
  let prevOut = 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const centered = samples[i] - mean;
    const hp = i === 0 ? centered : hpAlpha * (prevOut + centered - prevIn);
    prevIn = centered;
    prevOut = hp;
    filtered[i] = hp;
    const abs = Math.abs(hp);
    if (abs > peak) peak = abs;
  }

  // Evaluate max 100ms window RMS so long pauses around a short phrase still count as speech.
  const winLen = Math.min(filtered.length, 1600);
  let maxWindowRms = 0;
  if (winLen > 0) {
    let winSq = 0;
    for (let i = 0; i < winLen; i += 1) {
      winSq += filtered[i] * filtered[i];
    }
    maxWindowRms = Math.sqrt(winSq / winLen);
    for (let i = winLen; i < filtered.length; i += 1) {
      const entering = filtered[i];
      const leaving = filtered[i - winLen];
      winSq += entering * entering - leaving * leaving;
      const rms = Math.sqrt(Math.max(0, winSq) / winLen);
      if (rms > maxWindowRms) maxWindowRms = rms;
    }
  }

  // Gate dead/muted microphone streams (>=100ms) while letting genuinely quiet voices pass.
  if (filtered.length >= 1600 && peak < 0.005 && maxWindowRms < 0.0018) {
    return { samples: new Float32Array(0), isSilent: true };
  }
  if (peak < 1e-5) {
    return { samples: new Float32Array(0), isSilent: true };
  }

  const trimThreshold = Math.max(0.003, maxWindowRms * 0.12);
  let firstSpeech = -1;
  let lastSpeech = -1;
  for (let i = 0; i < filtered.length; i += 1) {
    if (Math.abs(filtered[i]) >= trimThreshold) {
      if (firstSpeech === -1) firstSpeech = i;
      lastSpeech = i;
    }
  }

  const padSamples = 3200; // 200ms padding @ 16kHz preserves initial/final consonants
  const start = firstSpeech === -1 ? 0 : Math.max(0, firstSpeech - padSamples);
  const end = lastSpeech === -1 ? filtered.length : Math.min(filtered.length, lastSpeech + padSamples + 1);
  const trimmed = filtered.slice(start, end);

  normalizeSpeechBuffer(trimmed, {
    targetRms: 0.26,
    maxGain: 12,
    knee: 0.72,
    ceiling: 0.96,
    frameSize: 800,
  });

  return { samples: trimmed, isSilent: false };
}

/**
 * Encodes 16 kHz mono float samples into a standard uncompressed 16-bit PCM WAV byte stream.
 */
export function encodePcm16kToWavBytes(samples: Float32Array): Uint8Array {
  const dataByteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

async function decodeBlobToPcm16k(blob: Blob): Promise<Float32Array | null> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  const ctx = new AudioCtx();
  try {
    const raw = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    const channels: Float32Array[] = [];
    for (let c = 0; c < decoded.numberOfChannels; c += 1) {
      channels.push(decoded.getChannelData(c));
    }

    if (decoded.sampleRate === TARGET_SAMPLE_RATE) {
      return resampleTo16kMono(channels, TARGET_SAMPLE_RATE);
    }

    const OfflineCtx =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;

    if (OfflineCtx) {
      try {
        const targetFrames = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
        const offline = new OfflineCtx(1, targetFrames, TARGET_SAMPLE_RATE);
        const src = offline.createBufferSource();
        src.buffer = decoded;
        src.connect(offline.destination);
        src.start(0);
        const rendered = await offline.startRendering();
        return rendered.getChannelData(0).slice();
      } catch {
        // Fall back to deterministic linear resampling below.
      }
    }

    return resampleTo16kMono(channels, decoded.sampleRate);
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

function selectPreferredRecorderMime(): string | undefined {
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
}

export async function startMicrophoneRecording(options?: {
  format?: RequiredAudioFormat;
  pauseSilenceMs?: number;
  onSpeechDetected?: () => void;
  onSpeechPause?: () => void;
}): Promise<ActiveAudioRecording> {
  const captureFormat = options?.format ?? 'both';
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('Microphone recording is not supported in this environment.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: { ideal: 1 },
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  const preferredMime = selectPreferredRecorderMime();
  const recorder = preferredMime
    ? new MediaRecorder(stream, { mimeType: preferredMime })
    : new MediaRecorder(stream);
  const chunks: Blob[] = [];
  let cancelled = false;
  let vadInterval: ReturnType<typeof setInterval> | null = null;
  let vadAudioCtx: AudioContext | null = null;

  const stopVad = () => {
    if (vadInterval !== null) {
      clearInterval(vadInterval);
      vadInterval = null;
    }
    if (vadAudioCtx) {
      void vadAudioCtx.close().catch(() => undefined);
      vadAudioCtx = null;
    }
  };

  if (options?.pauseSilenceMs && options.pauseSilenceMs > 0) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      try {
        const ctx = new AudioCtx();
        vadAudioCtx = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        let baselineFloor = 0.005;
        let warmSamples = 0;
        let hasSpoken = false;
        let lastSpeechAt = Date.now();
        let pauseFired = false;

        vadInterval = setInterval(() => {
          if (cancelled || pauseFired) return;
          analyser.getFloatTimeDomainData(samples);
          let sumSq = 0;
          for (let i = 0; i < samples.length; i += 1) {
            sumSq += samples[i] * samples[i];
          }
          const rms = Math.sqrt(sumSq / samples.length);
          if (warmSamples < 3) {
            baselineFloor = warmSamples === 0 ? rms : (baselineFloor + rms) / 2;
            warmSamples += 1;
            return;
          }
          const threshold = Math.max(0.016, Math.min(0.08, baselineFloor * 2.5));
          if (rms >= threshold) {
            if (!hasSpoken) {
              hasSpoken = true;
              options.onSpeechDetected?.();
            }
            lastSpeechAt = Date.now();
          } else if (hasSpoken && Date.now() - lastSpeechAt >= options.pauseSilenceMs!) {
            pauseFired = true;
            stopVad();
            options.onSpeechPause?.();
          }
        }, 100);
      } catch {
        // Proceed without client-side VAD if AudioContext creation fails.
      }
    }
  }

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  recorder.start(250);

  const stopTracks = () => {
    stopVad();
    for (const track of stream.getTracks()) {
      track.stop();
    }
  };

  return {
    stop: () =>
      new Promise<RecordedAudioPayload>((resolve, reject) => {
        recorder.onstop = async () => {
          stopTracks();
          if (cancelled) {
            reject(new Error('Recording cancelled.'));
            return;
          }
          try {
            const rawMimeType = (recorder.mimeType || preferredMime || 'audio/webm').split(';')[0];
            const blob = new Blob(chunks, { type: recorder.mimeType || rawMimeType });

            const rawPcm = await decodeBlobToPcm16k(blob).catch(() => null);
            let cleanedPcm: Float32Array = new Float32Array(0);
            if (rawPcm !== null) {
              const processed = preprocessSpeechPcm16k(rawPcm);
              if (processed.isSilent) {
                reject(
                  new Error(
                    'No clear speech was detected. Check your microphone input and try speaking clearly.',
                  ),
                );
                return;
              }
              cleanedPcm = processed.samples;
            }

            let audioBase64 = '';
            let mimeType = rawMimeType;
            if (captureFormat === 'encoded' || captureFormat === 'both') {
              if (cleanedPcm.length > 0 && cleanedPcm.length <= MAX_WAV_PCM_SAMPLES) {
                const wavBytes = encodePcm16kToWavBytes(cleanedPcm);
                audioBase64 = arrayBufferToBase64(wavBytes);
                mimeType = 'audio/wav';
              } else {
                audioBase64 = arrayBufferToBase64(new Uint8Array(await blob.arrayBuffer()));
              }
            }

            const pcm16k =
              captureFormat === 'pcm16k' || captureFormat === 'both'
                ? Array.from(cleanedPcm)
                : [];

            resolve({
              audioBase64,
              mimeType,
              pcm16k,
            });
          } catch (err) {
            reject(err);
          }
        };
        recorder.onerror = () => {
          stopTracks();
          reject(new Error('Audio recording failed.'));
        };
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      }),
    cancel: () => {
      cancelled = true;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      stopTracks();
    },
  };
}

/**
 * Monitors the microphone quietly with Web Audio RMS energy detection and
 * resolves `true` once sustained speech onset is detected (or `false` if aborted).
 */
export async function waitForSpeechActivity(options?: {
  signal?: AbortSignal;
  threshold?: number;
  sustainFrames?: number;
}): Promise<boolean> {
  if (options?.signal?.aborted) return false;
  if (!navigator.mediaDevices?.getUserMedia) return false;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: { ideal: 1 },
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  if (options?.signal?.aborted) {
    for (const track of stream.getTracks()) track.stop();
    return false;
  }

  const ctx = new AudioCtx();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const requiredFrames = options?.sustainFrames ?? 2;
  const floorMin = options?.threshold ?? 0.018;

  return new Promise<boolean>((resolve) => {
    let finished = false;
    let warmFrames = 0;
    let ambientFloor = 0.005;
    let consecutiveSpeechFrames = 0;

    const cleanup = () => {
      if (pollTimer !== null) clearInterval(pollTimer);
      options?.signal?.removeEventListener('abort', onAbort);
      for (const track of stream.getTracks()) {
        track.stop();
      }
      void ctx.close().catch(() => undefined);
    };

    const finish = (detected: boolean) => {
      if (finished) return;
      finished = true;
      cleanup();
      if (!detected) {
        resolve(false);
        return;
      }
      // Allow Android AudioFlinger to finish releasing WebView AudioRecord before native SpeechRecognizer binds.
      setTimeout(() => {
        resolve(!options?.signal?.aborted);
      }, 220);
    };

    const onAbort = () => finish(false);
    options?.signal?.addEventListener('abort', onAbort, { once: true });

    const pollTimer = setInterval(() => {
      if (finished) return;
      analyser.getFloatTimeDomainData(buf);
      let sumSq = 0;
      for (let i = 0; i < buf.length; i += 1) {
        sumSq += buf[i] * buf[i];
      }
      const rms = Math.sqrt(sumSq / buf.length);

      if (warmFrames < 3) {
        ambientFloor = warmFrames === 0 ? rms : (ambientFloor + rms) / 2;
        warmFrames += 1;
        return;
      }

      const gate = Math.max(floorMin, Math.min(0.09, ambientFloor * 2.6));
      if (rms >= gate) {
        consecutiveSpeechFrames += 1;
        if (consecutiveSpeechFrames >= requiredFrames) {
          finish(true);
        }
      } else {
        consecutiveSpeechFrames = 0;
        ambientFloor = ambientFloor * 0.9 + rms * 0.1;
      }
    }, 80);
  });
}
