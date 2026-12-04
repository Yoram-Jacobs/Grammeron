import type { RequiredAudioFormat } from '../shared/providerRegistry';

export interface RecordedAudioPayload {
  audioBase64: string;
  mimeType: string;
  pcm16k: number[];
}

export interface ActiveAudioRecording {
  stop: () => Promise<RecordedAudioPayload>;
  cancel: () => void;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function decodeBlobToPcm16k(blob: Blob): Promise<number[]> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return [];

  const ctx = new AudioCtx({ sampleRate: 16000 });
  try {
    const raw = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    const channelData = decoded.getChannelData(0);
    return Array.from(channelData);
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

export async function startMicrophoneRecording(options?: {
  format?: RequiredAudioFormat;
}): Promise<ActiveAudioRecording> {
  const captureFormat = options?.format ?? 'both';
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('Microphone recording is not supported in this environment.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : 'audio/webm';
  const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
  const chunks: Blob[] = [];

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  recorder.start(250);

  const stopTracks = () => {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  };

  return {
    stop: () =>
      new Promise<RecordedAudioPayload>((resolve, reject) => {
        recorder.onstop = async () => {
          stopTracks();
          try {
            const mimeType = recorder.mimeType || 'audio/webm';
            const blob = new Blob(chunks, { type: mimeType });
            const audioBase64 =
              captureFormat === 'encoded' || captureFormat === 'both'
                ? arrayBufferToBase64(await blob.arrayBuffer())
                : '';
            const pcm16k =
              captureFormat === 'pcm16k' || captureFormat === 'both'
                ? await decodeBlobToPcm16k(blob).catch(() => [])
                : [];
            resolve({
              audioBase64,
              mimeType: mimeType.split(';')[0],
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
        recorder.stop();
      }),
    cancel: () => {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      stopTracks();
    },
  };
}
