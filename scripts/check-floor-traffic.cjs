const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const sourceDirectory = path.join(__dirname, '..', 'src', 'app', 'routes', 'device', 'monitor');
// 组件会读取本地保存的货架画法，Node 中没有 localStorage
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const angular = {
  ChangeDetectionStrategy: { OnPush: 'OnPush' },
  Component: () => () => {},
  Input: () => () => {},
  Output: () => () => {},
  ViewChild: () => () => {},
  EventEmitter: class {}
};

function compile(name) {
  const filename = path.join(sourceDirectory, `${name}.ts`);
  const source = fs.readFileSync(filename, 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      experimentalDecorators: true
    }
  }).outputText;
  return vm.compileFunction(code, ['exports', 'require', 'document', 'setTimeout', 'clearTimeout'], { filename });
}

const conveyorPresentation = {};
compile('conveyor-presentation')(conveyorPresentation, id => assert.fail(`意外依赖 ${id}`));
const chargerPresentation = {};
compile('charger-presentation')(chargerPresentation, id => assert.fail(`意外依赖 ${id}`));
const floorMapDeps = {
  './conveyor-presentation': conveyorPresentation,
  './charger-presentation': chargerPresentation
};
const floorMap = {};
compile('floor-map')(floorMap, id => {
  assert.ok(Object.hasOwn(floorMapDeps, id), `意外依赖 ${id}`);
  return floorMapDeps[id];
});
const floorTraffic = {};
compile('floor-traffic')(floorTraffic, id => {
  assert.equal(id, './floor-map');
  return floorMap;
});
const floorViewport = {};
compile('floor-viewport')(floorViewport, id => {
  assert.equal(id, './floor-map');
  return floorMap;
});
const loadFloor = compile('floor.component');
const layout = {
  stock: [],
  track: [[[1, 1, 5, 3]], [[1, 1, 5, 3]]],
  device: []
};

function scenario() {
  const requests = [];
  const scheduled = new Map();
  const document = { hidden: false };
  let timerId = 0;
  const api = {
    get(endpoint, params) {
      return new Promise((resolve, reject) => requests.push({ endpoint, params, resolve, reject }));
    }
  };
  const modules = {
    '@angular/common': { PercentPipe: function () {} },
    '@angular/core': angular,
    '@ngx-translate/core': { TranslatePipe: function () {} },
    '@app/core/services/http.service': {},
    './floor-map': floorMap,
    './floor-traffic': floorTraffic,
    './floor-viewport': floorViewport,
    './map-key.component': { MapKeyComponent: function () {} }
  };
  const componentModule = {};
  loadFloor(componentModule, id => {
    assert.ok(Object.hasOwn(modules, id), `意外依赖 ${id}`);
    return modules[id];
  }, document, (callback, delay) => {
    scheduled.set(++timerId, { callback, delay });
    return timerId;
  }, id => scheduled.delete(id));
  const component = new componentModule.FloorComponent(api, { markForCheck() {} }, { run: fn => fn(), runOutsideAngular: fn => fn() });

  function setMap(tier, original = false) {
    const previousValue = component.map;
    component.map = floorMap.buildFloor(layout, tier - 1, () => null, original);
    component.vehicles = component.vehicles.map(vehicle => {
      const cell = component.map.cells.get(vehicle.cell);
      return cell ? { ...vehicle, x: cell.x, y: cell.y } : vehicle;
    });
    component.ngOnChanges({ map: { previousValue, currentValue: component.map } });
  }

  function select(id) {
    const previousValue = component.selected;
    component.selected = id;
    component.ngOnChanges({ selected: { previousValue, currentValue: id } });
  }

  function poll(delay) {
    assert.deepEqual([...scheduled.values()].map(timer => timer.delay), [delay], '应只有一个轮询计时器');
    const [id, timer] = [...scheduled.entries()][0];
    scheduled.delete(id);
    timer.callback();
  }

  setMap(1);
  component.vehicles = [101, 102, 103].map((id, i) => {
    const cell = component.map.cells.get(floorMap.cellId(1, i + 1, 1));
    return { id: String(id), cell: cell.id, x: cell.x, y: cell.y, loaded: false, state: 'idle' };
  });
  component.vehicles.push({ id: '105', cell: '02-01-01', x: 0, y: 80, loaded: false, state: 'idle' });
  return { component, requests, scheduled, document, setMap, select, poll };
}

