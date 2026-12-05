// On-device facial expression estimate (MediaPipe Face Landmarker blendshapes).
// Frames are analysed in the browser; nothing from this module is uploaded.
// This reads expressions, not feelings: show it as a gentle cue, never a verdict.

import type { FaceLandmarker } from '@mediapipe/tasks-vision';

export type Expression = 'calm' | 'smiling' | 'low' | 'tense' | 'surprised';

export const EXPRESSIONS: Record<Expression, { label: string; icon: string }> = {
  calm: { label: 'Calm', icon: 'self_improvement' },
  smiling: { label: 'Smiling', icon: 'sentiment_satisfied' },
  low: { label: 'Low', icon: 'sentiment_dissatisfied' },
  tense: { label: 'Tense', icon: 'sentiment_stressed' },
  surprised: { label: 'Surprised', icon: 'sentiment_excited' },
};

const VERSION = '1.3.0';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

let loading: Promise<FaceLandmarker> | null = null;

export function loadFaceLandmarker(): Promise<FaceLandmarker> {
  loading ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    const create = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
    });
    try {
      return await create('GPU');
    } catch {
      return create('CPU');
    }
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

type Scores = Record<Expression, number>;

/** Turns the 52 blendshape weights into rough expression scores. */
export function scoreBlendshapes(shapes: { categoryName: string; score: number }[]): Scores {
  const s = (name: string) => shapes.find((shape) => shape.categoryName === name)?.score ?? 0;
  const pair = (base: string) => (s(`${base}Left`) + s(`${base}Right`)) / 2;

  const smile = pair('mouthSmile');
  const frown = pair('mouthFrown');
  const browDown = pair('browDown');
  const browUpInner = s('browInnerUp');
  const browUpOuter = pair('browOuterUp');
  const eyeWide = pair('eyeWide');
  const press = pair('mouthPress');
  const sneer = pair('noseSneer');

  return {
    calm: 0.22,
    smiling: smile * 1.1,
    low: Math.max(0, frown * 0.9 + browUpInner * 0.45 - smile * 0.6),
    tense: Math.max(0, browDown * 0.8 + press * 0.45 + sneer * 0.4 - smile * 0.4),
    // Jaw opening is ignored here because people open their mouths to talk.
    surprised: Math.max(0, eyeWide * 0.7 + browUpOuter * 0.5 - browDown * 0.3),
  };
}

export class ExpressionTracker {
  private smoothed: Scores = { calm: 0.22, smiling: 0, low: 0, tense: 0, surprised: 0 };
  private totals: Record<Expression, number> = { calm: 0, smiling: 0, low: 0, tense: 0, surprised: 0 };
  current: Expression = 'calm';

  update(scores: Scores): Expression {
    for (const key of Object.keys(scores) as Expression[]) {
      this.smoothed[key] += (scores[key] - this.smoothed[key]) * 0.18;
    }
    const [best] = (Object.entries(this.smoothed) as [Expression, number][]).sort((a, b) => b[1] - a[1]);
    // Only change the label when the new expression clearly leads, so it doesn't flicker.
    if (best[0] !== this.current && best[1] > this.smoothed[this.current] + 0.05) this.current = best[0];
    this.totals[this.current] += 1;
    return this.current;
  }

  /** Share of time spent in each expression so far, 0–1. */
  summary(): Record<Expression, number> {
    const total = Object.values(this.totals).reduce((a, b) => a + b, 0) || 1;
    return Object.fromEntries(Object.entries(this.totals).map(([k, v]) => [k, v / total])) as Record<Expression, number>;
  }
}
