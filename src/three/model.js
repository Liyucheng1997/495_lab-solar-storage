import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

export async function loadModel(url) {
  const { scene } = await loader.loadAsync(url);
  const materials = new Map();
  scene.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = obj.receiveShadow = true;
    const m = obj.material;
    materials.set(m.name, m);
    if (m.map) m.map.anisotropy = 8;
  });
  return { model: scene, materials };
}
