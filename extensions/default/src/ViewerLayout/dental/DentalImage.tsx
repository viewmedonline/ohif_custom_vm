import React, { useEffect, useRef, useState } from 'react';
import type { DentalRaster } from './geometry';

export default function DentalImage({ title, raster, width, level, spacing, children, onPoint, onDrag,
  onRelease, testId }: {
  title: string; raster?: DentalRaster; width: number; level: number; spacing: [number, number];
  children?: React.ReactNode; onPoint?: (p: [number, number]) => void;
  onDrag?: (p: [number, number]) => void; onRelease?: () => void; testId: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const down = useRef(false);
  useEffect(() => {
    const element = area.current;
    const fit = () => {
      if (!raster) return;
      const ratio = raster.width * spacing[0] / (raster.height * spacing[1]);
      const height = Math.min(element.clientHeight - 4, (element.clientWidth - 4) / ratio);
      setSize({ width: Math.max(1, height * ratio), height: Math.max(1, height) });
    };
    const observer = new ResizeObserver(fit); observer.observe(element); fit();
    return () => observer.disconnect();
  }, [raster, spacing[0], spacing[1]]);
  useEffect(() => {
    if (!raster || !canvas.current) return;
    const ctx = canvas.current.getContext('2d');
    const image = ctx.createImageData(raster.width, raster.height);
    for (let i = 0; i < raster.pixels.length; i++) {
      const value = raster.pixels[i];
      const gray = Number.isFinite(value) ? Math.max(0, Math.min(255, (value - level + width / 2) * 255 / width)) : 0;
      image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = gray;
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }, [raster, width, level]);
  const point = (e: React.PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - rect.left) / rect.width * (raster.width - 1),
      (e.clientY - rect.top) / rect.height * (raster.height - 1)] as [number, number];
  };
  return <div className="dental-pane" data-cy={testId}>
    <h3>{title}</h3>
    <div ref={area} className="dental-image-area">
      {raster ? <div className="dental-image-frame" style={{
        width: size.width, height: size.height,
      }}
        onPointerDown={e => { down.current = true; e.currentTarget.setPointerCapture(e.pointerId); onPoint?.(point(e)); }}
        onPointerMove={e => { if (down.current) onDrag?.(point(e)); }}
        onPointerUp={() => { down.current = false; onRelease?.(); }}
        onPointerCancel={() => { down.current = false; onRelease?.(); }}
      >
        <canvas ref={canvas} width={raster.width} height={raster.height} />
        <svg viewBox={`0 0 ${raster.width - 1} ${raster.height - 1}`} preserveAspectRatio="none">{children}</svg>
      </div> : <p className="dental-hint">Dibuja al menos dos puntos del arco para reconstruir.</p>}
    </div>
    <span className="dental-caption">Muestreo {spacing.map(v => v.toFixed(2)).join(' × ')} mm · DICOM LPS</span>
  </div>;
}