function route(id, tier, bay, cells = [1, 2, 3], grantedStep = 1) {
  return {
    rmsId: id,
    routeId: `route-${id}`,
    confirmedStep: 0,
    grantedStep,
    lastStep: cells.length - 1,
    steps: cells.map((row, step) => ({ step, layer: tier, cellIdx: row, cellCode: floorMap.cellId(tier, bay, row) }))
  };
}

function traffic(layer = 1) {
  return {
    layer,
    routes: [route(101, layer, 1), route(102, layer, 1)],
    blocks: [
      { rmsId: 101, blockerIds: [102], kind: 'Ahead', reason: 'Occupied', cellCode: floorMap.cellId(layer, 1, 2) },
      { rmsId: 103, blockerIds: [102, 105], kind: 'TargetOccupied', reason: 'Occupied', cellCode: floorMap.cellId(layer, 2, 3) },
      { rmsId: 104, blockerIds: [], kind: 'Waiting', reason: 'Quarantined', cellCode: null }
    ]
  };
}

function assertRequest(request, endpoint, params) {
  assert.ok(request, `应请求 ${endpoint}`);
  assert.equal(request.endpoint, endpoint);
  assert.deepEqual(request.params, params);
}

async function respond(request, data) {
  request.resolve(data);
  await Promise.resolve();
}

function assertEmpty(component) {
  assert.deepEqual(component.routes, [], '旧路线应清除');
  assert.deepEqual(component.blocks, [], '旧阻挡应清除');
  assert.deepEqual(component.arrows, [], '旧箭头应清除');
}

function routeIds(component) {
  return component.routes.map(item => item.id).sort();
}

function assertEndpoint(polyline, cell) {
  const points = polyline.trim().split(/\s+/);
  assert.ok(points.length >= 2, '路线应有两个或更多点');
  const [x, y] = points.at(-1).split(',').map(Number);
  const halfPitch = floorMap.pitch / 2;
  assert.ok(Math.abs(x - cell.x - halfPitch) <= halfPitch / 2, `终点横坐标不符 ${polyline}`);
  assert.ok(Math.abs(y - cell.y - halfPitch) <= halfPitch / 2, `终点纵坐标不符 ${polyline}`);
}

async function checkModesAndRotation() {
  const { component, requests, scheduled, setMap, select } = scenario();
  assert.equal(requests.length, 0, '初始未选中时单车模式无需请求');
  component.toggleRoute('all');
  assertRequest(requests[0], 'kernel/floor-traffic', { layer: 1 });
  await respond(requests[0], traffic());
  assert.deepEqual(routeIds(component), ['101', '102']);
  for (const item of component.routes) {
    assert.ok(item.sent && item.planned && item.end, `${item.id} 应有已授权段、计划段与终点`);
    assert.equal(typeof item.color, 'string');
    assert.equal(typeof item.offset, 'number');
  }
  assert.equal(new Set(component.routes.map(item => item.offset)).size, 2, '两车共用通道时应错开路线');
  const block = component.blocks.find(item => item.id === '103');
  assert.equal(block?.kind, 'TargetOccupied', '无路线的排队车辆应显示目标占用');
  assert.equal(block.reason, 'Occupied');
  assert.equal(block.cellCode, '01-02-03');
  assert.deepEqual(block.blockerIds, ['102', '105'], '阻挡列表保留位于其他层的车辆');
  assert.equal(component.blocks.find(item => item.id === '104')?.reason, 'Quarantined');
  assert.deepEqual(component.blocks.find(item => item.id === '104')?.blockerIds, []);
  assert.deepEqual(component.arrows.map(arrow => arrow.id).sort(), ['101-102', '103-102'], '阻挡箭头只连接同层的车辆');
  const arrow = component.arrows.find(item => item.id === '103-102');
  assert.equal(arrow.kind, 'TargetOccupied');
  assert.match(arrow.path, /^M.+C/);

  select('101');
  select('102');
  select(undefined);
  assert.deepEqual(routeIds(component), ['101', '102']);
  assert.equal(requests.length, 1, '同层换选中车辆应复用快照');

  const first = component.routes.find(item => item.id === '101');
  assertEndpoint(first.planned, component.map.cells.get('01-01-03'));
  setMap(1, true);
  const rotated = component.routes.find(item => item.id === '101');
  assert.deepEqual(routeIds(component), ['101', '102']);
  assertEndpoint(rotated.planned, component.map.cells.get('01-01-03'));
  assert.notEqual(rotated.planned, first.planned, '旋转后应以当前投影绘制路线');
  assert.equal(component.blocks.find(item => item.id === '103')?.cellCode, '01-02-03');
  assert.notEqual(component.arrows.find(item => item.id === '103-102')?.path, arrow.path, '旋转后应重绘阻挡箭头');
  assert.equal(requests.length, 1, '旋转地图应复用本层交通快照');

  component.toggleRoute('all');
  assertEmpty(component);
  assert.equal(scheduled.size, 0);
  select('101');
  component.toggleRoute('single');
  assertRequest(requests[1], 'kernel/route', { rmsId: '101' });
  await respond(requests[1], route(101, 1, 1));
  assert.deepEqual(routeIds(component), ['101']);
  component.ngOnDestroy();

  const single = scenario();
  single.select('102');
  assertRequest(single.requests[0], 'kernel/route', { rmsId: '102' });
  await respond(single.requests[0], route(102, 1, 2));
  assert.deepEqual(routeIds(single.component), ['102'], '初始模式仅绘制选中车辆');
  single.component.ngOnDestroy();
}

