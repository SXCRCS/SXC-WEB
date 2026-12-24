import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Matrix3, Matrix4, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TRANSFER_TOP } from './machine-model';

export interface ScultaConveyorParts {
  bed: BufferGeometry;
  indicator: BufferGeometry;
  radius: number;
}

export interface ScultaLiftParts {
  guides: BufferGeometry;
  crown: BufferGeometry;
  indicator: BufferGeometry;
  car: BufferGeometry;
  transferLamp: BufferGeometry;
  station: (layer: number, includePlc: boolean) => BufferGeometry;
}

export interface ScultaForkRgvParts {
  body: BufferGeometry;
  forkBase: BufferGeometry;
  forkMid: BufferGeometry;
  forkTop: BufferGeometry;
  indicator: BufferGeometry;
  top: number;
  forkCenterZ: number;
}

export interface ScultaScannerParts {
  body: BufferGeometry;
  indicator: BufferGeometry;
  laserFan: BufferGeometry;
  laserBeam: BufferGeometry;
  strobe: BufferGeometry;
}

const CONVEYOR_URL = 'assets/models/conveyor-line.glb';
const TRANSFER_URL = 'assets/models/pop-up-transfer.glb';
const DISPENSER_URL = 'assets/models/pallet-dispenser.glb';
const FORK_RGV_URL = 'assets/models/rgv-single-fork-kit.glb';
const LIFTER_URL = 'assets/models/vertical-lifter-kit.glb';
const SCANNER_URL = 'assets/models/barcode-scanner.glb';
const FLOOR_Y = -1.30;
const SCULTA_TRANSFER_Y = 0.850;
const SY_MACHINE = (TRANSFER_TOP - FLOOR_Y) / SCULTA_TRANSFER_Y; // 2.42 / 0.85 ≈ 2.847

// Overhead scanner bridge nodes omitted in warehouse runtime so tall cargo boxes never clip.
const CONVEYOR_SKIP = new Set([
  'portal_arch', 'portal_spine', 'portal_led_f', 'portal_led_b', 'scanner_pod', 'scanner_lens'
]);

const loaderCache = new Map<string, Promise<Object3D>>();

function loadGlbRoot(url: string): Promise<Object3D> {
  let promise = loaderCache.get(url);
  if (!promise) {
    promise = new Promise((resolve, reject) => {
      new GLTFLoader().load(url, gltf => {
        gltf.scene.updateMatrixWorld(true);
        resolve(gltf.scene);
      }, undefined, err => {
        loaderCache.delete(url);
        reject(err);
      });
    });
    loaderCache.set(url, promise);
  }
  return promise;
}

