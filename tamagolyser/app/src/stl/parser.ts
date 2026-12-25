export interface ParsedMesh {
  /** Flat array: 3 vertices * 3 coords per triangle. Length = triangleCount * 9. */
  positions: Float32Array;
  /** Flat array: 3 normal coords per triangle (one normal per triangle face). Length = triangleCount * 3. */
  normals: Float32Array;
  triangleCount: number;
}

/** True when bytes appear to be a binary STL (not ASCII). */
function isBinary(bytes: Uint8Array): boolean {
  if (bytes.length < 84) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const declared = view.getUint32(80, true);
  return bytes.length === 84 + declared * 50;
}

function parseBinary(bytes: Uint8Array): ParsedMesh {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  const positions = new Float32Array(count * 9);
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const base = 84 + i * 50;
    normals[i * 3]     = view.getFloat32(base,      true);
    normals[i * 3 + 1] = view.getFloat32(base + 4,  true);
    normals[i * 3 + 2] = view.getFloat32(base + 8,  true);
    for (let v = 0; v < 3; v++) {
      const vb = base + 12 + v * 12;
      positions[i * 9 + v * 3]     = view.getFloat32(vb,     true);
      positions[i * 9 + v * 3 + 1] = view.getFloat32(vb + 4, true);
      positions[i * 9 + v * 3 + 2] = view.getFloat32(vb + 8, true);
    }
  }
  return { positions, normals, triangleCount: count };
}

function parseAscii(text: string): ParsedMesh {
  const posArr: number[] = [];
  const normArr: number[] = [];
  const facetRe = /facet normal\s+(\S+)\s+(\S+)\s+(\S+)[\s\S]*?vertex\s+(\S+)\s+(\S+)\s+(\S+)\s+vertex\s+(\S+)\s+(\S+)\s+(\S+)\s+vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = facetRe.exec(text)) !== null) {
    normArr.push(+m[1], +m[2], +m[3]);
    posArr.push(+m[4], +m[5], +m[6], +m[7], +m[8], +m[9], +m[10], +m[11], +m[12]);
  }
  return {
    positions: new Float32Array(posArr),
    normals: new Float32Array(normArr),
    triangleCount: posArr.length / 9,
  };
}

export function parseStl(buffer: ArrayBuffer): ParsedMesh {
  const bytes = new Uint8Array(buffer);
  if (!isBinary(bytes)) {
    return parseAscii(new TextDecoder('utf-8', { fatal: false }).decode(bytes));
  }
  return parseBinary(bytes);
}