async function checkStaleResponses() {
  const { component, requests, scheduled, setMap } = scenario();
  component.toggleRoute('all');
  const first = requests[0];
  setMap(2);
  assertRequest(requests[1], 'kernel/floor-traffic', { layer: 2 });
  await respond(requests[1], { layer: 2, routes: [route(104, 2, 1)], blocks: [] });
  assert.deepEqual(routeIds(component), ['104']);
  await respond(first, traffic());
  assert.deepEqual(routeIds(component), ['104'], '旧楼层的响应不得覆盖当前路线');
  assert.deepEqual(component.blocks, []);
  assert.equal(scheduled.size, 1, '旧楼层响应不得启动额外轮询');

  component.toggleRoute('all');
  component.toggleRoute('all');
  assertRequest(requests[2], 'kernel/floor-traffic', { layer: 2 });
  component.toggleRoute('all');
  await respond(requests[2], traffic(2));
  assertEmpty(component);
  assert.equal(scheduled.size, 0, '关闭后，进行中的请求不得恢复轮询');

  component.toggleRoute('all');
  assertRequest(requests[3], 'kernel/floor-traffic', { layer: 2 });
  const previous = { routes: component.routes, blocks: component.blocks, arrows: component.arrows, state: component.routeState };
  component.ngOnDestroy();
  await respond(requests[3], traffic(2));
  assert.deepEqual({ routes: component.routes, blocks: component.blocks, arrows: component.arrows, state: component.routeState }, previous);
  assert.equal(scheduled.size, 0, '销毁后，进行中的请求不得启动轮询');
}

async function checkCrossLayer() {
  const { component, requests, setMap } = scenario();
  component.toggleRoute('all');
  const crossing = route(101, 1, 1, [1, 2, 3, 3], 3);
  crossing.steps[2] = { step: 2, layer: 2, cellIdx: 1, cellCode: '02-01-01' };
  await respond(requests[0], { layer: 1, routes: [crossing], blocks: [] });
  const projected = component.routes.find(item => item.id === '101');
  assert.ok(projected?.sent, '切层前的连续路线应保留');
  assertEndpoint(projected.sent, component.map.cells.get('01-01-02'));
  assert.ok(!projected.planned, '其他层隔开的两步不得在本层连线');
  setMap(2);
  assertEmpty(component);
  await respond(requests[1], { layer: 2, routes: [crossing], blocks: [] });
  assert.ok(!component.routes.some(item => item.sent || item.planned));
  component.ngOnDestroy();
}

