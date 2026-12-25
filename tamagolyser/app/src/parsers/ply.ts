export interface ParsedMesh {
  positions: Float32Array;
  normals: Float32Array;
  triangleCount: number;
}

function computeNormals(positions: Float32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 9) {
    const ax = positions[i], ay = positions[i+1], az = positions[i+2];
    const bx = positions[i+3], by = positions[i+4], bz = positions[i+5];
    const cx = positions[i+6], cy = positions[i+7], cz = positions[i+8];
    const ux = bx-ax, uy = by-ay, uz = bz-az;
    const vx = cx-ax, vy = cy-ay, vz = cz-az;
    const nx = uy*vz - uz*vy;
    const ny = uz*vx - ux*vz;
    const nz = ux*vy - uy*vx;
    for (let j = 0; j < 3; j++) {
      normals[i + j*3]   = nx;
      normals[i + j*3+1] = ny;
      normals[i + j*3+2] = nz;
    }
  }
  return normals;
}

export function parsePly(buffer: ArrayBuffer): ParsedMesh {
  const bytes = new Uint8Array(buffer);
  const headerEnd = findHeaderEnd(bytes);
  const headerText = new TextDecoder().decode(bytes.slice(0, headerEnd));
  const isBinary = headerText.includes('format binary_little_endian') || headerText.includes('format binary_big_endian');
  const lines = headerText.split('\n').map(l => l.trim());

  let vertexCount = 0;
  let faceCount = 0;
  const vertexProps: string[] = [];
  let inVertex = false;
  let inFace = false;

  for (const line of lines) {
    if (line.startsWith('element vertex')) { vertexCount = parseInt(line.split(' ')[2]); inVertex = true; inFace = false; }
    else if (line.startsWith('element face')) { faceCount = parseInt(line.split(' ')[2]); inFace = true; inVertex = false; }
    else if (line.startsWith('property') && inVertex) { vertexProps.push(line.split(' ').slice(-1)[0]); }
  }

  if (isBinary) return parseBinary(bytes, headerEnd, vertexCount, faceCount, vertexProps);
  return parseAscii(headerText, bytes, headerEnd, vertexCount, faceCount, vertexProps);
}

function findHeaderEnd(bytes: Uint8Array): number {
  const marker = new TextEncoder().encode('end_header\n');
  outer: for (let i = 0; i < bytes.length - marker.length; i++) {
    for (let j = 0; j < marker.length; j++) {
      if (bytes[i+j] !== marker[j]) continue outer;
    }
    return i + marker.length;
  }
  throw new Error('PLY: end_header not found');
}

function parseBinary(bytes: Uint8Array, dataStart: number, vertexCount: number, faceCount: number, vertexProps: string[]): ParsedMesh {
  const view = new DataView(bytes.buffer);
  const propSize = 4; // all float/int props are 4 bytes
  const stride = vertexProps.length * propSize;
  const xi = vertexProps.indexOf('x');
  const yi = vertexProps.indexOf('y');
  const zi = vertexProps.indexOf('z');
  const nxi = vertexProps.indexOf('nx');
  const nyi = vertexProps.indexOf('ny');
  const nzi = vertexProps.indexOf('nz');

  const vertices: number[] = [];
  let off = dataStart;
  for (let v = 0; v < vertexCount; v++) {
    vertices.push(
      view.getFloat32(off + xi * propSize, true),
      view.getFloat32(off + yi * propSize, true),
      view.getFloat32(off + zi * propSize, true),
    );
    off += stride;
  }

  const triPositions: number[] = [];
  for (let f = 0; f < faceCount; f++) {
    const count = view.getUint8(off); off++;
    const indices: number[] = [];
    for (let i = 0; i < count; i++) { indices.push(view.getInt32(off, true)); off += 4; }
    for (let i = 1; i < count - 1; i++) {
      for (const idx of [indices[0], indices[i], indices[i+1]]) {
        triPositions.push(vertices[idx*3], vertices[idx*3+1], vertices[idx*3+2]);
      }
    }
  }

  const positions = new Float32Array(triPositions);
  const hasNormals = nxi >= 0 && nyi >= 0 && nzi >= 0;
  return { positions, normals: hasNormals ? computeNormals(positions) : computeNormals(positions), triangleCount: positions.length / 9 };
}

function parseAscii(headerText: string, _bytes: Uint8Array, dataStart: number, vertexCount: number, faceCount: number, vertexProps: string[]): ParsedMesh {
  const text = new TextDecoder().decode(_bytes.slice(dataStart));
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const xi = vertexProps.indexOf('x');
  const yi = vertexProps.indexOf('y');
  const zi = vertexProps.indexOf('z');

  const vertices: number[] = [];
  let lineIdx = 0;
  for (let v = 0; v < vertexCount; v++) {
    const parts = lines[lineIdx++].split(/\s+/);
    vertices.push(parseFloat(parts[xi]), parseFloat(parts[yi]), parseFloat(parts[zi]));
  }

  const triPositions: number[] = [];
  for (let f = 0; f < faceCount; f++) {
    const parts = lines[lineIdx++].split(/\s+/);
    const count = parseInt(parts[0]);
    const indices = parts.slice(1, count + 1).map(Number);
    for (let i = 1; i < count - 1; i++) {
      for (const idx of [indices[0], indices[i], indices[i+1]]) {
        triPositions.push(vertices[idx*3], vertices[idx*3+1], vertices[idx*3+2]);
      }
    }
  }

  const positions = new Float32Array(triPositions);
  return { positions, normals: computeNormals(positions), triangleCount: positions.length / 9 };
}
