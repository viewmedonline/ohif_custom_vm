import { buildGeometry, DentalSlice, DentalVolume, Vec3 } from './geometry';

export type DentalLoadOptions = {
  displaySet: any;
  dataSource: any;
  cornerstone?: any;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
};
const getCore = (provided?: any) => provided || (window as any).cornerstone;
const abort = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException('Carga dental cancelada', 'AbortError');
};
const vector = (value: any): number[] => Array.isArray(value) ? value.map(Number) : [];
const MAX_BYTES = 384 * 1024 * 1024;

/** Cheap UI gate, complete per-instance validation follows before allocating. */
export function dentalEligibility(displaySet: any, cornerstone?: any): { eligible: boolean; reason: string } {
  const core = getCore(cornerstone);
  if (!displaySet) return { eligible: false, reason: 'Selecciona una serie volumétrica compatible.' };
  if (!core || core.getShouldUseCPURendering?.()) {
    return { eligible: false, reason: 'El visor odontológico requiere aceleración gráfica WebGL; puedes continuar en el visor general.' };
  }
  if (!displaySet.images?.length || displaySet.images.length < 3) {
    return { eligible: false, reason: 'Selecciona una serie de al menos tres cortes DICOM.' };
  }
  return { eligible: true, reason: '' };
}

/** First release supports classic single-frame MONOCHROME2 CT only, explicitly. */
export function metadataForDisplaySet(displaySet: any, imageIds: string[]): DentalSlice[] {
  const images = displaySet?.images;
  if (!images?.length || images.length !== imageIds.length) throw new Error('Imágenes y metadatos no coinciden; multiframe no soportado en esta versión.');
  const expected = Number(displaySet.numImageFrames || displaySet.NumberOfSeriesRelatedInstances || images[0]?.NumberOfSeriesRelatedInstances);
  if (Number.isFinite(expected) && expected > 0 && expected !== images.length) throw new Error('La serie no está completa.');
  return images.map((image: any, i: number) => {
    if (image.PhotometricInterpretation === 'MONOCHROME1') {
      throw new Error('MONOCHROME1 no está soportado en el visor odontológico: requiere inversión de contraste validada. Utiliza el visor general; se admite únicamente MONOCHROME2.');
    }
    if (Number(image.NumberOfFrames || 1) !== 1 ||
        image.SOPClassUID !== '1.2.840.10008.5.1.4.1.1.2' ||
        image.Modality !== 'CT' ||
        image.PhotometricInterpretation !== 'MONOCHROME2' ||
        Number(image.SamplesPerPixel) !== 1) {
      throw new Error('Se admite CT DICOM MONOCHROME2 de un cuadro por archivo; este formato requiere validación adicional.');
    }
    return {
      imageId: imageIds[i],
      position: vector(image.ImagePositionPatient) as Vec3,
      orientation: vector(image.ImageOrientationPatient),
      pixelSpacing: vector(image.PixelSpacing) as [number, number],
      rows: Number(image.Rows),
      columns: Number(image.Columns),
      studyUID: image.StudyInstanceUID,
      seriesUID: image.SeriesInstanceUID,
      frameOfReferenceUID: image.FrameOfReferenceUID,
    };
  });
}

export async function loadDentalVolume(options: DentalLoadOptions): Promise<DentalVolume> {
  const { displaySet, dataSource, signal, onProgress } = options;
  const core = getCore(options.cornerstone);
  const eligible = dentalEligibility(displaySet, core);
  if (!eligible.eligible) throw new Error(eligible.reason);
  abort(signal);
  const imageIds = await dataSource.getImageIdsForDisplaySet(displaySet);
  abort(signal);
  const geometry = buildGeometry(metadataForDisplaySet(displaySet, imageIds));
  const size = geometry.dimensions.reduce((a, b) => a * b, 1);
  if (!Number.isSafeInteger(size) || size * 4 > MAX_BYTES) {
    throw new Error('El volumen supera el límite dental de 384 MiB de datos reconstruidos.');
  }
  const scalarData = new Float32Array(size);
  const planeSize = geometry.dimensions[0] * geometry.dimensions[1];
  onProgress?.(0);
  for (let i = 0; i < geometry.slices.length; i++) {
    abort(signal);
    // Do not evict shared cache or cancel another viewport's shared load.
    // A pending shared request may finish; abort prevents copying or publishing it.
    const image = await core.imageLoader.loadAndCacheImage(geometry.slices[i].imageId);
    abort(signal);
    const pixels = image.getPixelData();
    if (pixels.length !== planeSize) throw new Error('Dimensiones de píxeles incompatibles con los metadatos.');
    const preScaled = image.isPreScaled === true || image.preScale?.scaled === true;
    const slope = preScaled ? 1 : Number(image.slope ?? 1);
    const intercept = preScaled ? 0 : Number(image.intercept ?? 0);
    if (!Number.isFinite(slope) || slope === 0 || !Number.isFinite(intercept)) throw new Error('Escala de intensidad inválida.');
    for (let j = 0; j < planeSize; j++) {
      const value = pixels[j] * slope + intercept;
      if (!Number.isFinite(value) || Math.abs(value) > 3.4e38) throw new Error('Intensidades no finitas en el volumen.');
      scalarData[i * planeSize + j] = value;
    }
    onProgress?.((i + 1) / geometry.slices.length);
    await new Promise(r => setTimeout(r, 0));
  }
  abort(signal);
  const { slices, ...volumeGeometry } = geometry;
  return { ...volumeGeometry, scalarData };
}