async function checkPolling() {
  const { component, requests, scheduled, document, poll } = scenario();
  component.toggleRoute('all');
  assert.equal(scheduled.size, 0, '请求完成之前无需调度新请求');
  await respond(requests[0], traffic());
  assert.ok(component.routes.length && component.blocks.length && component.arrows.length);

  document.hidden = true;
  poll(3000);
  assert.equal(requests.length, 1, '页面隐藏时无需请求');
  document.hidden = false;
  poll(3000);
  assertRequest(requests[1], 'kernel/floor-traffic', { layer: 1 });
  assert.equal(scheduled.size, 0, '刷新尚未完成时不能启动下一个刷新');
  await respond(requests[1], { layer: 1, routes: [], blocks: [] });
  assertEmpty(component);
  assert.equal(component.routeState, 'none');

  poll(3000);
  await respond(requests[2], traffic());
  assert.ok(component.routes.length && component.blocks.length && component.arrows.length);
  poll(3000);
  requests[3].reject(new Error('模拟交通接口失败'));
  await Promise.resolve();
  assertEmpty(component);
  assert.equal(component.routeState, 'unavailable');

  poll(15000);
  assertRequest(requests[4], 'kernel/floor-traffic', { layer: 1 });
  await respond(requests[4], traffic());
  assert.deepEqual(routeIds(component), ['101', '102']);
  assert.deepEqual([...scheduled.values()].map(timer => timer.delay), [3000]);
  component.ngOnDestroy();
  assert.equal(scheduled.size, 0);
}

async function checkConveyorArrows() {
  const { component } = scenario();
  const lengths = [40, 61.82, 69.09, 80, 120];
  for (const len of lengths) {
    const spec = component.conveyorArrows(len);
    assert.ok(spec.railSpan > 0 && spec.railSpan < len - 12, `长度 ${len} 的导流线长度 ${spec.railSpan} 应小于滚筒床宽`);
    assert.ok(spec.positions.length >= 3, `长度 ${len} 至少应有 3 个箭头`);
    for (let i = 0; i < spec.positions.length; i++) {
      const mirror = spec.positions[spec.positions.length - 1 - i];
      assert.ok(Math.abs(spec.positions[i] + mirror) < 1e-6, `长度 ${len} 箭头坐标应中心对称`);
    }
    if (len < 74) {
      assert.equal(spec.loadedEnds, null, `短线 ${len} 载货时不额外绘制端头箭头`);
    } else {
      assert.equal(spec.loadedEnds.length, 2, `长线 ${len} 载货时应在两端保留箭头`);
      assert.ok(Math.abs(spec.loadedEnds[0] + spec.loadedEnds[1]) < 1e-6, `长线 ${len} 端头箭头应中心对称`);
      const offset = Math.abs(spec.loadedEnds[1]);
      assert.ok(offset - 4.1 > 13, `长线 ${len} 端头箭头不得与居中 26px 货箱重叠`);
      assert.ok(offset + 4.1 < len / 2 - 6, `长线 ${len} 端头箭头不得超出滚筒床`);
    }
    assert.equal(component.conveyorArrows(len), spec, `同长度 ${len} 应复用缓存引用以免重建 DOM 重置动画`);
  }
  component.ngOnDestroy();
}

async function checkDispenserModel() {
  const dispenserLayout = {
    axis: { step: 11, cell: 10 },
    view: { conveyorFrames: [{ roller: '12010', transfer: '12012' }] },
    stock: [],
    track: [[[1, 1, 5, 3]]],
    device: [
      { id: '12010', type: 'conveyor', model: 'dispenser', pos: { x: 66, y: -61, z: 4, d: 'y' }, size: { x: 10, y: 16, z: 1, h: 5 }, layer: 1 },
      { id: '12012', type: 'conveyor', model: 'transfer', pos: { x: 66, y: -44, z: 4, d: 'y' }, size: { x: 10, y: 10, z: 1, h: 5 }, layer: 1 }
    ]
  };
  const map = floorMap.buildFloor(dispenserLayout, 0, id => ({ id, type: 'conveyor' }), false);
  const unit = map.equipment.find(u => u.id === '12010');
  assert.ok(unit, '应生成 12010 设备');
  assert.equal(unit.kind, 'conveyor', '拆叠盘机仍保持 conveyor 指令类型');
  assert.equal(unit.model, 'dispenser', '拆叠盘机应保留 model=dispenser');
  assert.equal(map.conveyorFrames.length, 0, '拆叠盘机不得被并入普通滚筒联框');
}

async function main() {
  for (const [name, check] of [
    ['全层和单车模式、同层选车、目标占用与旋转', checkModesAndRotation],
    ['切层、关闭和销毁时的旧响应', checkStaleResponses],
    ['路径跨层时保持断开', checkCrossLayer],
    ['空响应、错误与定时刷新', checkPolling],
    ['输送线动态箭头尺寸与缓存约束', checkConveyorArrows],
    ['拆叠盘机模型标记与联框保护', checkDispenserModel]
  ]) {
    await check();
    console.log(`通过 ${name}`);
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
