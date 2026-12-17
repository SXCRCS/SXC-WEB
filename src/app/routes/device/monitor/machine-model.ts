import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';

/**
 * Local equipment axes: X across, Y up, +Z toward the transfer port.
 * Geometry only. No network, movement decisions or invented load state.
 * The roller crown and the lift deck share the same transfer datum.
 */
export const TRANSFER_TOP = 1.12;
// One centre line per post across detailed, medium and proxy models.
const POST = .45;
const steel = '#bbd1e1', edge = '#e8f4fc', navy = '#213b56', deep = '#102940',
  channel = '#456180', slate = '#748fa9', safety = '#ffbd41', white = '#ffffff';

/** Combine geometry per independently moving assembly, not per bolt.
 * Bake a directional key and a cool ambient term into vertex colours, consistent with the
 * unlit warehouse. Models of the same size reuse their buffers within one scene.
 */
class Assembly {
  private readonly pts: number[] = [];
  private readonly rgb: number[] = [];
  private readonly indices: number[] = [];

  constructor(private primitives: { box: BufferGeometry; tube: BufferGeometry }) {}

  private append(geometry: BufferGeometry, color: string, x: number, y: number, z: number,
    w: number, h: number, d: number, rot: Euler): this {
    const q = new Quaternion().setFromEuler(rot);
    const m = new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(w, h, d));
    const v = new Vector3(), n = new Vector3(), base = new Color(color);
    const start = this.pts.length / 3, p = geometry.getAttribute('position'), normals = geometry.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      n.fromBufferAttribute(normals, i).applyQuaternion(q);
      const key = Math.max(0, -.55 * n.x + .79 * n.y - .27 * n.z);
      const light = .63 + .4 * key + .12 * Math.pow(key, 8);
      this.pts.push(v.x, v.y, v.z);
      this.rgb.push(Math.min(1, base.r * light), Math.min(1, base.g * light), Math.min(1, base.b * light));
    }
    const index = geometry.index;
    for (let i = 0; i < index.count; i++) this.indices.push(start + index.getX(i));
    return this;
  }

  block(color: string, x: number, y: number, z: number, w: number, h: number, d: number,
    rx = 0, ry = 0, rz = 0): this {
    return this.append(this.primitives.box, color, x, y, z, w, h, d, new Euler(rx, ry, rz));
  }

  axle(color: string, x: number, y: number, z: number, diameter: number, length: number): this {
    return this.append(this.primitives.tube, color, x, y, z,
      diameter, length, diameter, new Euler(0, 0, Math.PI / 2));
  }

  get length(): [number, number] { return [this.pts.length, this.indices.length]; }
  rewind([size, count]: [number, number]): void {
    this.pts.length = this.rgb.length = size;
    this.indices.length = count;
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.pts, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.rgb, 3));
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

export interface LiftKit {
  guides: BufferGeometry;
  station: (layer: number) => BufferGeometry;
  crown: BufferGeometry;
  car: BufferGeometry;
  transferLamp: BufferGeometry;
  indicator: BufferGeometry;
}

export interface ConveyorKit {
  bed: BufferGeometry;
  motion: BufferGeometry;
  stripes: BufferGeometry;
  radius: number;
  indicator: BufferGeometry;
}

export class MachineModels {
  private previews = new Map<string, Record<string, BufferGeometry>>();
  private lifts = new Map<string, LiftKit>();
  private lines = new Map<string, ConveyorKit>();
  private compoundParts = new Map<string, [BufferGeometry, BufferGeometry | null]>();
  private readonly primitives = { box: new BoxGeometry(1, 1, 1), tube: new CylinderGeometry(.5, .5, 1, 12) };
  private part(): Assembly { return new Assembly(this.primitives); }

  constructor(private readonly blue: string, private readonly body: string) {}

