export interface SpeechNormalizeOptions {
  /** Target active-frame RMS loudness in [-1, 1] scale. */
  targetRms?: number;
  /** Maximum linear makeup gain multiplier. */
  maxGain?: number;
  /** Soft-knee threshold before asymptotic peak compression begins. */
  knee?: number;
  /** Hard output magnitude ceiling (< 1.0 prevents DAC/codec clipping). */
  ceiling?: number;
  /** Analysis frame length in samples. */
  frameSize?: number;
}

/**
 * Smooth C1 soft-knee limiter that leaves signals below `knee` untouched and
 * asymptotically compresses peaks into `[-ceiling, ceiling]` without hard clipping.
 */
export function softLimitSample(sample: number, knee = 0.72, ceiling = 0.96): number {
  const abs = Math.abs(sample);
  if (abs <= knee) return sample;
  const headroom = Math.max(0.01, ceiling - knee);
  const limited = knee + headroom * Math.tanh((abs - knee) / headroom);
  return sample < 0 ? -limited : limited;
}

/**
 * Estimates active speech RMS from non-silent frames (85th-percentile frame RMS),
 * making gain immune to long pauses and single-sample click spikes.
 */
export function measureActiveSpeechRms(samples: Float32Array, frameSize = 800): number {
  if (samples.length === 0) return 0;
  const step = Math.max(1, Math.min(frameSize, samples.length));
  const frameRmsValues: number[] = [];
  let maxFrameRms = 0;

  for (let start = 0; start < samples.length; start += step) {
    const end = Math.min(samples.length, start + step);
    const len = end - start;
    if (len < step / 4 && frameRmsValues.length > 0) continue;
    let sumSq = 0;
    for (let i = start; i < end; i += 1) {
      const s = samples[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / len);
    frameRmsValues.push(rms);
    if (rms > maxFrameRms) maxFrameRms = rms;
  }

  if (maxFrameRms < 1e-6) return 0;
  const floor = Math.max(1e-5, maxFrameRms * 0.12);
  const active = frameRmsValues.filter((rms) => rms >= floor).sort((a, b) => a - b);
  if (active.length === 0) return maxFrameRms;

  const pctIndex = Math.min(active.length - 1, Math.floor((active.length - 1) * 0.85));
  return active[pctIndex];
}

/**
 * Normalizes quiet speech or TTS audio in-place using active-frame RMS targeting
 * and soft-knee peak limiting. Never attenuates already-loud audio (`gain >= 1`).
 */
export function normalizeSpeechBuffer(
  samples: Float32Array,
  options: SpeechNormalizeOptions = {},
): number {
  if (samples.length === 0) return 1;

  const targetRms = options.targetRms ?? 0.26;
  const maxGain = options.maxGain ?? 10;
  const knee = options.knee ?? 0.72;
  const ceiling = options.ceiling ?? 0.96;
  const frameSize = options.frameSize ?? 800;

  const activeRms = measureActiveSpeechRms(samples, frameSize);
  if (activeRms <= 1e-5) return 1;

  const gain = Math.min(maxGain, Math.max(1, targetRms / activeRms));
  if (gain <= 1.02) {
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = softLimitSample(samples[i], knee, ceiling);
    }
    return 1;
  }

  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = softLimitSample(samples[i] * gain, knee, ceiling);
  }
  return gain;
}