class BakedBatch {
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
    dark: boolean,
    preserveVertexColor = false
  ): void {
    const posAttr = src.getAttribute('position');
    if (!posAttr) return;
    let normAttr = src.getAttribute('normal');
    if (!normAttr) {
      src.computeVertexNormals();
      normAttr = src.getAttribute('normal');
    }

    const start = this.pos.length / 3;
    const vertexColor = preserveVertexColor ? src.getAttribute('color') : undefined;
    const color = new Color(), tint = new Color();
    const v = new Vector3();
    const n = new Vector3();

    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
      this.pos.push(v.x, v.y, v.z);

      color.copy(baseColor);
      if (vertexColor) color.multiply(tint.setRGB(vertexColor.getX(i),vertexColor.getY(i),vertexColor.getZ(i)));
      if (unlit) {
        this.col.push(color.r, color.g, color.b);
        continue;
      }

      n.fromBufferAttribute(normAttr, i).applyMatrix3(normalMatrix).normalize();
      const key = Math.max(0, n.dot(lightDir));
      const up = Math.max(0, n.y);
      const ambient = dark ? 0.56 : 0.64;
      const diffuse = 0.34 * key + 0.14 * up;
      const spec = metallic > 0.35 ? (0.14 + 0.18 * metallic) * Math.pow(key, 6) : 0;
      const shade = Math.min(1.18, ambient + diffuse);
      const lift = dark ? 0.045 : 0.025;
      this.col.push(
        Math.min(1, color.r * shade + spec * 0.92 + lift * up),
        Math.min(1, color.g * shade + spec * 0.97 + lift * up * 1.15),
        Math.min(1, color.b * shade + spec * 1.05 + lift * up * 1.35)
      );
    }

    const index = src.index;
    if (index) {
      for (let i = 0; i < index.count; i++) this.idx.push(start + index.getX(i));
    } else {
      for (let i = 0; i < posAttr.count; i++) this.idx.push(start + i);
    }
  }

  /** Append a small axis-aligned solid block (for crisp engraved floor digits on lift stations). */
  appendBox(
    cx: number, cy: number, cz: number,
    sx: number, sy: number, sz: number,
    color: Color, unlit: boolean, lightDir: Vector3, dark: boolean
  ): void {
    const m = new Matrix4().makeTranslation(cx, cy, cz).multiply(new Matrix4().makeScale(sx, sy, sz));
    const nm = new Matrix3().getNormalMatrix(m);
    this.append(UNIT_BOX, m, nm, color, 0.2, unlit, lightDir, dark);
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

const UNIT_BOX = new BoxGeometry(1, 1, 1);

function materialVisual(mat: MeshStandardMaterial | undefined, dark: boolean): { color: Color; metallic: number; unlit: boolean } {
  const name = mat?.name || '';
  if (name === 'led_cyan' || name === 'crown_indicator' || name === 'car_transfer_lamp') {
    return { color: new Color(dark ? '#18f5ff' : '#00d2ff'), metallic: 0, unlit: true };
  }
  if (name === 'tinted_glass') {
    return { color: new Color(dark ? '#1a324d' : '#355675'), metallic: 0.45, unlit: false };
  }
  if (name === 'hmi_glass') {
    return { color: new Color(dark ? '#0a1a2e' : '#162d47'), metallic: 0.35, unlit: false };
  }
  if (name === 'optical_glass') {
    return { color: new Color(dark ? '#112842' : '#1e3c5c'), metallic: 0.45, unlit: false };
  }
  const color = new Color().copy(mat?.color ?? new Color(1, 1, 1)).convertLinearToSRGB();
  const metallic = typeof mat?.metalness === 'number' ? mat.metalness : 0.4;
  return { color, metallic, unlit: false };
}

interface SubtreeTarget {
  batch: BakedBatch;
  overrideWhite?: boolean;
  overrideColor?: Color;
  overrideMetallic?: number;
  overrideUnlit?: boolean;
}

function appendSubtree(
  node: Object3D | null | undefined,
  fit: Matrix4,
  lightDir: Vector3,
  dark: boolean,
  route: (mesh: Mesh, matName: string) => SubtreeTarget | null
): void {
  if (!node) return;
  const world = new Matrix4();
  const normalMat = new Matrix3();
  const white = new Color(1, 1, 1);

  node.traverse(obj => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial | undefined;
    const matName = mat?.name || '';
    const target = route(mesh, matName);
    if (!target) return;

    world.multiplyMatrices(fit, mesh.matrixWorld);
    normalMat.getNormalMatrix(world);

    if (target.overrideWhite) {
      target.batch.append(mesh.geometry, world, normalMat, white, 0, true, lightDir, dark);
    } else if (target.overrideColor) {
      target.batch.append(
        mesh.geometry, world, normalMat,
        target.overrideColor,
        target.overrideMetallic ?? 0,
        target.overrideUnlit ?? true,
        lightDir, dark
      );
    } else {
      const vis = materialVisual(mat, dark);
      target.batch.append(mesh.geometry, world, normalMat, vis.color, vis.metallic, vis.unlit, lightDir, dark);
    }
  });
}