  /** Fewer real triangles for distant equipment. Same dimensions and transfer datum as the original. */
  preview(w: number, d: number, kind: 'lift' | 'belt' | 'rgv'): Record<string, BufferGeometry> {
    const key = kind + w + '/' + d, saved = this.previews.get(key);
    if (saved) return saved;
    const parts: Record<string, BufferGeometry> = {};
    if (kind === 'belt') {
      for (const count of [3, 8]) {
        const bed = this.part();
        bed.block(this.blue, 0, -.04, 0, w, 1.85, d)
          .block(navy, 0, .91, 0, .82 * w, .21, .965 * d);
        for (let i = 0; i < count; i++) {
          const z = d * .93 * ((i + .5) / count - .5);
          if (count > 3) bed.axle(steel, 0, TRANSFER_TOP - .47, z, .94, .79 * w);
          else bed.block(steel, 0, 1.07, z, .8 * w, .1, .24 * d);
        }
        for (const s of [-1, 1]) {
          bed.block(safety, s * .453 * w, .74, -.44 * d, .1 * w, .84, .12 * d);
          if (count > 3) bed.block(edge, s * .455 * w, 1.02, 0, .076 * w, .23, .98 * d);
        }
        parts[count === 3 ? 'far' : 'middle'] = bed.build();
      }
    } else if (kind === 'lift') {
      const guide = this.part(), landing = this.part(), crown = this.part(), deck = this.part();
      for (const s of [-1, 1]) {
        for (const t of [-1, 1]) guide.block(this.body, s * POST * w, .5, t * POST * d, .09 * w, 1, .09 * d);
        landing.block(navy, s * POST * w, -.35, 0, .09 * w, 1.7, d);
        landing.block(safety, 0, .08, s * .479 * d, .81 * w, .5, .04 * d);
        crown.block(this.body, 0, 0, s * POST * d, w, 1, .1 * d);
        crown.block(this.body, s * POST * w, 0, 0, .09 * w, 1, .86 * d);
        deck.block(safety, s * .35 * w, .65, 0, .044 * w, 1.2, .91 * d);
      }
      parts.far = guide.build();
      for (const s of [-1, 1]) {
        guide.block(channel, s * POST * w, .5, 0, .055 * w, 1, .11 * d);
        landing.block(steel, s * POST * w, 3.2, 0, .075 * w, .45, d);
      }
      parts.middle = guide.build();
      parts.station = landing.build();
      parts.crown = crown.block(channel, 0, .15, 0, .92 * w, 1.07, .13 * d).build();
      parts.deck = deck.block(steel, 0, .64, 0, .66 * w, .96, .91 * d).build();
    } else {
      parts.body = this.part().block(navy, 0, .9, 0, .98 * w, 1.4, .98 * d)
        .block(navy, 0, 2.55, 0, .64 * w, .43, .67 * d).build();
      parts.shell = this.part().block(white, 0, 1.93, 0, w, 1.24, d).build();
    }
    this.previews.set(key, parts);
    return parts;
  }

  private rollers(batch: Assembly, width: number, depth: number, count: number): void {
    const pitch = depth / count, diameter = Math.min(.82 * pitch, 1);
    batch.block(deep, 0, TRANSFER_TOP - diameter - .12, 0, width, .25, depth);
    for (let k = 0; k < count; k++) {
      const z = -.5 * depth + (k + .5) * pitch, y = TRANSFER_TOP - diameter * .5;
      batch.axle(steel, 0, y, z, diameter, width);
      // Narrow zinc catches and bearing caps are geometry, not screen-facing decals.
      for (const side of [-1, 1]) batch.axle(channel, side * (.5 * width - .13), y, z, diameter * .97, .22);
    }
  }

