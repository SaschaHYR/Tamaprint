import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { ParsedMesh } from '../stl/parser.js';
import type { MeshAnalysis } from '../stl/analyze.js';

export function initViewer(canvas: HTMLCanvasElement, mesh: ParsedMesh, analysis: MeshAnalysis): () => void {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x0d0920, 1);

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(45, canvas.clientWidth / canvas.clientHeight, 0.01, 10000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;

  // ── Mesh ──────────────────────────────────────
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xa78bfa,
    roughness: 0.5,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const meshObj = new THREE.Mesh(geo, mat);
  scene.add(meshObj);

  // ── Lights ────────────────────────────────────
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const dir = new THREE.DirectionalLight(0xffffff, 1.2);
  dir.position.set(1, 2, 1.5);
  scene.add(dir);
  const fill = new THREE.DirectionalLight(0xa78bfa, 0.4);
  fill.position.set(-1, -1, -1);
  scene.add(fill);

  // ── Open edges (red) ─────────────────────────
  if (analysis.edges.openEdgeCount > 0) {
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(analysis.edges.openEdges, 3));
    const edgeMat = new THREE.LineBasicMaterial({ color: 0xf87171, linewidth: 2 });
    scene.add(new THREE.LineSegments(edgeGeo, edgeMat));
  }

  // ── Fit camera to bounding box ───────────────
  const box = new THREE.Box3().setFromObject(meshObj);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  camera.position.copy(center).add(new THREE.Vector3(0, 0, maxDim * 2.2));
  camera.near = maxDim * 0.001;
  camera.far = maxDim * 100;
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();

  // ── Resize handling ──────────────────────────
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== w || canvas.height !== h) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  // ── Render loop ──────────────────────────────
  let rafId = 0;
  function animate() {
    rafId = requestAnimationFrame(animate);
    resize();
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  // Return dispose function
  return () => {
    cancelAnimationFrame(rafId);
    controls.dispose();
    renderer.dispose();
    geo.dispose();
    mat.dispose();
  };
}