/**
 * Loads the Sculta smart roller conveyor GLB and maps it into Plan3D local equipment coordinates:
 * X = w, Z = d (+Z toward transfer port), feet at Y = -1.30, roller crown at Y = TRANSFER_TOP (1.12).
 */
/** Station profile authored in Sculta. No decoded feedback is baked into its status lamp. */
export async function loadScultaCharger(size: number, light: Vector3, dark: boolean): Promise<BufferGeometry> {
  const root = await loadGlbRoot('assets/models/side-charger.glb');
  const fit = new Matrix4().makeScale(size,size,size);
  const model = new BakedBatch();
  // Sculta describes this cabinet using GLB vertex colors, rather than separate material slots.
  const m = new Matrix4(), normals = new Matrix3(), white = new Color(1,1,1);
  root.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    m.multiplyMatrices(fit, mesh.matrixWorld); normals.getNormalMatrix(m);
    model.append(mesh.geometry,m,normals,white,0.1,false,light,dark,true);
  });
  return model.build();
}

const JOIN_POS_Z_SKIP = new Set([
  'end_bumper_2', 'end_bumper_3', 'rubber_guard_2', 'rubber_guard_3', 'end_cross_1',
  'gate_post_0', 'gate_post_1', 'gate_fin_0', 'gate_fin_1'
]);
const JOIN_NEG_Z_SKIP = new Set([
  'end_bumper_0', 'end_bumper_1', 'rubber_guard_0', 'rubber_guard_1', 'end_cross_0'
]);
const DISPENSER_FIXED_GLOW = new Set([
  'id_text_front', 'id_text_rear', 'plc_hud1', 'plc_hud2', 'beacon_cyan'
]);
const DISPENSER_APRON_SKIP = new Set([
  ...CONVEYOR_SKIP,
  ...JOIN_NEG_Z_SKIP,
  'gate_post_0', 'gate_post_1', 'gate_fin_0', 'gate_fin_1', 'optical_lens_0', 'optical_lens_1'
]);

function isUnder(obj: Object3D, ancestor: Object3D | undefined): boolean {
  if (!ancestor) return false;
  for (let p: Object3D | null = obj; p; p = p.parent) {
    if (p === ancestor) return true;
  }
  return false;
}

export async function loadScultaConveyor(
  w: number,
  d: number,
  light: Vector3,
  dark: boolean,
  joinEnd: -1 | 0 | 1 = 0
): Promise<ScultaConveyorParts> {
  const root = await loadGlbRoot(CONVEYOR_URL);
  const spanD = joinEnd ? d + 0.65 : d;
  const shiftZ = joinEnd * 0.325;
  const sx = w / 1.42;
  const sz = spanD / 2.80;
  const sy = SY_MACHINE;

  // Sculta +Y (docking portal end) maps to -Z in glTF; rotate 180 deg around Y so +Z points to transfer port.
  const fit = new Matrix4()
    .makeTranslation(0, FLOOR_Y, shiftZ)
    .multiply(new Matrix4().makeScale(sx, sy, sz))
    .multiply(new Matrix4().makeRotationY(Math.PI));

  const lightDir = new Vector3(light.x, 1.35, light.z).normalize();
  const bed = new BakedBatch();
  const indicator = new BakedBatch();
  const joinSkip = joinEnd === 1 ? JOIN_POS_Z_SKIP : joinEnd === -1 ? JOIN_NEG_Z_SKIP : null;

  appendSubtree(root, fit, lightDir, dark, (mesh, matName) => {
    if (CONVEYOR_SKIP.has(mesh.name) || joinSkip?.has(mesh.name)) return null;
    if (matName === 'led_cyan') {
      return { batch: indicator, overrideWhite: true };
    }
    return { batch: bed };
  });

  return {
    bed: bed.build(),
    indicator: indicator.build(),
    radius: 0.038 * sy
  };
}

/**
 * Loads the Sculta embedded pop-up chain transfer GLB (1.42m W x 1.54m L, roller crown top Z = 0.850m),
 * elevating lift_stage above the roller bed so pop-up chains, 12-tooth sprockets, and light strips read cleanly in 3D.
 */
