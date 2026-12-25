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

export function parseObj(buffer: ArrayBuffer): ParsedMesh {
  const text = new TextDecoder().decode(buffer);
  const lines = text.split('\n');

  const v: [number, number, number][] = [];

  const triPositions: number[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;

    const parts = line.split(/\s+/);
    if (parts[0] === 'v') {
      v.push([parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])]);
    } else if (parts[0] === 'f') {
      const faceVerts = parts.slice(1).map(tok => {
        const idx = parseInt(tok.split('/')[0]);
        return idx < 0 ? v.length + idx : idx - 1;
      });
      // Fan triangulation
      for (let i = 1; i < faceVerts.length - 1; i++) {
        for (const fi of [faceVerts[0], faceVerts[i], faceVerts[i+1]]) {
          const vt = v[fi];
          if (!vt) continue;
          triPositions.push(vt[0], vt[1], vt[2]);
        }
      }
    }
  }

  const positions = new Float32Array(triPositions);
  return { positions, normals: computeNormals(positions), triangleCount: positions.length / 9 };
}
