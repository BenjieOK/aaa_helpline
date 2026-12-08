/**
 * Mood faces: one smiley for each of the eight steps of the mood scale, drawn
 * in SVG so they look the same on every device and use the scale's colours.
 *
 *   MoodFace       a face for any point on the scale (lists, week strip, insights)
 *   FloatingFaces  the start screen's faces, drifting and gently bumping around
 *                  the top of the page. Happy and Excited are the biggest; the
 *                  sad side gets smaller toward Depressed. Tapping one starts a
 *                  check-in at that level.
 */
import { useId, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { levelIndex, levelValue, MOOD_LEVELS, moodTint } from '../shared/mood';

const INK_DARK = '#251a35';
const INK_LIGHT = '#f2f0ff';
const BLUSH = '#ff6f9c';

/** A five-point star centred on (cx, cy), for Excited's eyes. */
function star(cx: number, cy: number, outer: number, inner: number): string {
  const points: string[] = [];
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 ? inner : outer;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    points.push(`${(cx + radius * Math.cos(angle)).toFixed(1)},${(cy + radius * Math.sin(angle)).toFixed(1)}`);
  }
  return points.join(' ');
}

/** The eyes, brows and mouth for one step (0 = Depressed … 7 = Excited). */
function Features({ step, ink }: { step: number; ink: string }) {
  const line = { fill: 'none', stroke: ink, strokeWidth: 5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const openEyes = (
    <>
      <ellipse cx="36" cy="43" rx="5" ry="6.5" fill={ink} />
      <ellipse cx="64" cy="43" rx="5" ry="6.5" fill={ink} />
    </>
  );
  const blush = (
    <>
      <ellipse cx="25" cy="58" rx="7" ry="4.5" fill={BLUSH} opacity=".38" />
      <ellipse cx="75" cy="58" rx="7" ry="4.5" fill={BLUSH} opacity=".38" />
    </>
  );
  switch (step) {
    case 0: // Depressed: downcast closed eyes, heavy brows, deep frown, a tear
      return (
        <>
          <path d="M27 30 L42 25 M58 25 L73 30" {...line} strokeWidth={4} />
          <path d="M29 44 Q35 49 41 44 M59 44 Q65 49 71 44" {...line} />
          <path d="M35 73 Q50 60 65 73" {...line} />
          <path d="M33 52 Q28 60 33 63 Q38 60 33 52 Z" fill="#9fd8ff" />
        </>
      );
    case 1: // Sad
      return (
        <>
          <path d="M27 33 L41 28 M59 28 L73 33" {...line} strokeWidth={4} />
          {openEyes}
          <path d="M36 70 Q50 60 64 70" {...line} />
        </>
      );
    case 2: // A little sad
      return (
        <>
          {openEyes}
          <path d="M38 68 Q50 63 62 68" {...line} />
        </>
      );
    case 3: // Okay
      return (
        <>
          {openEyes}
          <path d="M39 66 L61 66" {...line} />
        </>
      );
    case 4: // A little happy
      return (
        <>
          {openEyes}
          <path d="M37 63 Q50 71 63 63" {...line} />
        </>
      );
    case 5: // Happy
      return (
        <>
          {blush}
          {openEyes}
          <path d="M32 60 Q50 79 68 60" {...line} />
        </>
      );
    case 6: // Very happy: smiling eyes, open smile
      return (
        <>
          {blush}
          <path d="M29 46 Q35 37 41 46 M59 46 Q65 37 71 46" {...line} />
          <path d="M31 58 Q50 86 69 58 Z" fill={ink} stroke={ink} strokeWidth={3} strokeLinejoin="round" />
          <path d="M41 72 Q50 66 59 72 Q50 79 41 72 Z" fill="#ff7b9c" />
        </>
      );
    default: // Excited: star eyes, big grin
      return (
        <>
          {blush}
          <polygon points={star(35, 42, 10, 4.4)} fill={ink} />
          <polygon points={star(65, 42, 10, 4.4)} fill={ink} />
          <path d="M27 56 H73 Q73 86 50 86 Q27 86 27 56 Z" fill={ink} stroke={ink} strokeWidth={2} strokeLinejoin="round" />
          <path d="M38 76 Q50 68 62 76 Q50 84 38 76 Z" fill="#ff7b9c" />
          <path d="M31 57 H69 V62 Q50 64 31 62 Z" fill="#ffffff" opacity=".9" />
        </>
      );
  }
}

/** A smiley for a point on the scale, in that point's colours. */
export function MoodFace({ value, size = 34, className = '' }: { value: number; size?: number; className?: string }) {
  const id = `face-${useId().replace(/[^\w-]/g, '')}`;
  const step = levelIndex(value);
  const tint = moodTint(value);
  const ink = step <= 1 ? INK_LIGHT : INK_DARK;
  return (
    <svg
      className={`mood-face ${className}`}
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      style={{ '--tint-a': tint.a } as CSSProperties}
    >
      <defs>
        <radialGradient id={id} cx="38%" cy="32%" r="72%">
          <stop offset="0%" stopColor={tint.a} />
          <stop offset="100%" stopColor={tint.b} />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="47" fill={`url(#${id})`} />
      <ellipse cx="34" cy="20" rx="17" ry="9" fill="#ffffff" opacity=".28" transform="rotate(-18 34 20)" />
      <circle cx="50" cy="50" r="46.5" fill="none" stroke="#ffffff" strokeOpacity=".22" />
      <Features step={step} ink={ink} />
    </svg>
  );
}

// ── Floating faces on the start screen ────────────────────────────────────────

/** Sizes at a 420px-wide stage, Depressed … Excited. Happy and Excited are the two big ones; the sad side shrinks toward Depressed. */
const SIZES = [34, 38, 42, 48, 54, 84, 64, 92];
/** Where each face starts, as fractions of the stage. */
const START = [
  [0.72, 0.84], [0.1, 0.24], [0.9, 0.2], [0.5, 0.84], [0.12, 0.7], [0.87, 0.64], [0.32, 0.44], [0.63, 0.38],
];
const SPEED = 16; // px per second

type Body = { x: number; y: number; vx: number; vy: number; r: number; spin: number };

export function FloatingFaces({ onPick, label }: { onPick: (value: number) => void; label: (index: number) => string }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const faceRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 0;
    let height = 0;
    let bodies: Body[] = [];
    /** The face under the pointer or finger stands still, so it's easy to tap. */
    let held = -1;

    const layout = () => {
      const nextWidth = stage.clientWidth;
      const nextHeight = stage.clientHeight;
      if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return;
      const scale = Math.min(1.15, Math.max(0.72, nextWidth / 420));
      if (!bodies.length) {
        bodies = SIZES.map((size, i) => {
          const angle = (i * 2.4) % (Math.PI * 2);
          return {
            x: START[i][0] * nextWidth, y: START[i][1] * nextHeight,
            vx: Math.cos(angle) * SPEED, vy: Math.sin(angle) * SPEED, r: (size * scale) / 2, spin: i * 1.7,
          };
        });
      } else {
        bodies.forEach((body, i) => {
          body.r = (SIZES[i] * scale) / 2;
          body.x *= nextWidth / width;
          body.y *= nextHeight / height;
        });
      }
      width = nextWidth;
      height = nextHeight;
      bodies.forEach((body, i) => {
        const el = faceRefs.current[i];
        if (el) { el.style.width = `${body.r * 2}px`; el.style.height = `${body.r * 2}px`; }
      });
    };

    const draw = (time: number) => {
      bodies.forEach((body, i) => {
        const el = faceRefs.current[i];
        const tilt = reduceMotion ? 0 : Math.sin(time / 1600 + body.spin) * 7;
        if (el) el.style.transform = `translate(${body.x - body.r}px, ${body.y - body.r}px) rotate(${tilt.toFixed(2)}deg)`;
      });
    };

    const step = (dt: number) => {
      bodies.forEach((body, i) => {
        if (i === held) return;
        // Ease back to a calm cruising speed.
        const speed = Math.hypot(body.vx, body.vy) || 1;
        const target = SPEED + (1 - body.r / 45) * 6;
        const k = 1 + (target / speed - 1) * Math.min(1, dt * 1.5);
        body.vx *= k;
        body.vy *= k;
        body.x += body.vx * dt;
        body.y += body.vy * dt;
        // Bounce off the edges of the stage.
        if (body.x < body.r) { body.x = body.r; body.vx = Math.abs(body.vx); }
        if (body.x > width - body.r) { body.x = width - body.r; body.vx = -Math.abs(body.vx); }
        if (body.y < body.r) { body.y = body.r; body.vy = Math.abs(body.vy); }
        if (body.y > height - body.r) { body.y = height - body.r; body.vy = -Math.abs(body.vy); }
      });
      // Faces bump softly off each other (bigger faces push harder).
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i];
          const b = bodies[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distance = Math.hypot(dx, dy) || 0.01;
          const overlap = a.r + b.r + 4 - distance;
          if (overlap <= 0) continue;
          const nx = dx / distance;
          const ny = dy / distance;
          // A held face doesn't get pushed: it acts as if it were very heavy.
          const ma = i === held ? 1e9 : a.r * a.r;
          const mb = j === held ? 1e9 : b.r * b.r;
          a.x -= nx * overlap * (mb / (ma + mb));
          a.y -= ny * overlap * (mb / (ma + mb));
          b.x += nx * overlap * (ma / (ma + mb));
          b.y += ny * overlap * (ma / (ma + mb));
          const relative = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
          if (relative > 0) {
            const impulse = (2 * relative) / (ma + mb);
            a.vx -= impulse * mb * nx; a.vy -= impulse * mb * ny;
            b.vx += impulse * ma * nx; b.vy += impulse * ma * ny;
          }
        }
      }
    };

    layout();
    draw(0);
    const resize = new ResizeObserver(() => { layout(); draw(performance.now()); });
    resize.observe(stage);

    let frame = 0;
    let last = performance.now();
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (time - last) / 1000);
      last = time;
      // Skip work while the tab or the Mood page is hidden.
      if (document.hidden || !stage.offsetParent || !width) return;
      step(dt);
      draw(time);
    };
    if (!reduceMotion) frame = requestAnimationFrame(loop);

    const hold = (event: Event) => {
      const face = (event.target as Element | null)?.closest?.('.face-bubble');
      held = face ? faceRefs.current.indexOf(face as HTMLButtonElement) : -1;
    };
    const release = () => { held = -1; };
    stage.addEventListener('pointerover', hold);
    stage.addEventListener('pointerdown', hold);
    stage.addEventListener('focusin', hold);
    stage.addEventListener('pointerleave', release);
    stage.addEventListener('focusout', release);

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      stage.removeEventListener('pointerover', hold);
      stage.removeEventListener('pointerdown', hold);
      stage.removeEventListener('focusin', hold);
      stage.removeEventListener('pointerleave', release);
      stage.removeEventListener('focusout', release);
    };
  }, []);

  return (
    <div className="face-stage" ref={stageRef} role="group" aria-label="Tap the face closest to how you feel">
      {MOOD_LEVELS.map((level, i) => (
        <button
          key={level.label}
          ref={(el) => { faceRefs.current[i] = el; }}
          type="button"
          className="face-bubble"
          style={{ width: SIZES[i], height: SIZES[i] }}
          onClick={() => onPick(levelValue(i))}
          aria-label={label(i)}
          title={level.label}
        >
          <MoodFace value={levelValue(i)} size={100} />
        </button>
      ))}
    </div>
  );
}