export async function loadScultaTransfer(
  w: number,
  d: number,
  light: Vector3,
  dark: boolean,
  joinEnd: -1 | 0 | 1 = 0
): Promise<ScultaConveyorParts> {
  const root = await loadGlbRoot(TRANSFER_URL);
  const spanD = joinEnd ? d + 0.65 : d;
  const shiftZ = joinEnd * 0.325;
  const sx = w / 1.42;
  const sz = spanD / 1.54;
  const sy = SY_MACHINE;

  const fit = new Matrix4()
    .makeTranslation(0, FLOOR_Y, shiftZ)
    .multiply(new Matrix4().makeScale(sx, sy, sz))
    .multiply(new Matrix4().makeRotationY(Math.PI));
  const liftFit = new Matrix4().makeTranslation(0, 0.22, 0).multiply(fit);

  const lightDir = new Vector3(light.x, 1.35, light.z).normalize();
  const bed = new BakedBatch();
  const indicator = new BakedBatch();
  const joinSkip = joinEnd === 1 ? JOIN_POS_Z_SKIP : joinEnd === -1 ? JOIN_NEG_Z_SKIP : null;
  const cyanGlow = new Color(dark ? '#18f5ff' : '#00d8ff');
  const amberSprocket = new Color('#ffae19');
  const liftStage = root.getObjectByName('lift_stage');

  appendSubtree(root, fit, lightDir, dark, (mesh, matName) => {
    if (isUnder(mesh, liftStage) || joinSkip?.has(mesh.name)) return null;
    if (mesh.name.startsWith('ychev_')) {
      return { batch: bed, overrideColor: cyanGlow, overrideUnlit: true };
    }
    if (matName === 'led_cyan') {
      return { batch: indicator, overrideWhite: true };
    }
    return { batch: bed };
  });

  appendSubtree(liftStage, liftFit, lightDir, dark, mesh => {
    if (mesh.name.startsWith('beam_led_')) {
      return { batch: bed, overrideColor: cyanGlow, overrideUnlit: true };
    }
    if (mesh.name.startsWith('sprocket_') && !mesh.name.startsWith('sprocket_hub_')) {
      return { batch: bed, overrideColor: amberSprocket, overrideMetallic: 0.4, overrideUnlit: false };
    }
    return { batch: bed };
  });

  return {
    bed: bed.build(),
    indicator: indicator.build(),
    radius: 0.038 * sy
  };
}

/**
 * Loads the Sculta automatic pallet dispenser GLB (1.86m W x 1.66m D, roller crown top Z = 0.850m)
 * placed at the rear (-Z) end of the station with its open exit facing +Z, plus a seamless
 * front outfeed roller apron when the station depth exceeds the dispenser footprint.
 */
