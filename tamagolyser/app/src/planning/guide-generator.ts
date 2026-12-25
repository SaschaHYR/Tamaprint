import * as THREE from 'three';
import { type ImplantPlacement } from './implant-scene.js';
import { geometryToStlBinary } from './stl-export.js';

export async function generateGuideStl(placements: ImplantPlacement[]): Promise<ArrayBuffer> {
  if (!placements.length) throw new Error('No implants placed');

  const ManifoldModule = (await import('manifold-3d')).default;
  const wasm = await ManifoldModule();
  wasm.setup();
  const { Manifold } = wasm;

  const SLEEVE_HEIGHT = 7;
  const MARGIN = 2;

  let guide: InstanceType<typeof Manifold> | null = null;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const sleeveTopZ: number[] = [];

  for (const p of placements) {
    const { diameter } = p.implant;
    const outerR = (diameter + 3) / 2;
    const innerR = (diameter + 0.1) / 2;

    const euler = new THREE.Euler().setFromQuaternion(p.quaternion);
    const rx = THREE.MathUtils.radToDeg(euler.x);
    const ry = THREE.MathUtils.radToDeg(euler.y);
    const rz = THREE.MathUtils.radToDeg(euler.z);
    const { x, y, z } = p.position;

    const outerSleeve = Manifold.cylinder(SLEEVE_HEIGHT, outerR, outerR, 32)
      .rotate([rx, ry, rz])
      .translate([x, y, z]);

    const drillHole = Manifold.cylinder(SLEEVE_HEIGHT + 1, innerR, innerR, 32)
      .rotate([rx, ry, rz])
      .translate([x, y, z - 0.5]);

    const sleeve = outerSleeve.subtract(drillHole);
    guide = guide ? Manifold.union(guide, sleeve) : sleeve;

    minX = Math.min(minX, x - outerR);
    maxX = Math.max(maxX, x + outerR);
    minY = Math.min(minY, y - outerR);
    maxY = Math.max(maxY, y + outerR);
    sleeveTopZ.push(z + SLEEVE_HEIGHT);
  }

  if (!guide) throw new Error('Guide generation failed');

  const baseZ = sleeveTopZ.reduce((a, b) => a + b, 0) / sleeveTopZ.length;
  const baseW = maxX - minX + MARGIN * 2;
  const baseH = maxY - minY + MARGIN * 2;
  const baseCX = (minX + maxX) / 2;
  const baseCY = (minY + maxY) / 2;

  const base = Manifold.cube([baseW, baseH, 2], true)
    .translate([baseCX, baseCY, baseZ - 1]);

  guide = Manifold.union(guide, base);

  const mesh = guide.getMesh();
  const { triVerts, vertProperties, numProp } = mesh;

  const positions = new Float32Array(triVerts.length * 3);
  for (let i = 0; i < triVerts.length; i++) {
    const vi = triVerts[i] * numProp;
    positions[i * 3]     = vertProperties[vi];
    positions[i * 3 + 1] = vertProperties[vi + 1];
    positions[i * 3 + 2] = vertProperties[vi + 2];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();

  return geometryToStlBinary(geo);
}