  conveyor(w: number, d: number): ConveyorKit {
    const key = w + '/' + d, found = this.lines.get(key);
    if (found) return found;
    const bed = this.part(), motion = this.part(), stripes = this.part(), indicator = this.part();
    const rail = .085 * w, sideX = .5 * (w - rail), run = .94 * d;
    const count = Math.max(4, Math.min(36, Math.round(run / 1.23)));
    this.rollers(bed, w - 2 * rail, run, count);
    const pitch = run / count, radius = Math.min(.82 * pitch, 1) / 2;
    for (let k = 0; k < count; k++) {
      const z = -.5 * run + (k + .5) * pitch;
      stripes.block('#faffff', 0, 0, z, w - 3 * rail, .07, .10);
    }
    for (const s of [-1, 1]) {
      const x = s * sideX;
      // Pair of structural C-beams, top guard lips, recessed steel trims, floor shoes.
      bed.block(navy, x, -.36, 0, .95 * rail, .47, d)
        .block(this.blue, x, .47, 0, rail, 1.23, d)
        .block(steel, x, 1.15, 0, .94 * rail, .12, d)
        .block(edge, x - s * .31 * rail, 1.245, 0, .19 * rail, .08, d);
      for (const fact of [-.41, 0, .41]) {
        bed.block(channel, x, -.83, d * fact, rail, .74, 1)
          .block(navy, x - s * .12 * rail, -1.22, d * fact, 1.2 * rail, .16, 1.4);
      }
      for (const end of [-1, 1]) {
        bed.block(safety, x, .69, end * (d * .5 - .53), rail + .04, 1.13, 1.06)
          .block(navy, x, 1.27, end * (d * .5 - .54), rail * .82, .08, .22, 0, .32);
      }
      indicator.block(white, x, 1.23, d * .31, rail * .68, .08, 1.65);
      for (const t of [0, 1]) {
        motion.block(white, x, 1.40, -.77 * t, .85 * rail, .19, .51)
          .block(white, x + s * .49 * rail, .64, -.77 * t, .10, .61, .51);
      }
    }
    // Protected drive casing, ribbed access cover and status window.
    bed.block(deep, -.5 * w + rail * .42, .5, -.245 * d, rail * 1.1, 1.42, .19 * d)
      .block(channel, -.5 * w + rail * .42, 1.34, -.245 * d, rail * 1.07, .32, .19 * d);
    for (let i = -2; i <= 2; i++) {
      bed.block(slate, -.5 * w + rail * .42, 1.535, (-.245 + .027 * i) * d, rail * .83, .08, .16);
    }
    const kit = { bed: bed.build(), indicator: indicator.build(), motion: motion.build(),
      stripes: stripes.build(), radius };
    this.lines.set(key, kit);
    return kit;
  }

  /** Full-span side members, owned by the frame rather than either matching device ID. */
  private frameSides(batch: Assembly, w: number, d: number): Assembly {
    const rail = .085 * w, pearl = '#eef5fc';
    for (const sign of [-1, 1]) {
      const x = sign * .455 * w;
      batch.block(navy, x, -.12, 0, .95 * rail, 1.48, d)
        .block(this.blue, x, .60, 0, rail, .82, d)
        .block(pearl, x, 1.09, 0, .88 * rail, .14, d)
        .block(edge, x - sign * .26 * rail, 1.19, 0, .24 * rail, .08, d);
      for (const end of [-1, 1]) {
        const z = end * (d * .5 - .48);
        batch.block(safety, x, .84, z, rail + .04, .76, .96)
          .block(channel, x, -.85, z, .98 * rail, .78, .15 * w)
          .block(navy, x - sign * .1 * rail, -1.24, z, 1.18 * rail, .16, .19 * w);
      }
    }
    return batch;
  }

  sharedConveyorFrame(w: number, d: number): BufferGeometry {
    const key = 'frame:' + w + '/' + d;
    if (!this.compoundParts.has(key)) this.compoundParts.set(key, [this.frameSides(this.part(), w, d).build(), null]);
    return this.compoundParts.get(key)[0];
  }

