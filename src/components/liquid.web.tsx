import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { liquid as l, type LiquidLayer } from '@/constants/theme';
import css from './liquid.module.css';

export function LiquidScene({ children }: { children: ReactNode }) {
  return <>
    <DotField />
    {children}
  </>;
}

// Only redraw the two small patches around the old and new cursor positions.
const spacing = 17;
const reach = 92;
type Point = { x: number; y: number };

function DotField({ panel = false }: { panel?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    const host = panel ? canvas?.parentElement?.parentElement : canvas?.parentElement;
    if (!canvas || !context || !host || !window.ResizeObserver) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0, height = 0, frame = 0;
    let cursor: Point | undefined;
    let previous: Point | undefined;

    function paint(ctx: CanvasRenderingContext2D, patch?: Point, focus?: Point) {
      const margin = reach + spacing;
      const left = patch ? patch.x - margin : 0;
      const top = patch ? patch.y - margin : 0;
      const right = patch ? patch.x + margin : width;
      const bottom = patch ? patch.y + margin : height;
      // Clip halfway between grid points so unchanged dots never get drawn twice.
      const originX = (width / 2) % spacing;
      const firstX = originX + spacing * Math.ceil((left - originX) / spacing);
      const firstY = spacing * (Math.floor(top / spacing) + 0.5);
      ctx.clearRect(firstX - spacing / 2, firstY - spacing / 2,
        spacing * Math.ceil((right - firstX) / spacing), spacing * Math.ceil((bottom - firstY) / spacing));
      ctx.beginPath();
      for (let y = firstY; y < bottom; y += spacing) {
        for (let x = firstX; x < right; x += spacing) {
          const dx = focus ? x - focus.x : 0;
          const dy = focus ? y - focus.y : 0;
          const falloff = focus ? Math.max(0, 1 - (dx * dx + dy * dy) / (reach * reach)) ** 3 : 0;
          const cx = x + dx * 0.38 * falloff;
          const cy = y + dy * 0.38 * falloff;
          const radius = (panel ? 0.75 : 0.8) * (1 + 0.65 * falloff);
          ctx.moveTo(cx + radius, cy);
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    }

    const resize = () => {
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context.scale(scale, scale);
      context.fillStyle = panel ? 'rgba(50,50,50,0.21)' : 'rgba(40,42,48,0.30)';
      paint(context);
      canvas.dataset.ready = 'true';
      previous = undefined;
    };
    const draw = () => {
      frame = 0;
      if (previous) paint(context, previous);
      if (cursor) {
        const rect = canvas.getBoundingClientRect();
        previous = { x: cursor.x - rect.left, y: cursor.y - rect.top };
        paint(context, previous, previous);
      } else previous = undefined;
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(draw); };
    const reset = () => { cursor = undefined; schedule(); };
    const move = (e: PointerEvent) => {
      if (motion.matches || e.pointerType === 'touch') return reset();
      cursor = { x: e.clientX, y: e.clientY };
      schedule();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', reset);
    host.addEventListener('pointercancel', reset);
    window.addEventListener('blur', reset);
    window.addEventListener('scroll', reset, true);
    motion.addEventListener('change', reset);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerleave', reset);
      host.removeEventListener('pointercancel', reset);
      window.removeEventListener('blur', reset);
      window.removeEventListener('scroll', reset, true);
      motion.removeEventListener('change', reset);
    };
  }, [panel]);
  return <canvas ref={ref} aria-hidden="true" className={panel ? css.panelDots : css.sky} />;
}

// Encode the normal of a rounded rectangle in red/green. The displacement
// decays to zero inside the rim, leaving the centre and foreground type intact.
// Keep a bounded cache so equally sized rows share the same displacement texture.
const maps = new Map<string, string>();
function rimMap(w: number, h: number, r: number) {
  const key = `${w}x${h}:${r}`;
  const cached = maps.get(key);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(w, h);
  const edge = Math.min(r, 16);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x + .5 - w / 2;
      const dy = y + .5 - h / 2;
      const nx = Math.sign(dx) * Math.max(0, Math.abs(dx) - w / 2 + r);
      const ny = Math.sign(dy) * Math.max(0, Math.abs(dy) - h / 2 + r);
      const length = Math.hypot(nx, ny);
      const depth = Math.max(0, r - length) / edge;
      const scale = depth >= 1 || !length ? 0 : -123 * (1 - depth) ** 2 / length;
      const p = (y * w + x) * 4;
      img.data[p] = 128 + nx * scale;
      img.data[p + 1] = 128 + ny * scale;
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL();
  if (url.length < 100000) {
    if (maps.size >= 32) maps.delete(maps.keys().next().value!);
    maps.set(key, url);
  }
  return url;
}

export function Lens({ layer = 'control' }: { layer?: LiquidLayer }) {
  const id = 'lens' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const ref = useRef<HTMLDivElement>(null);
  const { radius, tint, blur, displacement } = l.layers[layer];
  const [map, setMap] = useState<string>();
  useEffect(() => {
    const el = ref.current;
    if (!el || !window.ResizeObserver || !CSS.supports('backdrop-filter', 'url(#lens)') ||
      matchMedia('(prefers-reduced-transparency: reduce)').matches) return;
    const observer = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      if (w && h) setMap(rimMap(w, h, Math.min(radius, w / 2, h / 2)));
    });
    if (layer === 'row' && window.IntersectionObserver) {
      const visibility = new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting) observer.observe(el);
        else observer.unobserve(el);
      }, { rootMargin: '120px' });
      visibility.observe(el);
      return () => { visibility.disconnect(); observer.disconnect(); };
    }
    observer.observe(el);
    return () => observer.disconnect();
  }, [radius, layer]);
  useEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!host || !el) return;
    const hover = matchMedia('(any-hover: hover) and (any-pointer: fine) and (prefers-reduced-motion: no-preference)');
    let frame = 0;
    let x = 0, y = 0, shineX = 0, shineY = 0;
    const reflect = () => {
      const rect = host.getBoundingClientRect();
      const dx = x - shineX, dy = y - shineY;
      const settled = Math.abs(dx) + Math.abs(dy) < 0.5;
      shineX += settled ? dx : dx * 0.32;
      shineY += settled ? dy : dy * 0.32;
      el.style.setProperty('--shine', (shineX - rect.left) + 'px');
      el.style.setProperty('--shine-y', (shineY - rect.top) + 'px');
      el.dataset.lit = 'true';
      frame = settled ? 0 : requestAnimationFrame(reflect);
    };
    const reset = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      delete el.dataset.lit;
      el.style.removeProperty('--shine');
      el.style.removeProperty('--shine-y');
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || !hover.matches || host.matches(':disabled, [aria-disabled="true"]')) {
        if (frame || el.dataset.lit) reset();
        return;
      }
      x = event.clientX;
      y = event.clientY;
      if (!el.dataset.lit) { shineX = x; shineY = y; }
      if (!frame) frame = requestAnimationFrame(reflect);
    };
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', reset);
    host.addEventListener('pointercancel', reset);
    hover.addEventListener('change', reset);
    window.addEventListener('blur', reset);
    return () => {
      cancelAnimationFrame(frame);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerleave', reset);
      host.removeEventListener('pointercancel', reset);
      hover.removeEventListener('change', reset);
      window.removeEventListener('blur', reset);
    };
  }, []);
  const filter = `blur(${blur}px) saturate(95%)`;
  return <div ref={ref} className={css.lens} data-material={layer} aria-hidden="true" style={{
    borderRadius: radius, backgroundColor: tint, WebkitBackdropFilter: filter,
    backdropFilter: map ? filter + ' url(#' + id + ')' : filter,
  }}>
    {layer === 'balance' && <DotField panel />}
    {map && <svg width="0" height="0" style={{ position: 'absolute' }}>
      <defs>
        <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage href={map} preserveAspectRatio="none" result="normals" />
          <feDisplacementMap in="SourceGraphic" in2="normals" scale={displacement}
            xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>}
  </div>;
}
