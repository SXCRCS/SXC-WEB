import { BufferGeometry, Camera, Color, Group, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, Raycaster, Vector3 } from 'three';

/** Effective size in CSS pixels; independent of the GPU texture supersampling factor. */
export type PlanDensity = 'far' | 'middle' | 'near';
export function density(pitch: number, last?: PlanDensity): PlanDensity {
  if (last === 'far' && pitch < 28) return 'far';
  if (last === 'near' && pitch >= 48) return 'near';
  if (last === 'middle' && pitch >= 20 && pitch < 56) return 'middle';
  return pitch < 24 ? 'far' : pitch < 52 ? 'middle' : 'near';
}

/** Detail geometry lives on the real device. Lower levels borrow only its pose, tint and visibility.
 * null means decorative and omitted; an original buffer can also be reused as a cheaper batched draw. */
export type LodPart = [Mesh, BufferGeometry | null, BufferGeometry | null];
type Row = { group: Object3D; parts: LodPart[]; keep: () => boolean; level?: PlanDensity };

class Pool {
  private mesh: InstancedMesh;
  private n = 0;
  private dirty = false;
  capacity = 0;
  constructor(private parent: Group, private geom: BufferGeometry, private material: MeshBasicMaterial) {}

  put(source: Mesh): void {
    if (!this.mesh) {
      this.mesh = new InstancedMesh(this.geom, this.material, this.capacity);
      this.mesh.frustumCulled = false;
      this.mesh.setColorAt(0, new Color(0xffffff));
      this.parent.add(this.mesh);
    }
    const index = this.n++, matrix = this.mesh.instanceMatrix.array, world = source.matrixWorld;
    for (let i = 0; i < 16; i++) {
      if (matrix[16 * index + i] !== Math.fround(world.elements[i])) {
        this.mesh.setMatrixAt(index, world);
        this.dirty = true;
        break;
      }
    }
    const c = (source.material as MeshBasicMaterial).color;
    const t = this.mesh.instanceColor.array, offset = 3 * index;
    if (t[offset] !== Math.fround(c.r) || t[offset + 1] !== Math.fround(c.g) || t[offset + 2] !== Math.fround(c.b)) {
      this.mesh.setColorAt(index, c);
      this.dirty = true;
    }
  }

  flush(): void {
    if (!this.mesh) return;
    this.mesh.visible = this.n > 0;
    this.mesh.count = this.n;
    if (this.dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.needsUpdate = true;
    }
    this.dirty = false;
    this.n = 0;
  }

  dispose(): void {
    if (this.mesh) {
      this.parent.remove(this.mesh);
      this.mesh.dispose();
    }
  }
}

export class PlanLod {
  private readonly rows: Row[] = [];
  private readonly pools = new Map<BufferGeometry, Pool>();
  private readonly point = new Vector3();
  private readonly root = new Group();
  private readonly base = new MeshBasicMaterial({ vertexColors: true });
  private readonly coarseFloors: { near: Mesh; far: Mesh; level?: PlanDensity }[] = [];
  private readonly detailLayer = 31;

  constructor(parent: Group) { parent.add(this.root); }

  add(group: Object3D, parts: LodPart[], keep: () => boolean): void {
    this.rows.push({ group, parts, keep });
    for (const [, middle, far] of parts) {
      for (const geometry of new Set([middle, far])) {
        if (!geometry) continue;
        if (!this.pools.has(geometry)) this.pools.set(geometry, new Pool(this.root, geometry, this.base));
        this.pools.get(geometry).capacity++;
      }
    }
  }

  floor(near: Mesh, far: Mesh): void {
    far.visible = false;
    this.coarseFloors.push({ near, far });
  }

  /** Called after Three updated world matrices, before the next draw. No DOM reads per instance. */
  update(camera: Camera, height: number, step: number): void {
    if (!height) return;
    const scale = camera.projectionMatrix.elements[5] * height * .5 * step;
    const size = (object: Object3D) => {
      this.point.setFromMatrixPosition(object.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      return scale / Math.max(.1, -this.point.z + camera.projectionMatrix.elements[7] * this.point.y);
    };
    for (const row of this.rows) {
      const next = row.keep() ? 'near' : density(size(row.group), row.level);
      for (const [source, middle, far] of row.parts) {
        // Raycast the original contours even in the distance. Don't rewrite visible, load, state or IDs.
        if (next !== row.level) source.layers.set(next === 'near' ? 0 : this.detailLayer);
        if (next === 'near') continue;
        const geometry = next === 'middle' ? middle : far;
        if (!geometry) continue;
        let visible = true;
        for (let p: Object3D = source; p; p = p.parent) {
          if (!p.visible) { visible = false; break; }
        }
        if (visible) this.pools.get(geometry).put(source);
      }
      row.level = next;
    }
    for (const pool of this.pools.values()) pool.flush();
    const top = this.coarseFloors[this.coarseFloors.length - 1];
    const stacked = this.coarseFloors.length > 4 && this.coarseFloors.every(floor => floor.near.parent.visible);
    for (const floor of this.coarseFloors) {
      floor.level = density(size(floor.near), floor.level);
      floor.far.visible = floor.level === 'far' || (stacked && floor !== top && floor.level !== 'near');
      floor.near.visible = !floor.far.visible;
    }
  }

  intersections(raycaster: Raycaster, targets: Object3D[]) {
    const mask = raycaster.layers.mask;
    try {
      raycaster.layers.enable(this.detailLayer);
      return raycaster.intersectObjects(targets, true);
    } finally {
      raycaster.layers.mask = mask;
    }
  }

  /** Include unused proxy buffers too: some LODs may never have been uploaded. */
  dispose(geometries: Set<BufferGeometry>): void {
    this.pools.forEach((pool, geometry) => {
      geometries.add(geometry);
      pool.dispose();
    });
    this.root.parent?.remove(this.root);
    this.base.dispose();
  }
}
