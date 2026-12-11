/**
 * The floating particle sphere (three.js).
 *
 * About 9,000 points on a sphere are displaced in a vertex shader by simplex
 * noise: a slow "breath" at rest, plus ripples that grow with the current
 * loudness (the person's mic, or Ayuda's voice while she speaks). Colour and
 * opacity ease between modes: idle, connecting, listening, speaking.
 * The mood check-in passes a `tint` instead: its colours replace the mode's,
 * and its energy slows and shrinks the sphere toward the sad end of the scale.
 * Falls back to a CSS orb if WebGL is unavailable, and calms down for
 * prefers-reduced-motion.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import * as THREE from 'three';

export type OrbMode = 'idle' | 'connecting' | 'listening' | 'speaking';

type Props = {
  mode: OrbMode;
  dark: boolean;
  /** Called every frame; returns current loudness 0–1 (mic or voice). */
  getLevel: () => number;
  /** Mood colours: overrides the mode palette. Energy ~0.25 (very low) to ~1.3 (lively). */
  tint?: { a: string; b: string; energy: number };
  /** Extra class for sizing, e.g. a smaller sphere. */
  className?: string;
};

const POINTS = 9000;

// Ashima/stegu 3D simplex noise (MIT).
const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+10.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uVolume;
uniform float uCalm;
uniform float uSize;
uniform float uEnergy;
attribute float aSeed;
varying float vAlpha;
varying float vMix;
${NOISE}
void main() {
  vec3 n = normalize(position);
  // A slow, steady "breath": about one cycle every seven seconds.
  float breathe = sin(uTime * 0.9) * 0.035 * uCalm;
  float drift = snoise(n * 1.4 + uTime * 0.18) * 0.09 * (0.45 + 0.55 * uEnergy);
  // Voice makes the surface ripple, more strongly the louder it is.
  float ripple = snoise(n * 2.6 - uTime * 1.6) * uVolume * 0.55;
  vec3 p = n * (1.0 + breathe + drift + ripple);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.55 + aSeed * 0.9) * (1.0 + uVolume * 0.7) / -mv.z;
  float facing = normalize(normalMatrix * n).z;
  vAlpha = 0.18 + 0.82 * smoothstep(-0.7, 1.0, facing);
  vMix = clamp(0.5 + drift * 3.5 + ripple * 1.6, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uOpacity;
varying float vAlpha;
varying float vMix;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.05, d);
  gl_FragColor = vec4(mix(uColorA, uColorB, vMix), a * vAlpha * uOpacity);
}`;

// [inner colour, outer colour, opacity] per mode, for each theme.
const PALETTE: Record<'dark' | 'light', Record<OrbMode, [string, string, number]>> = {
  dark: {
    idle: ['#5b3f78', '#3f6fa8', 0.55],
    connecting: ['#8a63b8', '#5a8fc8', 0.75],
    listening: ['#b48ae0', '#6cc9c0', 0.95],
    speaking: ['#f0a6d8', '#a98cf0', 1],
  },
  light: {
    idle: ['#9c7bb8', '#7d9cc8', 0.6],
    connecting: ['#7b4f9c', '#4f78b0', 0.8],
    listening: ['#6a3c8c', '#2f8f87', 0.95],
    speaking: ['#9a2f7a', '#5a3fb0', 1],
  },
};

/** Evenly spread points on a unit sphere (golden-angle spiral), each with a random size seed. */
function fibonacciSphere(count: number): { positions: Float32Array; seeds: Float32Array } {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const theta = golden * i;
    positions.set([Math.cos(theta) * r, y, Math.sin(theta) * r], i * 3);
    seeds[i] = Math.random();
  }
  return { positions, seeds };
}

/** Renders the sphere into a canvas and animates it every frame until unmounted. */
export function Orb({ mode, dark, getLevel, tint, className = '' }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);
  const darkRef = useRef(dark);
  const levelRef = useRef(getLevel);
  const tintRef = useRef(tint);
  const [webglFailed, setWebglFailed] = useState(false);

  modeRef.current = mode;
  darkRef.current = dark;
  levelRef.current = getLevel;
  tintRef.current = tint;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      setWebglFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.setAttribute('aria-hidden', 'true');
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.z = 4.6;

    const { positions, seeds } = fibonacciSphere(POINTS);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    const start = PALETTE[darkRef.current ? 'dark' : 'light'][modeRef.current];
    const uniforms = {
      uTime: { value: 0 },
      uVolume: { value: 0 },
      uCalm: { value: 1 },
      uSize: { value: 22 * renderer.getPixelRatio() },
      uEnergy: { value: tintRef.current?.energy ?? 1 },
      uColorA: { value: new THREE.Color(start[0]) },
      uColorB: { value: new THREE.Color(start[1]) },
      uOpacity: { value: start[2] },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.rotation.x = 0.35;
    scene.add(points);

    const resize = () => {
      const { width, height } = host.getBoundingClientRect();
      renderer.setSize(width, height, false);
      // Smaller spheres get smaller points, or they pile up into a solid blob
      // (white under additive blending in dark mode). 400px and up keep full size.
      uniforms.uSize.value = 22 * renderer.getPixelRatio() * Math.min(1, Math.max(0.45, Math.sqrt(width / 400)));
      camera.aspect = width / Math.max(height, 1);
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const targetA = new THREE.Color();
    const targetB = new THREE.Color();
    const clock = new THREE.Clock();
    let volume = 0;
    let frame = 0;

    const tick = () => {
      frame = requestAnimationFrame(tick);
      // Hidden (e.g. the other home tab is open): skip drawing until it is shown again.
      if (!host.clientWidth) return;
      const delta = Math.min(clock.getDelta(), 0.05);
      const calm = reducedMotion.matches ? 0.35 : 1;
      const theme = darkRef.current ? 'dark' : 'light';
      const mood = tintRef.current;
      const [a, b, opacity] = mood
        ? [mood.a, mood.b, 0.62 + 0.38 * Math.min(1, mood.energy)]
        : PALETTE[theme][modeRef.current];
      const energy = mood?.energy ?? 1;

      // Rise quickly with the voice, settle slowly: feels responsive but soft.
      const target = Math.min(1, levelRef.current()) * calm;
      volume += (target - volume) * (target > volume ? 0.25 : 0.06);

      uniforms.uEnergy.value += (energy - uniforms.uEnergy.value) * 0.05;
      const liveliness = uniforms.uEnergy.value;
      uniforms.uTime.value += delta * calm * (mood ? 0.35 + 0.65 * liveliness : 1);
      uniforms.uVolume.value = volume;
      uniforms.uCalm.value = calm;
      // Light theme draws with normal blending, so mood colours are deepened a little to stay visible.
      targetA.set(a);
      targetB.set(b);
      if (mood && theme === 'light') {
        targetA.multiplyScalar(0.82);
        targetB.multiplyScalar(0.82);
      }
      uniforms.uColorA.value.lerp(targetA, mood ? 0.08 : 0.04);
      uniforms.uColorB.value.lerp(targetB, mood ? 0.08 : 0.04);
      uniforms.uOpacity.value += (opacity - uniforms.uOpacity.value) * 0.05;
      material.blending = theme === 'dark' ? THREE.AdditiveBlending : THREE.NormalBlending;

      points.rotation.y += delta * (0.06 + volume * 0.25) * calm * (mood ? 0.4 + 0.6 * liveliness : 1);
      // In the mood check-in the sphere draws in a little at the sad end of the scale.
      points.scale.setScalar(mood ? 0.86 + 0.14 * Math.min(1, liveliness) : 1);
      // A gentle float up and down.
      points.position.y = Math.sin(uniforms.uTime.value * 0.6) * 0.06;

      glowRef.current?.style.setProperty('--orb-level', volume.toFixed(3));
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <div
      className={`orb orb-${mode} ${tint ? 'is-tinted' : ''} ${className}`}
      ref={glowRef}
      style={tint ? { '--tint-a': tint.a, '--tint-b': tint.b } as CSSProperties : undefined}
    >
      <div className="orb-glow" aria-hidden="true" />
      {webglFailed ? <div className="orb-fallback" aria-hidden="true" /> : <div className="orb-canvas" ref={hostRef} />}
    </div>
  );
}
