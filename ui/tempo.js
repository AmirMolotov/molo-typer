"use strict";

// Periodicity in the onset envelope gives a global tempo estimate.
function estimateTempo(samples, sampleRate) {
  const hop = Math.round(sampleRate / 100);
  const framesPerSecond = sampleRate / hop;
  const frameCount = Math.floor(samples.length / hop);
  if (frameCount < framesPerSecond * 4) return null;

  const onset = new Float32Array(frameCount);
  const bassSmoothing = 1 - Math.exp(-2 * Math.PI * 180 / sampleRate);
  const midSmoothing = 1 - Math.exp(-2 * Math.PI * 2200 / sampleRate);
  const previous = [0, 0, 0];
  let bass = 0;
  let lowMid = 0;
  let peaks = 0;
  let mean = 0;
  for (let frame = 0; frame < frameCount; frame++) {
    let low = 0;
    let mid = 0;
    let high = 0;
    for (let i = frame * hop; i < (frame + 1) * hop; i++) {
      const sample = samples[i];
      bass += bassSmoothing * (sample - bass);
      lowMid += midSmoothing * (sample - lowMid);
      low += bass * bass;
      mid += (lowMid - bass) ** 2;
      high += (sample - lowMid) ** 2;
    }
    const energies = [low, mid, high];
    let rise = 0;
    for (let band = 0; band < energies.length; band++) {
      const level = Math.log1p(24 * Math.sqrt(energies[band] / hop));
      rise += Math.max(0, level - previous[band]) * (band === 0 ? 1.5 : 1);
      previous[band] = level;
    }
    if (frame === 0) continue;
    onset[frame] = rise;
    mean += rise;
    if (rise > .12) peaks++;
  }
  if (peaks < 5) return null;
  mean /= frameCount;

  const shortest = Math.round(framesPerSecond * 60 / 210);
  const longest = Math.round(framesPerSecond * 60 / 45);
  const similarity = new Float32Array(longest + 2);
  let bestLag = 0;
  let bestScore = 0;
  for (let lag = shortest - 1; lag <= longest + 1; lag++) {
    let left = 0;
    let right = 0;
    let product = 0;
    for (let frame = lag; frame < frameCount; frame++) {
      const first = onset[frame] - mean;
      const second = onset[frame - lag] - mean;
      product += first * second;
      left += first * first;
      right += second * second;
    }
    similarity[lag] = product / (Math.sqrt(left * right) || 1);
  }
  for (let lag = shortest; lag <= longest; lag++) {
    const strength = similarity[lag];
    if (strength < similarity[lag - 1] || strength < similarity[lag + 1]) continue;
    const bpm = 60 * framesPerSecond / lag;
    const score = strength / (1 + .45 * Math.log2(bpm / 120) ** 2);
    if (score > bestScore) {
      bestLag = lag;
      bestScore = score;
    }
  }
  if (!bestLag || similarity[bestLag] < .22) return null;
  // Prefer an equally clear shorter beat over its half-time repetition.
  for (const multiple of [3, 2]) {
    const shorter = Math.round(bestLag / multiple);
    if (shorter < shortest) continue;
    const candidates = [shorter - 1, shorter, shorter + 1].filter((lag) => lag >= shortest);
    const beat = candidates.reduce((first, second) => similarity[first] > similarity[second] ? first : second);
    if (similarity[beat] >= similarity[bestLag] * .86) {
      bestLag = beat;
      break;
    }
  }
  const early = similarity[bestLag - 1];
  const center = similarity[bestLag];
  const late = similarity[bestLag + 1];
  const curvature = early - 2 * center + late;
  const correction = curvature ? .5 * (early - late) / curvature : 0;
  return Math.round(60 * framesPerSecond / (bestLag + correction));
}

self.onmessage = ({ data: { samples, sampleRate } }) => {
  self.postMessage(estimateTempo(samples, sampleRate));
};
