import { Box3, BufferGeometry, Color, Float32BufferAttribute, Matrix3, Matrix4, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface ScultaCarParts {
  body: BufferGeometry;
  casing: BufferGeometry;
  led: BufferGeometry;
  deck: number;
  lift: number;
}

const MODEL_URL = 'assets/models/four-way-shuttle.glb';
const HEIGHT_BOOST = 1.20;
const DECK_RATIO = 0.965;

let templatePromise: Promise<{ root: Object3D; box: Box3 }> | null = null;

function loadTemplate(): Promise<{ root: Object3D; box: Box3 }> {
  if (!templatePromise) {
    templatePromise = new Promise((resolve, reject) => {
      new GLTFLoader().load(MODEL_URL, gltf => {
        const root = gltf.scene;
        root.updateMatrixWorld(true);
        const box = new Box3().setFromObject(root);
        resolve({ root, box });
      }, undefined, err => {
        templatePromise = null;
        reject(err);
      });
    });
  }
  return templatePromise;
}

class MeshBatch {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];

  append(
    src: BufferGeometry,
    matrix: Matrix4,
    normalMatrix: Matrix3,
    baseColor: Color,
    metallic: number,
    unlit: boolean,
    lightDir: Vector3,
    dark: boolean
  ): void {
    const posAttr = src.getAttribute('position');
    if (!posAttr) return;
    let normAttr = src.getAttribute('normal');
    if (!normAttr) {
      src.computeVertexNormals();
      normAttr = src.getAttribute('normal');
    }

    const start = this.pos.length / 3;
    const v = new Vector3();
    const n = new Vector3();

    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
      this.pos.push(v.x, v.y, v.z);

      if (unlit) {
        this.col.push(baseColor.r, baseColor.g, baseColor.b);
        continue;
      }

      n.fromBufferAttribute(normAttr, i).applyMatrix3(normalMatrix).normalize();
      const key = Math.max(0, n.dot(lightDir));
      const up = Math.max(0, n.y);
      const ambient = dark ? 0.56 : 0.64;
      const diffuse = 0.34 * key + 0.14 * up;
      const spec = metallic > 0.35 ? (0.14 + 0.18 * metallic) * Math.pow(key, 6) : 0;
      const shade = Math.min(1.18, ambient + diffuse);
      // Slight cool rim lift so dark titanium chamfers stay crisp in unlit warehouse view
      const lift = dark ? 0.045 : 0.025;
      const r = Math.min(1, baseColor.r * shade + spec * 0.92 + lift * up);
      const g = Math.min(1, baseColor.g * shade + spec * 0.97 + lift * up * 1.15);
      const b = Math.min(1, baseColor.b * shade + spec * 1.05 + lift * up * 1.35);
      this.col.push(r, g, b);
    }

    const index = src.index;
    if (index) {
      for (let i = 0; i < index.count; i++) this.idx.push(start + index.getX(i));
    } else {
      for (let i = 0; i < posAttr.count; i++) this.idx.push(start + i);
    }
  }

  build(): BufferGeometry {
    const geom = new BufferGeometry();
    geom.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    geom.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    if (this.idx.length) geom.setIndex(this.idx);
    geom.computeBoundingSphere();
    return geom;
  }
}

/**
 * Loads the Sculta parametric four-way shuttle GLB once and bakes directional + metallic
 * studio shading into vertex colors for zero-light Three.js scenes (Plan3D).
 */
export async function loadScultaCar(
  w: number,
  d: number,
  along: boolean,
  light: Vector3,
  dark: boolean
): Promise<ScultaCarParts> {
  const { root, box } = await loadTemplate();
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());

  const spanX = Math.max(1e-4, along ? size.x : size.z);
  const spanZ = Math.max(1e-4, along ? size.z : size.x);
  const sx = w / spanX;
  const sz = d / spanZ;
  const sy = Math.min(sx, sz) * HEIGHT_BOOST;

  // Map glTF model to car local frame: centered in XZ, wheel bottoms flush at Y = 0
  const fit = new Matrix4()
    .makeScale(sx, sy, sz)
    .multiply(new Matrix4().makeRotationY(along ? 0 : Math.PI / 2))
    .multiply(new Matrix4().makeTranslation(-center.x, -box.min.y, -center.z));

  const lightDir = new Vector3(light.x, 1.35, light.z).normalize();
  const body = new MeshBatch();
  const casing = new MeshBatch();
  const led = new MeshBatch();

  const world = new Matrix4();
  const normalMat = new Matrix3();
  const white = new Color(1, 1, 1);
  const color = new Color();

  root.traverse(obj => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial | undefined;
    const matName = mat?.name || '';

    world.multiplyMatrices(fit, mesh.matrixWorld);
    normalMat.getNormalMatrix(world);

    if (matName === 'pearl_shell') {
      // Shaded in white so Plan3D._tint(stateColor) cleanly drives vehicle state color
      casing.append(mesh.geometry, world, normalMat, white, 0.25, false, lightDir, dark);
    } else if (matName === 'led_cyan') {
      // Pure bright unlit buffer, tinted per state (ice-cyan / error red / off when disabled)
      led.append(mesh.geometry, world, normalMat, white, 0, true, lightDir, dark);
    } else {
      color.copy(mat?.color ?? white).convertLinearToSRGB();
      const metallic = typeof mat?.metalness === 'number' ? mat.metalness : 0.4;
      body.append(mesh.geometry, world, normalMat, color, metallic, false, lightDir, dark);
    }
  });

  const lift = size.y * sy;
  const deck = lift * DECK_RATIO;

  return {
    body: body.build(),
    casing: casing.build(),
    led: led.build(),
    deck,
    lift
  };
}
