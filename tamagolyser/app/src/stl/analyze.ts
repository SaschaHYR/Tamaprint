import type { ParsedMesh } from './parser.js';

export type Verdict = 'healthy' | 'open' | 'ambiguous';

export interface EdgeInfo {
  /** Each open edge as [ax,ay,az, bx,by,bz]. */
  openEdges: Float32Array;
  openEdgeCount: number;
  nonManifoldEdgeCount: number;
}

export interface MeshAnalysis {
  triangleCount: number;
  bounds: { min: [number, number, number]; max: [number, number, number] };
  dimensions: [number, number, number];
  volumeMm3: number;
  isolatedFragments: number;
  edges: EdgeInfo;
  verdict: Verdict;
}

/** Round float to avoid floating-point key mismatches (snap to 0.001mm). */
function snap(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function vertexKey(x: number, y: number, z: number): string {
  return `${snap(x)},${snap(y)},${snap(z)}`;
}

function edgeKey(ax: number, ay: number, az: number, bx: number, by: number, bz: number): string {
  const ka = vertexKey(ax, ay, az);
  const kb = vertexKey(bx, by, bz);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

/** Signed volume of mesh via divergence theorem (units: mm³ if STL in mm). */
function signedVolume(positions: Float32Array): number {
  let vol = 0;
  const n = positions.length / 9;
  for (let i = 0; i < n; i++) {
    const b = i * 9;
    const ax = positions[b],     ay = positions[b + 1], az = positions[b + 2];
    const bx = positions[b + 3], by = positions[b + 4], bz = positions[b + 5];
    const cx = positions[b + 6], cy = positions[b + 7], cz = positions[b + 8];
    vol += ax * (by * cz - bz * cy)
         + ay * (bz * cx - bx * cz)
         + az * (bx * cy - by * cx);
  }
  return vol / 6;
}

/** Build edge valence map and collect open/non-manifold edges. */
function buildEdgeInfo(positions: Float32Array): EdgeInfo {
  // edge key -> list of [ax,ay,az, bx,by,bz]
  const valence = new Map<string, number>();
  const edgeCoords = new Map<string, [number, number, number, number, number, number]>();

  const n = positions.length / 9;
  for (let i = 0; i < n; i++) {
    const b = i * 9;
    const tri: [number, number, number][] = [
      [positions[b],     positions[b + 1], positions[b + 2]],
      [positions[b + 3], positions[b + 4], positions[b + 5]],
      [positions[b + 6], positions[b + 7], positions[b + 8]],
    ];
    for (let e = 0; e < 3; e++) {
      const [ax, ay, az] = tri[e];
      const [bx, by, bz] = tri[(e + 1) % 3];
      const k = edgeKey(ax, ay, az, bx, by, bz);
      valence.set(k, (valence.get(k) ?? 0) + 1);
      if (!edgeCoords.has(k)) edgeCoords.set(k, [ax, ay, az, bx, by, bz]);
    }
  }

  const openArr: number[] = [];
  let nonManifold = 0;
  for (const [k, v] of valence) {
    if (v === 1) {
      const c = edgeCoords.get(k)!;
      openArr.push(...c);
    } else if (v > 2) {
      nonManifold++;
    }
  }

  return {
    openEdges: new Float32Array(openArr),
    openEdgeCount: openArr.length / 6,
    nonManifoldEdgeCount: nonManifold,
  };
}

/** Count connected components (isolated fragments) via flood fill on triangles sharing an edge. */
function countFragments(positions: Float32Array): number {
  const n = positions.length / 9;
  if (n === 0) return 0;

  // Build vertex-to-triangle adjacency
  const vtxToTri = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const b = i * 9;
    for (let v = 0; v < 3; v++) {
      const k = vertexKey(positions[b + v * 3], positions[b + v * 3 + 1], positions[b + v * 3 + 2]);
      let list = vtxToTri.get(k);
      if (!list) { list = []; vtxToTri.set(k, list); }
      list.push(i);
    }
  }

  const visited = new Uint8Array(n);
  let fragments = 0;
  const stack: number[] = [];

  for (let start = 0; start < n; start++) {
    if (visited[start]) continue;
    fragments++;
    stack.push(start);
    while (stack.length) {
      const ti = stack.pop()!;
      if (visited[ti]) continue;
      visited[ti] = 1;
      const b = ti * 9;
      for (let v = 0; v < 3; v++) {
        const k = vertexKey(positions[b + v * 3], positions[b + v * 3 + 1], positions[b + v * 3 + 2]);
        for (const neighbor of vtxToTri.get(k) ?? []) {
          if (!visited[neighbor]) stack.push(neighbor);
        }
      }
    }
  }

  return fragments;
}

export function analyzeMesh(mesh: ParsedMesh): MeshAnalysis {
  const { positions, triangleCount } = mesh;

  // Bounds
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3 as 0 | 1 | 2;
    if (positions[i] < min[axis]) min[axis] = positions[i];
    if (positions[i] > max[axis]) max[axis] = positions[i];
  }
  const dimensions: [number, number, number] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];

  const volumeMm3 = Math.abs(signedVolume(positions));

  // Skip expensive fragment count for very large meshes (>500k tris)
  const isolatedFragments = triangleCount < 500_000 ? countFragments(positions) : 1;

  const edges = buildEdgeInfo(positions);

  const totalEdges = triangleCount * 3 / 2; // approximate
  const openRatio = totalEdges > 0 ? edges.openEdgeCount / totalEdges : 0;

  let verdict: Verdict;
  if (edges.openEdgeCount === 0 && edges.nonManifoldEdgeCount === 0) {
    verdict = 'healthy';
  } else if (openRatio > 0.05 || edges.nonManifoldEdgeCount > 10) {
    verdict = 'open';
  } else {
    verdict = 'ambiguous';
  }

  return { triangleCount, bounds: { min, max }, dimensions, volumeMm3, isolatedFragments, edges, verdict };
}