  /** Station-local rollers and a separately addressable, unanimated embedded lift stage.
   * The transverse strips sit between the roller axes and just below their crown.
   * A neutral geometry never indicates confirmed low/high. */
  embeddedConveyor(w: number, d: number, transfer: boolean, shared: boolean, lod: 0 | 1 | 2): [BufferGeometry, BufferGeometry | null] {
    const key = [w,d,transfer,shared,lod].join('/');
    const cached = this.compoundParts.get(key);
    if (cached) return cached;
    const bed = this.part(), stage = this.part();
    if (!shared) this.frameSides(bed, w, d);
    const span = shared ? d + .9 : d * .95;
    const count = transfer ? 8 : Math.max(8, Math.min(36, Math.round(span / 1.25)));
    const step = span / count, width = w * .81, radius = Math.min(step * .32, .42);
    bed.block(deep, 0, .39, 0, width, 1.10, shared ? d : span);
    for (let i = 0; i < count; i++) {
      const z = (i - (count - 1) / 2) * step;
      const color = i % 2 ? steel : edge;
      if (lod === 0) bed.axle(color, 0, TRANSFER_TOP - radius, z, radius * 2, width);
      else bed.block(color, 0, TRANSFER_TOP - .08, z, width, .16, radius * 2);
    }
    if (transfer) {
      for (const position of [-2, 0, 2]) {
        const z = position * step;
        stage.block(channel, 0, .68, z, .76 * w, .22, .34 * step)
          .block(edge, 0, TRANSFER_TOP - .14, z, .72 * w, .14, .22 * step)
          .block(safety, 0, TRANSFER_TOP - .10, z, .79 * w, .20, .20 * step);
        if (lod < 2) {
          for (const x of [-.38 * w, .38 * w]) stage.block(safety, x, .92, z, .07 * w, .26, .28 * step);
        }
      }
    }
    const parts: [BufferGeometry, BufferGeometry | null] = [bed.build(), transfer ? stage.build() : null];
    this.compoundParts.set(key, parts);
    return parts;
  }

