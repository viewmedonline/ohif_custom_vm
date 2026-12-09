// Generated in-memory DICOM only: no requests to a clinical PACS, no patient data.
const { data } = require('dcmjs');

const STUDY_UID = '2.25.772260001';
const FRAME_OF_REFERENCE_UID = '2.25.772260002';
const SERIES_UIDS = ['2.25.772260003', '2.25.772260004'];
const SERIES_NAMES = ['DENTAL_SYNTHETIC_A', 'DENTAL_SYNTHETIC_B'];
const WIDTH = 64;
const HEIGHT = 64;
const SLICES = 48;
const SPACING = [0.5, 0.5, 0.75];
const ORIGIN = [10, 20, -18];
const MONOCHROME1 = process.env.VIEWER_TEST_MONOCHROME1 === '1';
const values = [];
const frames = new Map();
const instances = [];

function voxelValue(x, y, z, series) {
  // Skull-like asymmetric volume and high-frequency tooth-like landmarks.
  // Pattern varies with depth; blank/constant canvases cannot satisfy pixel checks.
  const r = Math.hypot(x - 31.5, y - 31.5);
  const shell = r > 20 && r < 26 ? 1900 : 0;
  const mid = r <= 20 ? 160 + z * 9 + x * 2 : 0;
  const tooth = Math.abs(y - (36 - 11 * Math.sin((x - 8) / 47 * Math.PI))) < 1.7 &&
    x > 9 && x < 57 && z > 14 && z < 39 ? 1650 + (x % 5) * 80 : 0;
  const fiducial = x >= 40 && x <= 44 && y >= 23 && y <= 27 && z >= 13 && z <= 38
    ? 2900 : 0;
  return Math.min(4095, (shell + mid + tooth + fiducial) * (series === 0 ? 1 : 0.65));
}

for (let series = 0; series < SERIES_UIDS.length; series++) {
  for (let slice = 0; slice < SLICES; slice++) {
    const pixels = new Uint16Array(WIDTH * HEIGHT);
    for (let row = 0; row < HEIGHT; row++) {
      for (let column = 0; column < WIDTH; column++) {
        pixels[row * WIDTH + column] = voxelValue(column, row, slice, series);
      }
    }
    const sopUID = `2.25.7722601${series}${String(slice + 1).padStart(3, '0')}`;
    frames.set(sopUID, Buffer.from(pixels.buffer));
    const natural = {
      SOPClassUID: '1.2.840.10008.5.1.4.1.1.2',
      SOPInstanceUID: sopUID,
      StudyInstanceUID: STUDY_UID,
      SeriesInstanceUID: SERIES_UIDS[series],
      FrameOfReferenceUID: FRAME_OF_REFERENCE_UID,
      PatientName: 'SYNTHETIC^DENTAL',
      PatientID: 'SYNTHETIC-ONLY',
      StudyDate: '20260101',
      StudyTime: '120000',
      StudyID: 'DENTAL-SYNTHETIC',
      StudyDescription: 'Generated synthetic geometric CBCT surrogate',
      SeriesDescription: SERIES_NAMES[series],
      Modality: 'CT',
      ModalitiesInStudy: ['CT'],
      NumberOfStudyRelatedSeries: SERIES_UIDS.length,
      NumberOfStudyRelatedInstances: SERIES_UIDS.length * SLICES,
      NumberOfSeriesRelatedInstances: SLICES,
      SeriesNumber: series + 1,
      InstanceNumber: slice + 1,
      Rows: HEIGHT,
      Columns: WIDTH,
      SamplesPerPixel: 1,
      PhotometricInterpretation: MONOCHROME1 ? 'MONOCHROME1' : 'MONOCHROME2',
      BitsAllocated: 16,
      BitsStored: 16,
      HighBit: 15,
      PixelRepresentation: 0,
      PixelSpacing: SPACING.slice(0, 2),
      SliceThickness: SPACING[2],
      SpacingBetweenSlices: SPACING[2],
      ImagePositionPatient: [ORIGIN[0], ORIGIN[1], ORIGIN[2] + slice * SPACING[2]],
      ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
      RescaleIntercept: 0,
      RescaleSlope: 1,
      WindowCenter: 1400,
      WindowWidth: 2800,
    };
    values.push(natural);
    instances.push(data.DicomMetaDictionary.denaturalizeDataset(natural));
  }
}

