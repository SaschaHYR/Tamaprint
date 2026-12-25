import dicomParser from 'dicom-parser';

export interface DicomSlice {
  width: number;
  height: number;
  pixels: Float32Array;
  slicePosition: number;
}

export interface DicomSeries {
  slices: DicomSlice[];
  axial: DicomSlice[];
}

export function parseDicomFile(buffer: ArrayBuffer): DicomSlice {
  const byteArray = new Uint8Array(buffer);
  const dataSet = dicomParser.parseDicom(byteArray);

  const width = dataSet.uint16('x00280011') ?? 512;
  const height = dataSet.uint16('x00280010') ?? 512;

  const slope = parseFloat(dataSet.string('x00281053') ?? '1') || 1;
  const intercept = parseFloat(dataSet.string('x00281052') ?? '0') || 0;

  let slicePosition = 0;
  const ipp = dataSet.string('x00200032');
  if (ipp) {
    const parts = ipp.split('\\');
    if (parts.length >= 3) slicePosition = parseFloat(parts[2]) || 0;
  }

  const pixelDataElement = dataSet.elements['x7fe00010'];
  const pixelCount = width * height;
  const pixels = new Float32Array(pixelCount);

  if (pixelDataElement) {
    const bitsAllocated = dataSet.uint16('x00280100') ?? 16;
    const pixelRepresentation = dataSet.uint16('x00280103') ?? 0; // 0=unsigned, 1=signed

    if (bitsAllocated === 16) {
      const rawView = new DataView(buffer, pixelDataElement.dataOffset, pixelDataElement.length);
      for (let i = 0; i < pixelCount; i++) {
        let val: number;
        if (pixelRepresentation === 1) {
          val = rawView.getInt16(i * 2, true);
        } else {
          val = rawView.getUint16(i * 2, true);
        }
        pixels[i] = val * slope + intercept;
      }
    } else if (bitsAllocated === 8) {
      const rawView = new DataView(buffer, pixelDataElement.dataOffset, pixelDataElement.length);
      for (let i = 0; i < pixelCount; i++) {
        pixels[i] = rawView.getUint8(i) * slope + intercept;
      }
    }
  }

  return { width, height, pixels, slicePosition };
}

export function sortSeries(slices: DicomSlice[]): DicomSeries {
  const sorted = [...slices].sort((a, b) => a.slicePosition - b.slicePosition);
  return { slices: sorted, axial: sorted };
}

export function renderSliceToCanvas(slice: DicomSlice, canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  canvas.width = slice.width;
  canvas.height = slice.height;

  const { pixels } = slice;
  let min = Infinity, max = -Infinity;
  for (const p of pixels) { if (p < min) min = p; if (p > max) max = p; }

  // Window/level: brain window default
  const wl = -600;
  const ww = 1500;
  const lo = wl - ww / 2;
  const hi = wl + ww / 2;

  const imgData = ctx.createImageData(slice.width, slice.height);
  const d = imgData.data;
  const range = hi - lo || 1;

  for (let i = 0; i < pixels.length; i++) {
    const v = Math.max(0, Math.min(255, ((pixels[i] - lo) / range) * 255)) | 0;
    d[i*4]   = v;
    d[i*4+1] = v;
    d[i*4+2] = v;
    d[i*4+3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
}