export async function loadScultaDispenser(
  w: number,
  d: number,
  light: Vector3,
  dark: boolean
): Promise<ScultaConveyorParts> {
  const root = await loadGlbRoot(DISPENSER_URL);
  const sXZ = Math.min(w / 1.86, d / 1.66);
  const sy = SY_MACHINE;
  const dispD = 1.66 * sXZ;
  const dispZ = -d / 2 + dispD / 2;

  // Sculta -Y (open pallet exit, PD-01 plaque, gliding bottom pallet) maps to glTF +Z with zero Y rotation.
  const dispFit = new Matrix4()
    .makeTranslation(0, FLOOR_Y, dispZ)
    .multiply(new Matrix4().makeScale(sXZ, sy, sXZ));

  const lightDir = new Vector3(light.x, 1.35, light.z).normalize();
  const bed = new BakedBatch();
  const indicator = new BakedBatch();
  const cyanGlow = new Color(dark ? '#18f5ff' : '#00d8ff');

  appendSubtree(root, dispFit, lightDir, dark, (mesh, matName) => {
    if (DISPENSER_FIXED_GLOW.has(mesh.name)) {
      return { batch: bed, overrideColor: cyanGlow, overrideUnlit: true };
    }
    if (matName === 'led_cyan') {
      return { batch: indicator, overrideWhite: true };
    }
    return { batch: bed };
  });

  if (d > dispD + 1.0) {
    const conveyorRoot = await loadGlbRoot(CONVEYOR_URL);
    const zStart = -d / 2 + dispD - 0.25;
    const zEnd = d / 2;
    const apronD = zEnd - zStart;
    const apronZ = (zStart + zEnd) / 2;
    const apronW = 1.42 * sXZ;
    const apronFit = new Matrix4()
      .makeTranslation(0, FLOOR_Y, apronZ)
      .multiply(new Matrix4().makeScale(apronW / 1.42, sy, apronD / 2.80))
      .multiply(new Matrix4().makeRotationY(Math.PI));

    appendSubtree(conveyorRoot, apronFit, lightDir, dark, (mesh, matName) => {
      if (DISPENSER_APRON_SKIP.has(mesh.name)) return null;
      if (matName === 'led_cyan') {
        return { batch: indicator, overrideWhite: true };
      }
      return { batch: bed };
    });
  }

  return {
    bed: bed.build(),
    indicator: indicator.build(),
    radius: 0.038 * sy
  };
}

/**
 * Loads the Sculta modular single-fork RGV kit (skipping kit_track_* because the rail track is drawn
 * procedurally like shuttle tracks), mapping wheels onto rail top and fork deck to TRANSFER_TOP = 1.12.
 */
export async function loadScultaForkRgv(
  w: number,
  d: number,
  light: Vector3,
  dark: boolean
): Promise<ScultaForkRgvParts> {
  const root = await loadGlbRoot(FORK_RGV_URL);
  const sx = w / 1.44;
  const sz = d / 2.04;
  const sy = SY_MACHINE;
  const lightDir = new Vector3(light.x, 1.35, light.z).normalize();

  // Center vehicle along Y (kit spans Y in [-0.96, +1.16], center +0.10 -> shift -0.10 before Y-up mapping).
  const fit = new Matrix4()
    .makeTranslation(0, FLOOR_Y, 0)
    .multiply(new Matrix4().makeScale(sx, sy, sz))
    .multiply(new Matrix4().makeRotationY(Math.PI))
    .multiply(new Matrix4().makeTranslation(0, 0, 0.10));

  const body = new BakedBatch();
  const forkBase = new BakedBatch();
  const forkMid = new BakedBatch();
  const forkTop = new BakedBatch();
  const indicator = new BakedBatch();
  const findGroup = (name: string): Object3D | undefined => root.getObjectByName(name);

  appendSubtree(findGroup('kit_chassis'), fit, lightDir, dark, () => ({ batch: body }));
  appendSubtree(findGroup('kit_lift'), fit, lightDir, dark, () => ({ batch: forkBase }));
  // Telescoping inner chrome hydraulic piston rods tucked inside kit_chassis lift_rods at rest.
  const pistonSteel = new Color('#c2d3e5');
  for (const rx of [-0.48, 0.48]) {
    for (const ry of [-0.58, 0.26]) {
      forkBase.appendBox(
        -rx * sx,
        0.5725 * sy + FLOOR_Y,
        (ry - 0.10) * sz,
        0.038 * sx,
        0.125 * sy,
        0.038 * sz,
        pistonSteel,
        false,
        lightDir,
        dark
      );
    }
  }
  appendSubtree(findGroup('kit_fork_mid'), fit, lightDir, dark, () => ({ batch: forkMid }));
  appendSubtree(findGroup('kit_fork_top'), fit, lightDir, dark, () => ({ batch: forkTop }));
  appendSubtree(findGroup('kit_led'), fit, lightDir, dark, () => ({ batch: indicator, overrideWhite: true }));

  const forkTopGeom = forkTop.build();
  forkTopGeom.computeBoundingBox();
  const forkCenterZ = forkTopGeom.boundingBox
    ? (forkTopGeom.boundingBox.min.z + forkTopGeom.boundingBox.max.z) / 2
    : -0.26 * sz;

  return {
    body: body.build(),
    forkBase: forkBase.build(),
    forkMid: forkMid.build(),
    forkTop: forkTopGeom,
    indicator: indicator.build(),
    top: TRANSFER_TOP,
    forkCenterZ
  };
}

