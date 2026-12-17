import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Eraser, PenTool } from 'lucide-react';
import { useI18n } from '../../store/I18nContext';

interface Point {
  x: number;
  y: number;
}

const LOGICAL_WIDTH = 420;
const LOGICAL_HEIGHT = 150;

function encodeSvgDataUrl(strokes: Point[][]): string | null {
  const valid = strokes.filter((s) => s.length >= 2);
  if (valid.length === 0) return null;

  const paths = valid.map((pts) => {
    const r = (n: number) => Math.round(n * 10) / 10;
    if (pts.length === 2) {
      return `<path d="M${r(pts[0].x)} ${r(pts[0].y)} L${r(pts[1].x)} ${r(pts[1].y)}"/>`;
    }
    let d = `M${r(pts[0].x)} ${r(pts[0].y)}`;
    for (let i = 1; i < pts.length - 1; i += 1) {
      const midX = r((pts[i].x + pts[i + 1].x) / 2);
      const midY = r((pts[i].y + pts[i + 1].y) / 2);
      d += ` Q${r(pts[i].x)} ${r(pts[i].y)} ${midX} ${midY}`;
    }
    const last = pts[pts.length - 1];
    d += ` L${r(last.x)} ${r(last.y)}`;
    return `<path d="${d}"/>`;
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGICAL_WIDTH} ${LOGICAL_HEIGHT}" width="${LOGICAL_WIDTH}" height="${LOGICAL_HEIGHT}" fill="none" stroke="#0f172a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</svg>`;
  const bytes = new TextEncoder().encode(svg);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return `data:image/svg+xml;base64,${btoa(bin)}`;
}

function drawStrokesOnCanvas(canvas: HTMLCanvasElement, strokes: Point[][]): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const targetW = Math.max(1, Math.round(rect.width * dpr));
  const targetH = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.save();
  ctx.scale(targetW / LOGICAL_WIDTH, targetH / LOGICAL_HEIGHT);
  ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const pts of strokes) {
    if (pts.length === 0) continue;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    if (pts.length === 1) {
      ctx.lineTo(pts[0].x + 0.4, pts[0].y + 0.4);
    } else if (pts.length === 2) {
      ctx.lineTo(pts[1].x, pts[1].y);
    } else {
      for (let i = 1; i < pts.length - 1; i += 1) {
        const midX = (pts[i].x + pts[i + 1].x) / 2;
        const midY = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

interface SignaturePadCanvasProps {
  value: string | null;
  onChange: (dataUrl: string | null) => void;
  disabled?: boolean;
  heightClass?: string;
  label?: string;
}

export const SignaturePadCanvas: React.FC<SignaturePadCanvasProps> = ({
  value,
  onChange,
  disabled = false,
  heightClass = 'h-44 sm:h-48',
  label = 'Unterschrift Fahrschüler (Finger / Stift)',
}) => {
  const { tr } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Point[][]>([]);
  const activeStrokeRef = useRef<Point[] | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [hasStrokes, setHasStrokes] = useState(Boolean(value));

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawStrokesOnCanvas(canvas, strokesRef.current);
  }, []);

  useEffect(() => {
    if (value === null && strokesRef.current.length > 0) {
      strokesRef.current = [];
      activeStrokeRef.current = null;
      activePointerIdRef.current = null;
      setHasStrokes(false);
      redraw();
    } else if (value) {
      setHasStrokes(true);
    }
  }, [value, redraw]);

  useEffect(() => {
    redraw();
    const onResize = () => redraw();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [redraw]);

  const toLogicalPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(LOGICAL_WIDTH, ((e.clientX - rect.left) / Math.max(1, rect.width)) * LOGICAL_WIDTH));
    const y = Math.max(0, Math.min(LOGICAL_HEIGHT, ((e.clientY - rect.top) / Math.max(1, rect.height)) * LOGICAL_HEIGHT));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if unsupported
    }
    const pt = toLogicalPoint(e);
    const stroke: Point[] = [pt, { x: pt.x + 0.3, y: pt.y + 0.3 }];
    strokesRef.current = [...strokesRef.current, stroke];
    activeStrokeRef.current = stroke;
    activePointerIdRef.current = e.pointerId;
    setHasStrokes(true);
    redraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = toLogicalPoint(e);
    const last = activeStrokeRef.current[activeStrokeRef.current.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.2) {
      activeStrokeRef.current.push(pt);
      redraw();
    }
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    activeStrokeRef.current = null;
    const encoded = encodeSvgDataUrl(strokesRef.current);
    onChange(encoded);
  };

  const handleClear = () => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    activePointerIdRef.current = null;
    setHasStrokes(false);
    redraw();
    onChange(null);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          <PenTool className="h-3.5 w-3.5 text-teal-700" />
          <span>{label}</span>
        </span>
        <div className="flex items-center gap-2">
          {hasStrokes ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              <Check className="h-3 w-3" />
              {tr('Unterschrift erfasst')}</span>
          ) : (
            <span className="text-[11px] text-slate-400">{tr('Bitte im Feld unterschreiben')}</span>
          )}
          <button
            type="button"
            disabled={disabled || !hasStrokes}
            onClick={handleClear}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
          >
            <Eraser className="h-3.5 w-3.5" />
            <span>{tr('Löschen / Neu ansetzen')}</span>
          </button>
        </div>
      </div>

      <div
        className={`relative overflow-hidden rounded-2xl border-2 ${
          hasStrokes ? 'border-teal-500/70 bg-white' : 'border-dashed border-slate-300 bg-slate-50/70'
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 bottom-6 border-b border-dashed border-slate-300"
        />
        {!hasStrokes && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-medium text-slate-400">
            {tr('Hier mit Finger oder Eingabestift unterschreiben')}</div>
        )}
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={`relative z-10 block w-full touch-none select-none cursor-crosshair ${heightClass}`}
        />
      </div>
    </div>
  );
};
