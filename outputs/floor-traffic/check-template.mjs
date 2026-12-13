// 在独立的内存 DOM 中编译实际 Angular 模板，输入为 FloorTraffic.Tests 导出的 JSON。
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import ts from 'typescript';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const monitor = '../../src/app/routes/device/monitor/';
const sample = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const layout = JSON.parse(read('../../src/assets/settings/3d.json'))[0];
const labels = JSON.parse(read('../../src/assets/i18n/zh-CN.json'));
const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
for (const key of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'SVGElement', 'Event', 'Document', 'DocumentFragment']) {
  globalThis[key] = dom.window[key];
}
await import('@angular/compiler');
const ng = await import('@angular/core');
const {CommonModule} = await import('@angular/common');
const {TestBed} = await import('@angular/core/testing');
const {BrowserTestingModule, platformBrowserTesting} = await import('@angular/platform-browser/testing');
const calls = [];
class HttpService {
  async get(endpoint, params) {
    calls.push([endpoint, params]);
    assert.equal(endpoint, 'kernel/floor-traffic');
    return params.layer === 1 ? sample : {layer: params.layer, routes: [], blocks: []};
  }
}
class Translate {
  transform(key) { return key.split('.').reduce((o, k) => o?.[k], labels) ?? key; }
}
ng.Pipe({name:'translate', standalone: true})(Translate);
const modules = {'@angular/core':ng, '@app/core/services/http.service': {HttpService}};
function load(name) {
  let src = read(monitor + name + '.ts');
  if (name === 'floor.component') {
    src = "import {Inject} from '@angular/core';\n" + src
      .replace("templateUrl: './floor.component.html'", 'template: ' + JSON.stringify(read(monitor + 'floor.component.html')))
      .replace("styleUrls: ['./floor.component.scss']", 'styles: []')
      .replace('private http: HttpService', '@Inject(HttpService) private http: HttpService')
      .replace('private change: ChangeDetectorRef', '@Inject(ChangeDetectorRef) private change: ChangeDetectorRef');
  }
  const code = ts.transpileModule(src, {compilerOptions:{
    experimentalDecorators:true, target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS
  }}).outputText;
  const out = {};
  new Function('exports','require', code)(out, k => modules[k]);
  return modules['./' + name] = out;
}
const {buildFloor} = load('floor-map');
load('floor-traffic');
const {FloorComponent} = load('floor.component');
const {MapKeyComponent} = load('map-key.component');
TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
TestBed.configureTestingModule({imports:[CommonModule, Translate], providers:[HttpService, ng.provideZonelessChangeDetection()],
  declarations:[FloorComponent, MapKeyComponent], errorOnUnknownElements:true, errorOnUnknownProperties:true});
await TestBed.compileComponents();
const fixture = TestBed.createComponent(FloorComponent);
const root = fixture.nativeElement;
const all = selector => [...root.querySelectorAll(selector)];
const set = (key, value) => fixture.componentRef.setInput(key, value);
async function refresh() { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); }
try {
  const map = buildFloor(layout, 0, () => null);
  set('map', map);
  set('loaded', new Set());
  set('vehicles', sample.routes.map(route => {
    const cell = map.cells.get(route.steps[0].cellCode);
    return {id:String(route.rmsId), x:cell.x, y:cell.y, cell:cell.id, state:'running', loaded:false};
  }));
  await refresh();
  const toggle = all('.route-switch button').find(b => b.textContent.trim() === '本层全部路线');
  assert.ok(toggle);
  toggle.click();
  await refresh();
  assert.equal(calls.length, 1);
  assert.equal(toggle.getAttribute('aria-pressed'), 'true');
  assert.equal(all('svg .path').length, 3);
  assert.equal(all('.blocks path.link').length, 2);
  assert.equal(all('.blocks rect').length, 2);
  assert.equal(all('polyline.future').length, 3);
  assert.equal(all('polyline.flow').length, 2);
  assert.equal(new Set(all('svg .path').map(g => g.style.getPropertyValue('--route-color'))).size, 3);
  assert.match(all('.block-summary')[0].textContent, /1009\s*等待\s*1005/);
  console.log('通过 一层无选中车，显示三条路线与两条阻挡箭头');
  console.log(root.querySelector('.traffic-strip').textContent.replace(/\s+/g,' '));
  set('selected','1011');
  await refresh();
  assert.equal(all('svg .path').length, 3);
  assert.equal(all('svg .path.emphasis')[0].getAttribute('data-vehicle'), '1011');
  assert.equal(calls.length, 1);
  console.log('通过 选车仅高亮，不清除其他路线');
  set('map', buildFloor(layout, 1, () => null));
  set('vehicles', []);
  await refresh();
  assert.equal(all('svg .path, .blocks .link, .traffic-strip').length, 0);
  assert.match(root.querySelector('.floor-bar').textContent, /暂无可显示路线/);
  assert.equal(calls[1][1].layer, 2);
  toggle.click();
  await refresh();
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  assert.equal(all('.route-key').length, 0);
  console.log('通过 切换二层清理一层绘图，关闭按钮清理图例');
} finally {
  fixture.destroy();
  TestBed.resetTestingModule();
  dom.window.close();
}
