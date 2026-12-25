import * as THREE from 'three';

export function geometryToStlBinary(geo: THREE.BufferGeometry): ArrayBuffer {
  const expanded = geo.index ? geo.toNonIndexed() : geo;
  const posAttr = expanded.getAttribute('position') as THREE.BufferAttribute;
  const triCount = posAttr.count / 3;

  // 80-byte header + 4-byte count + triCount * (12 normal + 36 verts + 2 attr)
  const bufferSize = 80 + 4 + triCount * 50;
  const buf = new ArrayBuffer(bufferSize);
  const view = new DataView(buf);

  // header: zeros
  let off = 80;
  view.setUint32(off, triCount, true); off += 4;

  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const pC = new THREE.Vector3();
  const cb = new THREE.Vector3();
  const ab = new THREE.Vector3();

  for (let i = 0; i < triCount; i++) {
    pA.fromBufferAttribute(posAttr, i * 3);
    pB.fromBufferAttribute(posAttr, i * 3 + 1);
    pC.fromBufferAttribute(posAttr, i * 3 + 2);

    cb.subVectors(pC, pB);
    ab.subVectors(pA, pB);
    cb.cross(ab).normalize();

    // normal
    view.setFloat32(off, cb.x, true); off += 4;
    view.setFloat32(off, cb.y, true); off += 4;
    view.setFloat32(off, cb.z, true); off += 4;

    // vertices
    for (const p of [pA, pB, pC]) {
      view.setFloat32(off, p.x, true); off += 4;
      view.setFloat32(off, p.y, true); off += 4;
      view.setFloat32(off, p.z, true); off += 4;
    }

    // attribute byte count
    view.setUint16(off, 0, true); off += 2;
  }

  return buf;
}
