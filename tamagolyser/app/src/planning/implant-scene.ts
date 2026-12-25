import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { type ImplantSpec } from './implant-library.js';

export interface ImplantPlacement {
  id: string;
  implant: ImplantSpec;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  mesh: THREE.Mesh;
}

export interface ImplantSceneHandle {
  addImplant(spec: ImplantSpec, position: THREE.Vector3): ImplantPlacement;
  removeImplant(id: string): void;
  selectImplant(id: string | null): void;
  getPlacements(): ImplantPlacement[];
  setMode(mode: 'translate' | 'rotate'): void;
  dispose(): void;
}

export function attachImplantControls(
  camera: THREE.Camera,
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  orbitControls: { enabled: boolean },
  onSelect: (id: string | null) => void,
): ImplantSceneHandle {
  const placements = new Map<string, ImplantPlacement>();
  let selectedId: string | null = null;

  const transformCtrl = new TransformControls(camera, renderer.domElement);
  transformCtrl.setMode('translate');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  scene.add(transformCtrl as any);

  transformCtrl.addEventListener('dragging-changed', (event) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const e = event as any;
    orbitControls.enabled = !e.value;
    if (!e.value && selectedId) {
      const p = placements.get(selectedId);
      if (p) {
        p.position.copy(p.mesh.position);
        p.quaternion.copy(p.mesh.quaternion);
      }
    }
  });

  function selectImplant(id: string | null) {
    if (selectedId) {
      const prev = placements.get(selectedId);
      if (prev) {
        (prev.mesh.material as THREE.MeshPhongMaterial).emissive.setHex(0x000000);
        const wm = prev.mesh.getObjectByName('wireframe');
        if (wm) prev.mesh.remove(wm);
      }
    }

    selectedId = id;
    if (!id) {
      transformCtrl.detach();
      onSelect(null);
      return;
    }

    const p = placements.get(id);
    if (!p) return;

    (p.mesh.material as THREE.MeshPhongMaterial).emissive.setHex(0x441100);

    const wireGeo = new THREE.WireframeGeometry(p.mesh.geometry);
    const wireMat = new THREE.LineBasicMaterial({ color: 0xff6b35, transparent: true, opacity: 0.6 });
    const wire = new THREE.LineSegments(wireGeo, wireMat);
    wire.name = 'wireframe';
    p.mesh.add(wire);

    transformCtrl.attach(p.mesh);
    onSelect(id);
  }

  function addImplant(spec: ImplantSpec, position: THREE.Vector3): ImplantPlacement {
    const id = crypto.randomUUID();
    const geo = new THREE.CylinderGeometry(spec.diameter / 2, spec.diameter / 2, spec.length, 32);
    const mat = new THREE.MeshPhongMaterial({
      color: 0xff6b35,
      transparent: true,
      opacity: 0.85,
      shininess: 80,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(position);
    mesh.name = `implant-${id}`;
    scene.add(mesh);

    const placement: ImplantPlacement = {
      id,
      implant: spec,
      position: position.clone(),
      quaternion: new THREE.Quaternion(),
      mesh,
    };
    placements.set(id, placement);
    selectImplant(id);
    return placement;
  }

  function removeImplant(id: string) {
    const p = placements.get(id);
    if (!p) return;
    if (selectedId === id) {
      transformCtrl.detach();
      selectedId = null;
      onSelect(null);
    }
    scene.remove(p.mesh);
    p.mesh.geometry.dispose();
    (p.mesh.material as THREE.Material).dispose();
    placements.delete(id);
  }

  function getPlacements(): ImplantPlacement[] {
    return [...placements.values()];
  }

  function setMode(mode: 'translate' | 'rotate') {
    transformCtrl.setMode(mode);
  }

  function dispose() {
    transformCtrl.detach();
    transformCtrl.dispose();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    scene.remove(transformCtrl as any);
    for (const [id] of placements) removeImplant(id);
  }

  return { addImplant, removeImplant, selectImplant, getPlacements, setMode, dispose };
}
