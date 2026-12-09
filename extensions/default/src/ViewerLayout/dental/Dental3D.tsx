import React, { useEffect, useRef, useState } from 'react';
import { RenderingEngine, Enums, volumeLoader, cache } from '@cornerstonejs/core';
import type { DentalVolume, Vec3 } from './geometry';

/** Own engine and cache entry: never mutate or destroy the general viewport. */
export default function Dental3D({ volume, point }: { volume: DentalVolume; point?: Vec3 }) {
  const element = useRef<HTMLDivElement>(null);
  const engineRef = useRef<any>();
  const [error, setError] = useState('');
  useEffect(() => {
    const id = `dental-${crypto.randomUUID()}`;
    let engine: RenderingEngine;
    let disposed = false;
    let observer: ResizeObserver;
    let drag: { x: number; y: number } | undefined;
    const el = element.current;
    // createLocalVolume caches slices synchronously, including before a partial
    // creation failure. Its volume removal only releases sharedCacheKey; it does
    // NOT remove those images (which hold subarrays of the complete scalar buffer).
    // Predeclare this instance's exact IDs, never enumerate/evict general images.
    const ownedImageIds = Array.from({ length: volume.dimensions[2] },
      (_, index) => `${id}_slice_${index}`);
    const release = () => {
      observer?.disconnect();
      drag = undefined;
      const ownedEngine = engine;
      engine = undefined;
      if (engineRef.current === ownedEngine) engineRef.current = undefined;
      try {
        ownedEngine?.destroy();
      } finally {
        try {
          if (cache.getVolume(id)) cache.removeVolumeLoadObject(id);
        } finally {
          for (const imageId of ownedImageIds) {
            if (cache.getImageLoadObject(imageId)) cache.removeImageLoadObject(imageId);
          }
        }
      }
    };
    const fail = (e: unknown) => {
      if (!disposed) setError(e instanceof Error ? e.message : 'Error de renderizado 3D');
      release();
    };
    try {
      volumeLoader.createLocalVolume(id, {
        dimensions: volume.dimensions, spacing: volume.spacing, origin: volume.origin,
        direction: volume.direction.flat() as any, scalarData: volume.scalarData,
        metadata: { Modality: 'CT', FrameOfReferenceUID: volume.frameOfReferenceUID } as any,
      });
      engine = new RenderingEngine(`${id}-engine`);
      engineRef.current = engine;
      engine.enableElement({
        viewportId: 'dental-3d', element: el, type: Enums.ViewportType.VOLUME_3D,
        defaultOptions: { background: [0, 0, 0], orientation: Enums.OrientationAxis.CORONAL },
      });
      const viewport: any = engine.getViewport('dental-3d');
      viewport.setVolumes([{ volumeId: id }]).then(() => {
        if (disposed) { release(); return; }
        viewport.setProperties({ preset: 'CT-Bone' });
        viewport.resetCamera();
        viewport.render();
      }).catch(fail);
      observer = new ResizeObserver(() => { if (!disposed) engine.resize(true, false); });
      observer.observe(el);
    } catch (e) { fail(e); }
    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!drag || !engine) return;
      const viewport: any = engine.getViewport('dental-3d');
      const camera = viewport.getRenderer().getActiveCamera();
      camera.azimuth((e.clientX - drag.x) * 0.5);
      camera.elevation((e.clientY - drag.y) * 0.5);
      camera.orthogonalizeViewUp();
      drag = { x: e.clientX, y: e.clientY };
      viewport.render();
    };
    const up = () => { drag = undefined; };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!engine) return;
      const vp: any = engine.getViewport('dental-3d');
      const camera = vp.getCamera();
      vp.setCamera({ parallelScale: camera.parallelScale * Math.exp(e.deltaY * .001) });
      vp.render();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      disposed = true;
      observer?.disconnect();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      release();
    };
  }, [volume]);
  useEffect(() => {
    if (!point) return;
    const viewport: any = engineRef.current?.getViewport('dental-3d');
    if (!viewport) return;
    const camera = viewport.getCamera();
    const delta = point.map((v, i) => v - camera.focalPoint[i]);
    viewport.setCamera({ focalPoint: point, position: camera.position.map((v, i) => v + delta[i]) });
    viewport.render();
  }, [point]);
  return <div className="dental-pane" data-cy="dental-3d">
    <h3>Referencia 3D · arrastrar para girar · rueda para ampliar</h3>
    <div ref={element} className="dental-3d-element" />
    {error && <div role="alert" className="dental-error">{error}</div>}
    <span className="dental-caption">Centro sincronizado con el corte transversal · no medir en 3D</span>
  </div>;
}