/**
 * Loads the modular Sculta 3-level vertical lifter kit GLB and returns dynamic sub-assemblies
 * matching MonitorPlan3D._buildLift (supports arbitrary floor counts, spread mode, solo mode, and live carriage lift).
 */
export async function loadScultaLift(
  w: number,
  d: number,
  light: Vector3,
  dark: boolean
): Promise<ScultaLiftParts> {
  const root = await loadGlbRoot(LIFTER_URL);
  const sx = w / 1.86;
  const sz = d / 1.64;
  const sy = SY_MACHINE;
  const lightDir = new Vector3(light.x, 1.35, light.z).normalize();

  const findGroup = (name: string): Object3D | undefined => root.getObjectByName(name);

  // 1. Guides (normalized Y in [0, 1], dynamically scaled by guides.scale.y in Plan3D)
  const guidesFit = new Matrix4().makeScale(sx, 1, sz);
  const guidesBatch = new BakedBatch();
  appendSubtree(findGroup('kit_guides'), guidesFit, lightDir, dark, () => ({ batch: guidesBatch }));

  // 2. Overhead hoist crown (placed at this._y(high) + head)
  const crownFit = new Matrix4().makeScale(sx, sy * 1.12, sz);
  const crownBatch = new BakedBatch();
  const indicatorBatch = new BakedBatch();
  appendSubtree(findGroup('kit_crown'), crownFit, lightDir, dark, (_mesh, matName) => {
    if (matName === 'crown_indicator') return { batch: indicatorBatch, overrideWhite: true };
    return { batch: crownBatch };
  });

  // 3. High-speed lifting carriage (roller crown top at exact TRANSFER_TOP = 1.12)
  const carFit = new Matrix4().makeTranslation(0, FLOOR_Y, 0).multiply(new Matrix4().makeScale(sx, sy, sz));
  const carBatch = new BakedBatch();
  const lampBatch = new BakedBatch();
  appendSubtree(findGroup('kit_car'), carFit, lightDir, dark, (_mesh, matName) => {
    if (matName === 'car_transfer_lamp') return { batch: lampBatch, overrideWhite: true };
    return { batch: carBatch };
  });

  // 4. Per-floor station factory (floor 1 optionally attaches the ground-level Edge-PLC cabinet + glowing 7-seg floor digits)
  const stationFit = new Matrix4().makeTranslation(0, FLOOR_Y, 0).multiply(new Matrix4().makeScale(sx, sy, sz));
  const digits = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  const plaqueDark = new Color('#141b26');
  const plaqueAmber = new Color('#ffad1f');
  const digitCyan = new Color(dark ? '#18f5ff' : '#00dcff');

  const stationCache = new Map<string, BufferGeometry>();
  const station = (layer: number, includePlc: boolean): BufferGeometry => {
    const key = `${layer}:${includePlc ? 1 : 0}`;
    const cached = stationCache.get(key);
    if (cached) return cached;
    const batch = new BakedBatch();
    appendSubtree(findGroup('kit_station'), stationFit, lightDir, dark, () => ({ batch }));
    if (includePlc) {
      appendSubtree(findGroup('kit_plc'), stationFit, lightDir, dark, () => ({ batch }));
    }
    // Crisp glowing cyan 7-segment floor level plaque ("01", "02", "03"...) on both outer flanks
    const text = String(layer).padStart(2, '0');
    const yMid = 2.45;
    const zMid = -0.22 * d;
    for (const s of [-1, 1]) {
      const x = s * (0.495 * w);
      batch.appendBox(x, yMid, zMid, 0.14, 1.55, 2.35, plaqueDark, false, lightDir, dark);
      batch.appendBox(x + s * 0.075, yMid, zMid + s * 1.02, 0.06, 1.48, 0.16, plaqueAmber, true, lightDir, dark);
      for (let i = 0; i < text.length; i++) {
        const segs = digits[Number(text[i])] || '';
        const stroke = (ch: string, a: number, b: number, vertical = false) => {
          if (!segs.includes(ch)) return;
          batch.appendBox(
            x + s * 0.085,
            yMid + b,
            zMid - s * ((i - 0.5) * 0.88 + a + 0.08),
            0.05,
            vertical ? 0.44 : 0.11,
            vertical ? 0.11 : 0.52,
            digitCyan,
            true,
            lightDir,
            dark
          );
        };
        stroke('a', 0, 0.50); stroke('g', 0, 0); stroke('d', 0, -0.50);
        stroke('b', 0.26, 0.25, true); stroke('c', 0.26, -0.25, true);
        stroke('f', -0.26, 0.25, true); stroke('e', -0.26, -0.25, true);
      }
    }
    const built = batch.build();
    stationCache.set(key, built);
    return built;
  };

  return {
    guides: guidesBatch.build(),
    crown: crownBatch.build(),
    indicator: indicatorBatch.build(),
    car: carBatch.build(),
    transferLamp: lampBatch.build(),
    station
  };
}