  lift(w: number, d: number): LiftKit {
    const key = w + '/' + d, found = this.lifts.get(key);
    if (found) return found;
    const guides = this.part(), frame = this.part(), car = this.part(), crown = this.part(), indicator = this.part();
    const transferLamp = this.part();
    const u = Math.min(w, d), px = POST * w, pz = POST * d;
    const deckW = .742 * w, deckD = .91 * d;
    // Uprights have normalized height. Station marks and cross-members never stretch.
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) {
        guides.block(this.body, s * px, .5, t * pz, .079 * u, 1, .079 * u)
          .block(steel, s * (px - .035 * u), .5, t * pz, .021 * u, 1, .085 * u)
          .block(navy, s * px, .5, t * (pz - .042 * u), .056 * u, 1, .013 * u);
        frame.block(navy, s * px, -.51, t * pz, .09 * u, 1.42, .091 * u)
          .block(safety, s * px, .44, t * pz, .093 * u, .48, .093 * u);
        crown.block(safety, s * px, .64, t * pz, .086 * u, .25, .089 * u);
      }
      // Narrow central guide and paired hoist cables each side of the open transfer path.
      guides.block(deep, s * px, .5, 0, .06 * u, 1, .114 * u)
        .block(steel, s * (px - .035 * u), .5, 0, .025 * u, 1, .083 * u);
      for (const t of [-1, 1]) guides.block(slate, s * .435 * w, .5, t * .16 * d, .012 * u, 1, .012 * u);
      frame.block(this.body, s * px, -.48, 0, .083 * u, 1.72, d)
        .block(steel, s * px, .44, 0, .084 * u, .15, d);
      // Each landing has a short guard with an open front/rear. Keep passage unobstructed.
      frame.block(navy, s * px, 3.55, 0, .057 * u, .32, d)
        .block(this.body, s * px, 2.04, 0, .035 * u, .22, d);
      for (const t of [-1, 1]) {
        frame.block(steel, s * px, 1.97, t * .30 * d, .036 * u, 3.04, .035 * u);
        // A pair of mirrored short knees lands on the guard and the same upright axis.
        // Keep them within the landing; real floor height may be non-uniform.
        const run = .14 * d, rise = 1.65;
        frame.block(channel, s * px, 3.55 + rise / 2, t * (pz - run / 2),
          .033 * u, .21, Math.hypot(run, rise), -t * Math.atan2(rise, run));
      }
      frame.block(navy, 0, -.56, s * .479 * d, .82 * w, 1.48, .04 * d)
        .block(safety, 0, .24, s * .479 * d, .82 * w, .16, .04 * d);
      for (let n = -3; n <= 3; n++) {
        frame.block(navy, n * .108 * w, .339, s * .479 * d, .039 * u, .048, .022 * d, 0, -.39);
      }
      crown.block(this.body, s * px, .06, 0, .083 * u, .98, d)
        .block(steel, s * px, .6, 0, .085 * u, .11, d)
        .block(this.body, 0, .04, s * pz, .84 * w, 1, .078 * u)
        .block(edge, 0, .59, s * pz, .84 * w, .12, .079 * u);
      indicator.block(white, 0, .71, s * pz, .45 * w, .13, .048 * u)
        .block(white, s * px, .04, s * .23 * d, .087 * u, .47, .23 * d);
      // Support carriage and guide shoes. The frame remains clear of the overhead rails.
      transferLamp.block(white, s * .48 * deckW, 1.24, 0, .065 * deckW, .13, .95 * deckD);
      car.block(safety, s * .48 * deckW, .57, 0, .074 * deckW, 1.2, deckD)
        .block(channel, s * .505 * deckW, 1.37, 0, .053 * deckW, 3.7, 1.53)
        .block(safety, s * .505 * deckW, 3.20, 0, .06 * deckW, .32, 1.58)
        .block(navy, 0, -.24, s * deckD * .44, deckW, .55, .91);
    }
    this.rollers(car, .886 * deckW, deckD, 7);
    crown.axle(navy, 0, .12, 0, 1.13, .93 * w)
      .axle(slate, 0, .12, 0, 1.31, .41 * w)
      .axle(safety, -.285 * w, .12, 0, 1.4, .12 * w)
      .axle(safety, .285 * w, .12, 0, 1.4, .12 * w);
    // Central drum attached to the two side beams by bearing blocks; no moving surrogate.
    for (const s of [-1, 1]) {
      crown.block(deep, s * .405 * w, .14, 0, .067 * u, 1.28, 1.48)
        .block(steel, s * .405 * w, .79, 0, .072 * u, .13, 1.52);
    }
    // A small engraved level plate, integrated into the station rather than an HTML overlay.
    const faces = new Map<number, BufferGeometry>();
    const station = (layer: number): BufferGeometry => {
      if (faces.has(layer)) return faces.get(layer);
      const size = frame.length, text = String(layer).padStart(2, '0');
      const digits = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
      for (const s of [-1, 1]) {
        const x = s * .49 * w, y = 2.6, z = -.20 * d;
        frame.block(deep, x, y, z, .13, 1.9, 2.82).block(safety, x + s * .08, y, z + s * 1.23, .06, 1.9, .18);
        for (let i = 0; i < text.length; i++) {
          const digit = digits[Number(text[i])];
          const stroke = (letter: string, a: number, b: number, vertical = false) => {
            if (digit.includes(letter)) frame.block(edge, x + s * .086, y + b,
              z - s * ((i - .5) * 1.03 + a + .095), .05, vertical ? .52 : .13, vertical ? .13 : .61);
          };
          stroke('a', 0, .59); stroke('g', 0, 0); stroke('d', 0, -.59);
          stroke('b', .31, .30, true); stroke('c', .31, -.30, true);
          stroke('f', -.31, .30, true); stroke('e', -.31, -.30, true);
        }
      }
      const result = frame.build();
      frame.rewind(size);
      faces.set(layer, result);
      return result;
    };
    const kit = { guides: guides.build(), station, car: car.build(),
      crown: crown.build(), indicator: indicator.build(), transferLamp: transferLamp.build() };
    this.lifts.set(key, kit);
    return kit;
  }
}
