import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as cornerstone from '@cornerstonejs/core';
import { useDental } from './DentalContext';
import { dentalEligibility, loadDentalVolume } from './loader';
import {
  DentalVolume, DentalRaster, ArcSample, indexToWorld, worldToIndex,
  renderCPR, renderTransverse, resampleArc, transversePoint, cross, normalize, sub, dot,
} from './geometry';
import { sessions, freshState, DentalState, copyState, serializeState, parseState, Point, Measurement, measure,
  MAX_DENTAL_SESSIONS, unsavedSessions } from './state';
import DentalImage from './DentalImage';
import Dental3D from './Dental3D';
import './dental.css';

function sampleAtDistance(points: Point[], distance: number): ArcSample {
  let remaining = Math.max(0, distance);
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1], delta = sub(points[i], start);
    const length = Math.hypot(...delta);
    if (remaining <= length || i === points.length - 1) {
      const tangent = normalize(delta);
      return { point: start.map((v, j) => v + tangent[j] * Math.min(length, remaining)) as Point,
        tangent, distance };
    }
    remaining -= length;
  }
  throw new Error('El arco requiere al menos dos puntos distintos.');
}

export default function DentalWorkspace({ servicesManager, extensionManager, hotkeysManager }) {
  const dental = useDental();
  const [displaySet, setDisplaySet] = useState<any>();
  const [volume, setVolume] = useState<DentalVolume>();
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(false);
  const abort = useRef<AbortController>();
  useEffect(() => {
    if (!dental.open || !hotkeysManager) return;
    const wasEnabled = hotkeysManager.isEnabled;
    hotkeysManager.disable();
    return () => { if (wasEnabled) hotkeysManager.enable(); };
  }, [dental.open, hotkeysManager]);
  useEffect(() => {
    if (!dental.open) return;
    const { viewportGridService, displaySetService } = servicesManager.services;
    const id = viewportGridService.getActiveViewportId();
    const uid = viewportGridService.getDisplaySetsUIDsForViewport(id)?.[0];
    setDisplaySet(uid ? displaySetService.getDisplaySetByUID(uid) : undefined);
  }, [dental.open, servicesManager]);
  useEffect(() => {
    if (!dental.open) { setVolume(undefined); return; }
    setVolume(undefined);
    setError('');
    const eligible = dentalEligibility(displaySet, cornerstone);
    if (!eligible.eligible) { setError(eligible.reason); return; }
    const controller = new AbortController();
    abort.current = controller;
    setLoading(true); setProgress(0);
    const active = extensionManager.getActiveDataSource();
    const dataSource = Array.isArray(active) ? active[0] : active;
    if (!dataSource) {
      setLoading(false); setError('No hay una fuente DICOM activa.'); return;
    }
    loadDentalVolume({
      displaySet, dataSource, cornerstone,
      signal: controller.signal, onProgress: setProgress,
    }).then(v => {
      if (controller.signal.aborted) return;
      if (!sessions.has(v.geometryKey) && sessions.size >= MAX_DENTAL_SESSIONS) {
        throw new Error('Límite de 8 sesiones dentales alcanzado. Exporta las anotaciones antes de salir y volver a abrir el visor. No se eliminaron sesiones existentes.');
      }
      setVolume(v);
    })
      .catch(e => { if (!controller.signal.aborted) setError(e.message || 'Error al cargar el volumen.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); setLoading(false); };
  }, [dental.open, displaySet, attempt]);
  if (!dental.open) return null;
  return <section className="dental-workspace" aria-label="Visor odontológico" data-cy="dental-workspace">
    {volume ? <DentalEditor key={volume.geometryKey} volume={volume} /> :
      <div className="dental-loading">
        <h2>Visor odontológico</h2>
        <p>CT monocromo de cortes paralelos · herramientas en evaluación, no planificación quirúrgica validada.</p>
        {loading && <><progress max={1} value={progress} /><p>Cargando volumen: {Math.round(progress * 100)}%</p>
          <button onClick={() => { abort.current?.abort(); setLoading(false); setError('Carga cancelada.'); }}>Cancelar carga</button></>}
        {error && <p role="alert" className="dental-error">{error}</p>}
        {!loading && <button onClick={() => setAttempt(v => v + 1)}>Reintentar</button>}
        <button onClick={() => dental.setOpen(false)}>Volver al visor general</button>
      </div>}
  </section>;
}

function DentalEditor({ volume }: { volume: DentalVolume }) {
  const dental = useDental();
  const sessionKey = volume.geometryKey;
  const [state, setState] = useState<DentalState>(() => sessions.get(sessionKey) ||
    { ...freshState(), slice: Math.floor(volume.dimensions[2] / 2) });
  const stateRef = useRef(state);
  stateRef.current = state;
  const past = useRef<DentalState[]>([]);
  const future = useRef<DentalState[]>([]);
  const [tool, setTool] = useState<'arc' | 'move' | 'length' | 'angle' | 'navigate'>('navigate');
  const [draft, setDraft] = useState<Point[]>([]);
  const draftPlane = useRef<string>();
  const [editingMeasurement, setEditingMeasurement] = useState<string>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('Cambios en esta sesión; no guardados en PACS.');
  const [rasters, setRasters] = useState<{ axial?: DentalRaster; cpr?: DentalRaster; transverse?: DentalRaster }>({});
  const [busy, setBusy] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderAttempt, setRenderAttempt] = useState(0);
  const renderAbort = useRef<AbortController>();
  const moveIndex = useRef<number>();
  const file = useRef<HTMLInputElement>(null);
  // Bound reconstruction size without silently cropping the physical field of view.
  const step = Math.max(0.2, Math.min(...volume.spacing),
    ...volume.dimensions.map((n, i) => (n - 1) * volume.spacing[i] / 1023));
  const arc = state.arcs.find(a => a.id === state.selectedArc);
  const arcResult = useMemo(() => {
    if (!arc || arc.points.length < 2) return { samples: [] as ArcSample[], error: '' };
    try {
      if (arc.points.some(p => Math.abs(worldToIndex(volume, p)[2] - worldToIndex(volume, arc.points[0])[2]) > .01)) {
        throw new Error('El arco debe permanecer en un único plano de adquisición.');
      }
      return { samples: resampleArc(arc.points, step), error: '' };
    }
    catch (e) { return { samples: [] as ArcSample[], error: e.message }; }
  }, [arc, step]);
  const samples = arcResult.samples;
  const current = samples.reduce((best, s, i) =>
    Math.abs(s.distance - state.position) < Math.abs(samples[best].distance - state.position) ? i : best, 0);
  const sample = useMemo(() => {
    if (!samples.length || !arc) return undefined;
    return sampleAtDistance(arc.points, Math.min(state.position, samples.at(-1).distance));
  }, [samples, arc, state.position]);
  const height = Math.min(1024, Math.max(2, Math.ceil((volume.dimensions[2] - 1) * volume.spacing[2] / step) + 1));
  const transverseWidth = Math.min(1024, Math.max(3, Math.ceil(Math.max(
    volume.dimensions[0] * volume.spacing[0], volume.dimensions[1] * volume.spacing[1]) / step)));
  const orientation = (axis: Point) => axis.map((v, i) =>
    Math.abs(v) > .2 ? (v > 0 ? ['L', 'P', 'S'] : ['R', 'A', 'I'])[i] : '').join('');
  const opposite = (axis: Point) => axis.map(n => -n) as Point;
  const axialRaster = useMemo(() => {
    const size = volume.dimensions[0] * volume.dimensions[1];
    return { width: volume.dimensions[0], height: volume.dimensions[1],
      pixels: volume.scalarData.subarray(size * state.slice, size * (state.slice + 1)) };
  }, [volume, state.slice]);
  const commit = (next: DentalState, historical = true) => {
    if (historical) {
      past.current.push(copyState(stateRef.current));
      if (past.current.length > 50) past.current.shift();
      future.current = [];
    }
    stateRef.current = next;
    setState(next);
    if (next.arcs.length || next.measurements.length || sessions.get(sessionKey)?.arcs.length) {
      unsavedSessions.add(sessionKey);
    }
    setSaved('Cambios en esta sesión; exporta para conservarlos tras recargar.');
  };
  const change = (patch: Partial<DentalState>, history = true) => commit({ ...stateRef.current, ...patch }, history);
  useEffect(() => {
    if (samples.length && state.position > samples.at(-1).distance) {
      change({ position: samples.at(-1).distance }, false);
    }
  }, [samples, state.position]);
  useEffect(() => { sessions.set(sessionKey, copyState(state)); }, [state, sessionKey]);
  useEffect(() => {
    const undo = () => {
      const old = past.current.pop();
      if (old) { future.current.push(copyState(stateRef.current)); commit(old, false); setDraft([]); }
    };
    const redo = () => {
      const next = future.current.pop();
      if (next) { past.current.push(copyState(stateRef.current)); commit(next, false); setDraft([]); }
    };
    dental.setHistory({ undo, redo });
    return () => dental.setHistory({});
  }, []);
  useEffect(() => { setDraft([]); moveIndex.current = undefined; }, [tool, state.slice, state.position, state.selectedArc]);
  useEffect(() => {
    const controller = new AbortController();
    renderAbort.current = controller;
    setRasters({}); setBusy(true); setRenderProgress(0); setError('');
    const run = async () => {
      if (!sample) return;
      const cpr = await renderCPR(volume, samples, {
        width: samples.length, height, pixelSpacing: step, thicknessMm: state.thickness,
        signal: controller.signal, onProgress: p => setRenderProgress(p / 2),
      });
      const transverse = await renderTransverse(volume, sample, {
        width: transverseWidth, height, pixelSpacing: step, thicknessMm: state.thickness,
        signal: controller.signal, onProgress: p => setRenderProgress(.5 + p / 2),
      });
      if (!controller.signal.aborted) setRasters({ cpr, transverse });
    };
    run().catch(e => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [volume, state.slice, samples, sample, state.thickness, renderAttempt]);
  const axialPoint = ([x, y]: [number, number]) => indexToWorld(volume, [x, y, state.slice]);
  const transverseWorld = ([x, y]: [number, number]) => transversePoint(sample, volume.direction[2],
    (x - (transverseWidth - 1) / 2) * step, ((height - 1) / 2 - y) * step);
  const confirmArcEdit = () => {
    if (!arc || !state.measurements.some(m => m.arcId === arc.id)) return true;
    setError('Este arco tiene mediciones transversales. Elimínalas antes de modificar su geometría, o crea otro arco; no se trasladan medidas a planos diferentes.');
    return false;
  };
  const drawPoint = (plane: 'axial' | 'transverse', pixel: [number, number]) => {
    if (plane === 'transverse' && (!sample || !arc || samples.length < 2)) {
      setError('Crea y selecciona un arco válido antes de navegar o medir en un corte transversal.');
      return;
    }
    if (busy && plane !== 'axial') return;
    const p = plane === 'axial' ? axialPoint(pixel) : transverseWorld(pixel);
    const idx = worldToIndex(volume, p);
    if (idx.some((v, i) => v < 0 || v > volume.dimensions[i] - 1)) {
      setError('El punto está fuera del volumen.'); return;
    }
    if (plane === 'axial' && tool === 'arc') {
      if (!arc) { setError('Crea y selecciona un arco primero.'); return; }
      if (!confirmArcEdit()) return;
      if (arc.points.length >= 256) { setError('Máximo 256 puntos por arco.'); return; }
      if (arc.points.length && Math.abs(worldToIndex(volume, arc.points[0])[2] - state.slice) > .01) {
        setError('Los puntos de un arco deben estar en el mismo plano. Selecciona su corte original.'); return;
      }
      const points = [...arc.points, p];
      if (points.length > 1) { try { resampleArc(points, step); } catch (e) { setError(e.message); return; } }
      change({ arcs: state.arcs.map(a => a.id === arc.id ? { ...a, points } : a) });
    } else if (plane === 'axial' && tool === 'move' && arc) {
      if (!confirmArcEdit()) return;
      if (arc.points.length && Math.abs(worldToIndex(volume, arc.points[0])[2] - state.slice) > .01) {
        setError('Selecciona el corte original del arco antes de mover sus puntos.'); return;
      }
      const closest = arc.points.map((p, i) => ({ i, d: Math.hypot(...worldToIndex(volume, p).slice(0, 2).map((v, j) => v - pixel[j])) }))
        .sort((a, b) => a.d - b.d)[0];
      if (closest?.d < 12) {
        past.current.push(copyState(state)); future.current = [];
        moveIndex.current = closest.i;
      }
    } else if (tool === 'length' || tool === 'angle') {
      const points = [...(draftPlane.current === plane ? draft : []), p];
      draftPlane.current = plane;
      if (points.length === (tool === 'angle' ? 3 : 2)) {
        if (points.some((point, i) => i && Math.hypot(...point.map((v, a) => v - points[i - 1][a])) < .01)) {
          setError('Puntos de medición coincidentes.'); setDraft([]); return;
        }
        const replacement: Measurement = {
          id: editingMeasurement || crypto.randomUUID(), name: state.measurements.find(m => m.id === editingMeasurement)?.name || (tool === 'angle' ? 'Ángulo' : 'Distancia'),
          kind: tool, points, plane, planePosition: plane === 'axial' ? state.slice : state.position,
          arcId: plane === 'transverse' ? arc.id : undefined,
        };
        change({ measurements: editingMeasurement
          ? state.measurements.map(m => m.id === editingMeasurement ? replacement : m)
          : [...state.measurements, replacement] });
        setEditingMeasurement(undefined);
        setDraft([]);
      } else setDraft(points);
    }
  };
  const dragPoint = (pixel: [number, number]) => {
    if (moveIndex.current === undefined || !arc) return;
    if (Math.abs(worldToIndex(volume, arc.points[0])[2] - state.slice) > .01) return;
    const points = arc.points.map((p, i) => i === moveIndex.current ? axialPoint(pixel) : p);
    try {
      if (points.length > 1) resampleArc(points, step);
      change({ arcs: state.arcs.map(a => a.id === arc.id ? { ...a, points } : a) }, false);
    } catch (e) { setError(e.message); }
  };
  const project = (p: Point, plane: 'axial' | 'transverse'): [number, number] => {
    if (plane === 'axial') return worldToIndex(volume, p).slice(0, 2) as [number, number];
    const d = sub(p, sample.point);
    const horizontal = normalize(cross(sample.tangent, volume.direction[2]));
    return [dot(d, horizontal) / step + (transverseWidth - 1) / 2,
      (height - 1) / 2 - dot(d, volume.direction[2]) / step];
  };
  const overlays = (plane: 'axial' | 'transverse') => <>
    {state.measurements.filter(m => m.plane === plane &&
      Math.abs(m.planePosition - (plane === 'axial' ? state.slice : state.position)) < .01 &&
      (plane === 'axial' || m.arcId === arc?.id)).map(m => <g key={m.id}>
      <polyline points={m.points.map(p => project(p, plane).join(',')).join(' ')} stroke="#facc15" fill="none" strokeWidth="1.5" />
      <text x={project(m.points[0], plane)[0]} y={project(m.points[0], plane)[1] - 3} fill="#facc15" fontSize="8">{measure(m)}</text>
    </g>)}
    {draftPlane.current === plane && draft.map((p, i) => <circle key={i} cx={project(p, plane)[0]} cy={project(p, plane)[1]} r="2" fill="#facc15" />)}
  </>;
  const identity = { studyUID: volume.studyUID, seriesUID: volume.seriesUID, frameOfReferenceUID: volume.frameOfReferenceUID };
  const geometry = { dimensions: volume.dimensions, spacing: volume.spacing, origin: volume.origin, direction: volume.direction };
  const save = () => {
    const url = URL.createObjectURL(new Blob([serializeState(state, identity, geometry)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'anotaciones-dentales.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    unsavedSessions.delete(sessionKey);
    setSaved('Archivo de anotaciones solicitado. Contiene identificadores sensibles; no enviado al PACS.');
  };
  const restore = async (f?: File) => {
    if (!f) return;
    try {
      if (f.size > 2_000_000) throw new Error('Máximo 2 MB.');
      const next = parseState(await f.text(), identity, geometry);
      if (next.slice >= volume.dimensions[2]) throw new Error('Corte fuera de rango.');
      for (const a of next.arcs) {
        if (a.points.length > 1) resampleArc(a.points, step);
        if (a.points.some(p => worldToIndex(volume, p).some((v, i) => v < 0 || v > volume.dimensions[i] - 1))) {
          throw new Error('Arco fuera de la geometría del volumen.');
        }
        if (a.points.some(p => Math.abs(worldToIndex(volume, p)[2] - worldToIndex(volume, a.points[0])[2]) > .01)) {
          throw new Error('Arco no coplanar.');
        }
      }
      for (const m of next.measurements) {
        if (m.points.some(p => worldToIndex(volume, p).some((v, i) => v < -1e-5 || v > volume.dimensions[i] - 1 + 1e-5))) {
          throw new Error('Medición fuera del volumen.');
        }
        if (m.points.some((p, i) => i > 0 && Math.hypot(...p.map((v, j) => v - m.points[i - 1][j])) < .01)) {
          throw new Error('Medición degenerada.');
        }
        if (m.plane === 'axial' && (m.planePosition >= volume.dimensions[2] ||
          m.points.some(p => Math.abs(worldToIndex(volume, p)[2] - m.planePosition) > .01))) {
          throw new Error('Plano de medición incompatible.');
        }
        if (m.plane === 'transverse') {
          const samples = resampleArc(next.arcs.find(a => a.id === m.arcId).points, step);
          if (m.planePosition > samples.at(-1).distance + 1e-5) throw new Error('Posición transversal fuera del arco.');
          const s = sampleAtDistance(next.arcs.find(a => a.id === m.arcId).points, m.planePosition);
          if (m.points.some(p => Math.abs(dot(sub(p, s.point), s.tangent)) > .01)) {
            throw new Error('Medición no coplanar con el corte transversal.');
          }
        }
      }
      const selected = next.arcs.find(a => a.id === next.selectedArc);
      if (selected?.points.length > 1 && next.position > resampleArc(selected.points, step).at(-1).distance + 1e-5) {
        throw new Error('Posición fuera del arco seleccionado.');
      }
      commit(next); setSaved('Archivo restaurado en esta sesión; no guardado en PACS.'); setError('');
    } catch (e) { setError(`No se pudo restaurar: ${e.message}`); }
    if (file.current) file.current.value = '';
  };
  const newArc = () => {
    const name = window.prompt('Nombre del arco (ej. Maxilar o Mandíbula)', 'Mandíbula');
    if (!name?.trim()) return;
    const a = { id: crypto.randomUUID(), name: name.trim().slice(0, 120), points: [] };
    change({ arcs: [...state.arcs, a], selectedArc: a.id, position: 0 });
    setTool('arc');
  };
  return <>
    <div className="dental-toolbar">
      <strong>Visor odontológico</strong>
      <button onClick={newArc}>Nuevo arco</button>
      {([['arc', 'Añadir puntos'], ['move', 'Mover puntos'], ['length', 'Distancia'], ['angle', 'Ángulo'], ['navigate', 'Navegar']] as const)
        .map(([value, label]) => <button key={value} aria-pressed={tool === value} onClick={() => { setTool(value); setDraft([]); }}>{label}</button>)}
      <button onClick={save}>Exportar anotaciones</button>
      <button onClick={() => file.current?.click()}>Restaurar archivo</button>
      <input hidden ref={file} type="file" accept=".json,application/json" onChange={e => restore(e.target.files?.[0])} />
    </div>
    <div className="dental-body">
      <div className="dental-grid">
        <DentalImage title={`Plano de adquisición · ${orientation(opposite(volume.direction[0]))} → ${orientation(volume.direction[0])} · arriba ${orientation(opposite(volume.direction[1]))}`}
          testId="dental-axial" raster={axialRaster}
          width={state.width} level={state.level} spacing={[volume.spacing[0], volume.spacing[1]]}
          onPoint={p => drawPoint('axial', p)} onDrag={dragPoint} onRelease={() => { moveIndex.current = undefined; }}>
          {arc && arc.points.length > 0 && Math.abs(worldToIndex(volume, arc.points[0])[2] - state.slice) < .01 && <>
            <polyline points={arc.points.map(p => worldToIndex(volume, p).slice(0, 2).join(',')).join(' ')}
              fill="none" stroke="#2dd4bf" strokeWidth="1.5" />
            {arc.points.map((p, i) => <circle key={i} cx={worldToIndex(volume, p)[0]} cy={worldToIndex(volume, p)[1]} r="2.5" fill="#2dd4bf" />)}
          </>}
          {sample && <circle cx={worldToIndex(volume, sample.point)[0]} cy={worldToIndex(volume, sample.point)[1]} r="4" fill="none" stroke="#fb7185" />}
          {overlays('axial')}
        </DentalImage>
        <DentalImage title={`CPR · promedio · arriba ${orientation(volume.direction[2])} · medición bloqueada`} testId="dental-cpr" raster={rasters.cpr}
          width={state.width} level={state.level} spacing={[step, step]}
          onPoint={p => { setDraft([]); change({ position: samples[Math.min(samples.length - 1, Math.round(p[0]))].distance }, false); }}>
          <line x1={current} x2={current} y1="0" y2={height} stroke="#fb7185" />
        </DentalImage>
        <DentalImage title={`Corte perpendicular · arriba ${orientation(volume.direction[2])}${sample ? ` · derecha ${orientation(normalize(cross(sample.tangent, volume.direction[2])))}` : ''}`} testId="dental-transverse" raster={rasters.transverse}
          width={state.width} level={state.level} spacing={[step, step]} onPoint={p => drawPoint('transverse', p)}>
          {sample && overlays('transverse')}
          <line x1={transverseWidth / 2} x2={transverseWidth / 2} y1="0" y2={height} stroke="#2dd4bf" opacity=".3" />
        </DentalImage>
        <Dental3D volume={volume} point={sample?.point} />
      </div>
      <aside className="dental-controls">
        <p className="dental-warning">Herramientas en evaluación. No planificación quirúrgica validada. Intensidades CBCT ≠ densidad ósea calibrada.</p>
        <label>Arco<select value={state.selectedArc} onChange={e => change({ selectedArc: e.target.value, position: 0 })}>
          <option value="">Selecciona un arco</option>
          {state.arcs.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select></label>
        {arc && <div className="dental-actions">
          <button onClick={() => {
            const name = window.prompt('Nombre del arco', arc.name);
            if (name?.trim()) change({ arcs: state.arcs.map(a => a.id === arc.id ? { ...a, name: name.trim().slice(0, 120) } : a) });
          }}>Renombrar arco</button>
          <button onClick={() => {
            if (!window.confirm('¿Eliminar el arco y sus medidas transversales?')) return;
            change({ arcs: state.arcs.filter(a => a.id !== arc.id), selectedArc: '', measurements: state.measurements.filter(m => m.arcId !== arc.id) });
          }}>Eliminar arco</button>
          <button disabled={!arc.points.length} onClick={() => {
            if (confirmArcEdit()) change({ arcs: state.arcs.map(a => a.id === arc.id ? { ...a, points: a.points.slice(0, -1) } : a) });
          }}>Quitar último punto</button>
        </div>}
        <label>Corte del plano: {state.slice + 1}/{volume.dimensions[2]}<input type="range" min="0" max={volume.dimensions[2] - 1} value={state.slice}
          onChange={e => change({ slice: Number(e.target.value) }, false)} /></label>
        <p>Cortes transversales secuenciales: se muestra un corte cada vez.</p>
        <div className="dental-actions">
          <button disabled={!sample || state.position <= 0} onClick={() => change({
            position: Math.max(0, state.position - state.separation),
          }, false)}>Corte anterior</button>
          <button disabled={!sample || state.position >= (samples.at(-1)?.distance || 0)} onClick={() => change({
            position: Math.min(samples.at(-1).distance, state.position + state.separation),
          }, false)}>Corte siguiente</button>
        </div>
        <label>Posición en arco: {state.position.toFixed(2)} mm<input type="range" min="0" max={samples.at(-1)?.distance || 0}
          step={state.separation} value={state.position} onChange={e => change({ position: Number(e.target.value) }, false)} /></label>
        <label>Intervalo de navegación entre cortes (mm)<input type="number" min=".1" max="20" step=".1" value={state.separation}
          onChange={e => { const n = Number(e.target.value); if (n >= .1 && n <= 20) change({ separation: n }); }} /></label>
        <label>Grosor promedio (mm)<input type="number" min="0" max="20" step=".1" value={state.thickness}
          onChange={e => { const n = Number(e.target.value); if (n >= 0 && n <= 20) change({ thickness: n }); }} /></label>
        <label>Ventana<input type="number" min="1" max="100000" value={state.width}
          onChange={e => { const n = Number(e.target.value); if (n >= 1 && n <= 100000) change({ width: n }, false); }} /></label>
        <label>Nivel<input type="number" value={state.level} onChange={e => {
          const n = Number(e.target.value); if (Number.isFinite(n) && Math.abs(n) <= 100000) change({ level: n }, false);
        }} /></label>
        <p>Arco poligonal: cada clic añade un punto. Usa «Mover puntos» para arrastrar. Una distancia requiere 2 clics; un ángulo 3.</p>
        <p>{saved}</p>
        <p>Hasta 8 series en memoria durante esta sesión del visor. Exporta antes de salir, cerrar sesión o recargar; no se guardan píxeles ni anotaciones automáticamente.</p>
        <p>Orientación LPS: columnas {volume.direction[0].map(n => n.toFixed(2)).join(', ')}; filas {volume.direction[1].map(n => n.toFixed(2)).join(', ')}.</p>
        {busy && <><progress max={1} value={renderProgress} /><button onClick={() => {
          renderAbort.current?.abort(); setBusy(false); setError('Reconstrucción cancelada.');
        }}>Cancelar reconstrucción</button></>}
        {(error || arcResult.error) && <p role="alert" className="dental-error">{error || arcResult.error}</p>}
        {!busy && <button onClick={() => setRenderAttempt(n => n + 1)}>Actualizar reconstrucciones</button>}
        <h3>Mediciones</h3>
        {!state.measurements.length && <p>No hay mediciones.</p>}
        {state.measurements.map(m => <div className="dental-measurement" key={m.id}>
          <strong>{m.name}: {measure(m)}</strong><small>{m.plane === 'axial' ? 'Plano de adquisición' : 'Transversal'}</small>
          <button onClick={() => {
            const name = window.prompt('Nombre de la medición', m.name);
            if (name?.trim()) change({ measurements: state.measurements.map(v => v.id === m.id ? { ...v, name: name.trim().slice(0, 120) } : v) });
          }}>Renombrar</button>
          <button onClick={() => {
            change(m.plane === 'axial' ? { slice: m.planePosition } : { selectedArc: m.arcId, position: m.planePosition }, false);
            setTool(m.kind); setDraft([]); setEditingMeasurement(m.id);
            setError('Redibuja los puntos de la medición en su plano. Se reemplazará al completar los clics.');
          }}>Redibujar</button>
          <button onClick={() => {
            change(m.plane === 'axial' ? { slice: m.planePosition } : { selectedArc: m.arcId, position: m.planePosition }, false);
          }}>Localizar</button>
          <button onClick={() => change({ measurements: state.measurements.filter(v => v.id !== m.id) })}>Eliminar</button>
        </div>)}
      </aside>
    </div>
  </>;
}