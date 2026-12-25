import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { ParsedMesh } from '../stl/parser.js';
import type { MeshAnalysis } from '../stl/analyze.js';

export interface ViewerHandle {
  dispose: () => void;
  camera: THREE.Camera;
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  orbitControls: OrbitControls;
  meshCenter: THREE.Vector3;
}

export function initViewer(canvas: HTMLCanvasElement, mesh: ParsedMesh, analysis: MeshAnalysis): ViewerHandle {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x060810, 1);

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(45, canvas.clientWidth / canvas.clientHeight, 0.01, 10000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;

  // ── Mesh ──────────────────────────────────────
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0x334466,
    roughness: 0.4,
    metalness: 0.3,
    side: THREE.DoubleSide,
  });
  const meshObj = new THREE.Mesh(geo, mat);
  scene.add(meshObj);

  // ── Lights ────────────────────────────────────
  scene.add(new THREE.AmbientLight(0x334466, 0.8));
  const dir = new THREE.DirectionalLight(0x00dcff, 1.4);
  dir.position.set(1, 2, 1.5);
  scene.add(dir);
  const fill = new THREE.DirectionalLight(0x334466, 0.5);
  fill.position.set(-1, -1, -1);
  scene.add(fill);

  // ── Open edges (red) ─────────────────────────
  if (analysis.edges.openEdgeCount > 0) {
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(analysis.edges.openEdges, 3));
    const edgeMat = new THREE.LineBasicMaterial({ color: 0xff2255, linewidth: 2 });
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

  return {
    camera,
    scene,
    renderer,
    orbitControls: controls,
    meshCenter: center,
    dispose: () => {
      cancelAnimationFrame(rafId);
      controls.dispose();
      renderer.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}
