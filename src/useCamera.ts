/**
 * useCamera: the camera preview, frame capture for Ayuda, and on-device
 * expression reading (see expression.ts). The camera is off until the person
 * turns it on, and it is turned off when a session ends.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ExpressionTracker, loadFaceLandmarker, scoreBlendshapes, type Expression } from './expression';

const ANALYSE_EVERY_MS = 160;

/** Camera state and actions. `captureFrame` is what useLiveCall sends to Ayuda once a second. */
export function useCamera() {
  const [on, setOn] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [expression, setExpression] = useState<Expression | null>(null);
  const [faceVisible, setFaceVisible] = useState(false);
  const [readerReady, setReaderReady] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const trackerRef = useRef(new ExpressionTracker());

  const attachVideo = useCallback((video: HTMLVideoElement | null) => {
    videoRef.current = video;
    if (video && streamRef.current && video.srcObject !== streamRef.current) {
      video.srcObject = streamRef.current;
      void video.play().catch(() => undefined);
    }
  }, []);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setOn(false);
    setExpression(null);
    setFaceVisible(false);
  }, []);

  const start = useCallback(async () => {
    setError('');
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      streamRef.current = stream;
      trackerRef.current = new ExpressionTracker();
      setOn(true);
      if (videoRef.current) attachVideo(videoRef.current);
    } catch (startError) {
      const name = startError instanceof DOMException ? startError.name : '';
      setError(name === 'NotAllowedError'
        ? 'Camera access was blocked. Allow it in your browser settings to turn video on.'
        : name === 'NotFoundError' ? 'No camera was found.' : 'The camera could not start.');
    } finally {
      setStarting(false);
    }
  }, [attachVideo]);

  const toggle = useCallback(() => (streamRef.current ? stop() : void start()), [start, stop]);

  // Expression reading runs only while the camera is on.
  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    let timer = 0;
    let lastTime = -1;

    void loadFaceLandmarker().then((landmarker) => {
      if (cancelled) return;
      setReaderReady(true);
      const loop = () => {
        if (cancelled) return;
        const video = videoRef.current;
        if (video && video.readyState >= 2 && video.currentTime !== lastTime) {
          lastTime = video.currentTime;
          try {
            const result = landmarker.detectForVideo(video, performance.now());
            const shapes = result.faceBlendshapes?.[0]?.categories;
            setFaceVisible(Boolean(shapes));
            if (shapes) setExpression(trackerRef.current.update(scoreBlendshapes(shapes)));
          } catch { /* skip a bad frame */ }
        }
        timer = window.setTimeout(loop, ANALYSE_EVERY_MS);
      };
      loop();
    }).catch(() => {
      if (!cancelled) setError('Expression reading could not load. Video still works.');
    });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [on]);

  useEffect(() => () => streamRef.current?.getTracks().forEach((track) => track.stop()), []);

  /** A small JPEG of the current frame, base64 without the data: prefix. */
  const captureFrame = useCallback((): string | null => {
    const video = videoRef.current;
    if (!streamRef.current || !video || video.readyState < 2 || !video.videoWidth) return null;
    const canvas = canvasRef.current ?? (canvasRef.current = document.createElement('canvas'));
    const width = 448;
    canvas.width = width;
    canvas.height = Math.round((video.videoHeight / video.videoWidth) * width);
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.65).split(',')[1] ?? null;
  }, []);

  return {
    on, starting, error, expression, faceVisible, readerReady,
    toggle, stop, attachVideo, captureFrame,
    expressionSummary: () => trackerRef.current.summary(),
    clearError: () => setError(''),
  };
}