const value = (instance, tag) => instance[tag]?.Value?.[0];

function makeUploadFile(slice, series = 0) {
  const dicom = new data.DicomDict({
    '00020010': { vr: 'UI', Value: ['1.2.840.10008.1.2.1'] },
  });
  const natural = values[series * SLICES + slice];
  const bytes = frames.get(natural.SOPInstanceUID);
  dicom.dict = data.DicomMetaDictionary.denaturalizeDataset({
    ...natural,
    PixelData: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    _vrMap: { PixelData: 'OW' },
  });
  return {
    name: `synthetic-dental-${series}-${String(slice).padStart(3, '0')}.dcm`,
    mimeType: 'application/dicom',
    buffer: Buffer.from(dicom.write()),
  };
}

/**
 * Register before first navigation. Never fall through to any PACS request,
 * and abort every off-origin request (including tracking/third-party endpoints).
 */
async function installFixture(context, baseUrl) {
  const origin = new URL(baseUrl).origin;
  const state = {
    frameRequests: 0, failures: 0, failFrames: false,
    geometryFault: false, unexpected: [],
  };
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/pacs')) return route.continue();

    const path = url.pathname.split('/rs')[1] || '';
    const frameMatch = path.match(/\/instances\/([^/]+)\/frames\/1$/);
    if (frameMatch && frames.has(frameMatch[1])) {
      state.frameRequests++;
      if (state.failFrames) {
        state.failures++;
        return route.fulfill({ status: 503, body: 'Synthetic frame failure' });
      }
      return route.fulfill({
        status: 200,
        contentType: 'multipart/related; type="application/octet-stream"; boundary=dental-phantom',
        body: Buffer.concat([
          Buffer.from('--dental-phantom\r\nContent-Type: application/octet-stream; transfer-syntax=1.2.840.10008.1.2.1\r\n\r\n'),
          frames.get(frameMatch[1]),
          Buffer.from('\r\n--dental-phantom--\r\n'),
        ]),
      });
    }

    let result;
    if (path === '/studies') result = [instances[0]];
    else if (path === `/studies/${STUDY_UID}/series`) {
      result = [instances[0], instances[SLICES]];
    } else if (path === `/studies/${STUDY_UID}/metadata`) result = instances;
    else {
      const seriesMatch = path.match(new RegExp(
        `^/studies/${STUDY_UID}/series/(${SERIES_UIDS.join('|').replaceAll('.', '\\.')})/(metadata|instances)$`
      ));
      if (seriesMatch) {
        result = instances.filter(instance => value(instance, '0020000E') === seriesMatch[1]);
      }
    }
    if (!result) {
      state.unexpected.push(path);
      return route.fulfill({ status: 404, body: 'Missing synthetic fixture route' });
    }
    if (state.geometryFault) {
      result = result.map(instance => {
        if (value(instance, '00080018') !== values[17].SOPInstanceUID) return instance;
        return {
          ...instance,
          '00200032': {
            ...instance['00200032'],
            Value: [ORIGIN[0], ORIGIN[1], ORIGIN[2] + 17 * SPACING[2] + 0.3],
          },
        };
      });
    }
    return route.fulfill({
      status: 200, contentType: 'application/dicom+json', body: JSON.stringify(result),
    });
  });
  return state;
}

module.exports = {
  installFixture,
  makeUploadFile,
  STUDY_UID,
  SERIES_UIDS,
  SERIES_NAMES,
  WIDTH,
  HEIGHT,
  SLICES,
  SPACING,
  ORIGIN,
  voxelValue,
};