/**
 * Loads the Sculta fixed-mount industrial barcode scanner GLB (0.42m W x 0.48m D pedestal, 1.56m H,
 * optical head at Z = 1.22m aiming +Y toward conveyor pallets) and splits static chassis, state LEDs,
 * volumetric laser fan, focal scan-line beam, and strobe beacon for live scanning flash animation.
 */
export async function loadScultaScanner(
  w: number,
  d: number,
  light: Vector3,
  dark: boolean
): Promise<ScultaScannerParts> {
  const root = await loadGlbRoot(SCANNER_URL);
  const sXZ = Math.min(Math.max(Math.min(w / 0.44, d / 0.50), 2.4), 5.6);
  const sy = SY_MACHINE;

  // Sculta +Y (scanning optical direction) maps to -Z in glTF; rotate 180 deg around Y so +Z points along item.pos.d.
  const fit = new Matrix4()
    .makeTranslation(0, FLOOR_Y, 0)
    .multiply(new Matrix4().makeScale(sXZ, sy, sXZ))
    .multiply(new Matrix4().makeRotationY(Math.PI));

  const lightDir = new Vector3(light.x, 1.35, light.z).normalize();
  const body = new BakedBatch();
  const indicator = new BakedBatch();
  const laserFan = new BakedBatch();
  const laserBeam = new BakedBatch();
  const strobe = new BakedBatch();

  const indicatorGroup = root.getObjectByName('indicator');
  const fanGroup = root.getObjectByName('laser_fan');
  const beamGroup = root.getObjectByName('laser_beam');
  const strobeGroup = root.getObjectByName('strobe');

  appendSubtree(root, fit, lightDir, dark, (mesh, matName) => {
    if (matName === 'laser_fan' || isUnder(mesh, fanGroup)) {
      return { batch: laserFan, overrideWhite: true };
    }
    if (matName === 'laser_core' || isUnder(mesh, beamGroup)) {
      return { batch: laserBeam, overrideWhite: true };
    }
    if (matName === 'scan_strobe' || isUnder(mesh, strobeGroup)) {
      return { batch: strobe, overrideWhite: true };
    }
    if (matName === 'status_led' || isUnder(mesh, indicatorGroup)) {
      return { batch: indicator, overrideWhite: true };
    }
    return { batch: body };
  });

  return {
    body: body.build(),
    indicator: indicator.build(),
    laserFan: laserFan.build(),
    laserBeam: laserBeam.build(),
    strobe: strobe.build()
  };
}
