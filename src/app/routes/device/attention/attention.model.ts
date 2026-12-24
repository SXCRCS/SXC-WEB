import { activeNode, originLabels, Flow, FlowSnapshot, kindLabel, Source, statusLabel, verifiedManual } from '../task-center/models/flow.model';

export const policy = { sampleMs:5000, gapMs:12500, staleMs:15000, minSamples:3, minObservationMs:10000 } as const;
export type Channel = 'business' | 'legacy' | 'current';
export type Level = 'manual' | 'alarm' | 'blocked' | 'observe' | 'risk' | 'wait' | 'unknown';
export const levels: Record<Level, string> = {
  manual:'人工核实', alarm:'当前报警', blocked:'受阻', observe:'确认步未变', risk:'前方风险', wait:'等待', unknown:'待核'
};
export type Jump = { kind:'flow'; source:Source; id:string; currentOnly?:boolean } |
  { kind:'control'; id:string } | { kind:'instruction'; id:string; segment?:number } | { kind:'rmstask'; id:string } |
  { kind:'alarm'; id?:string } | { kind:'map'; id:string; tier?:number } | { kind:'queue' };
export interface FleetPoint { id:string; cell:string; state:string; fresh:boolean; }
export interface Fleet { points:FleetPoint[]; connected:boolean; picking:boolean; area:number; }
export interface AlarmBatch { source:'current'; truncated:boolean; items:{id:string | number; device:string; type?:string; code?:string|number}[]; }
export interface Evidence {
  key:string; level:Level; label:string; title:string; detail:string; vehicle:string; cell:string; floor:number;
  channel:Channel|'fleet'; link?:Extract<Jump,{kind:'flow'|'alarm'|'control'}>; blockers:string[]; blockedAt:string; observed?:number;
  cluster?:string; find:string;
}
const positive = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n>0;
const field = (s:unknown):s is string => typeof s==='string' && !!s.trim();
const validCell = (s:unknown):s is string => field(s) && /^\d{2,3}-\d{2,3}-\d{2,3}$/.test(s) && s.split('-').every(v=>+v>0);
const tier = (s:string) => validCell(s) ? Number(s.split('-')[0]) : 0;
const order = Object.keys(levels);
const terminal = new Set(['Cancelled','Completed','Failed','Unreachable','Superseded','Rejected','Dropped','Ended']);
export function currentAlarmBatch(b:AlarmBatch) {
  if (b?.source!=='current' || typeof b.truncated!=='boolean' || !Array.isArray(b.items) ||
      b.items.length>500 || b.items.some(r=>!r || !field(r.device) || String(r.id)!==r.device ||
        (r.type!=null && !field(r.type)) || (r.code!=null && !['string','number'].includes(typeof r.code))) ||
      new Set(b.items.map(r=>r.device)).size!==b.items.length) throw new Error('报警快照无法核实');
  return b;
}

interface Sample { key:string; first:number; last:number; stamp:number; count:number; }
function identity(f:Flow):string|undefined {
  if(!field(f.requestId) || !field(f.routeId) || !positive(f.assignedVehicle) || f.blocker ||
    !Number.isSafeInteger(f.confirmedStep) || !positive(f.lastStep) || f.confirmedStep<0 ||
    f.confirmedStep>=f.lastStep || !Number.isSafeInteger(f.grantedStep) ||
    f.grantedStep<=f.confirmedStep || f.grantedStep>f.lastStep || f.steps.some(n=>n.state==='Error')) return;
  if(f.scope==='Business') {
    if(f.originTable!=='IO_CONTROL' || f.linkState!=='Verified' || f.status!=='VehicleExecuting' ||
       !field(f.jobId) || !field(f.claimVersion)) return;
    const actions=f.steps.filter(n=>n.state==='Current' && /^kernel:\d+:[12]$/.test(n.id));
    if(actions.length!==1 || !f.requestId.endsWith(':'+f.jobId+':S'+actions[0].id.split(':')[2]+':C'+f.claimVersion)) return;
  } else if(!verifiedManual(f) || f.status!=='Executing' ||
    !f.steps.some(n=>n.id==='execute' && n.state==='Current')) return;
  return JSON.stringify([f.scope,f.flowId,f.controlId,f.jobId,f.claimVersion,f.requestId,f.assignedVehicle,
    f.routeId,f.confirmedStep,f.lastStep]);
}

// 浏览器单调时钟只量本页连续观测。服务器采样时刻负责去重，不代表车辆上一次推进时间。
export class Observations {
  private samples = new Map<string,Sample>();
  clear(){this.samples.clear();}
  accept(s:FlowSnapshot, received:number) {
    const next=new Map<string,Sample>(), seconds=new Map<string,number>(), stamp=Date.parse(s.generatedAtUtc);
    if(Number.isFinite(stamp)) for(const f of s.items) {
      const key=identity(f);
      if(!key) continue;
      const old=this.samples.get(f.flowId);
      const same=old?.key===key && received>old.last && received-old.last<=policy.gapMs &&
         stamp>old.stamp && stamp-old.stamp<=policy.gapMs;
      if(old && stamp<=old.stamp) continue;
      const item={key,first:same?old.first:received,last:received,stamp,count:same?old.count+1:1};
      next.set(f.flowId,item);
      if(item.count>=policy.minSamples && received-item.first >= policy.minObservationMs)
        seconds.set(f.flowId,Math.floor((received-item.first)/1000));
    }
    this.samples=next;
    return seconds;
  }
}

// 业务留痕的 flowId 是 CTRL:<控制单号>，调度台按 jobId 匹配；尚未拆出内核作业时跳管理单页。
function flowLink(f:Flow, source:Source):Extract<Jump,{kind:'flow'|'control'}> {
  if(source!=='business')return {kind:'flow',source,id:f.flowId};
  return f.jobId ? {kind:'flow',source,id:f.jobId} : {kind:'control',id:String(f.controlId)};
}

export function flowRows(s:FlowSnapshot, times:Map<string,number>, fleet:Map<string,FleetPoint>):Evidence[] {
  const rows:Evidence[]=[];
  for(const f of s.items) {
    if(f.scope==='History'||f.originTable==='IO_CONTROL_HIS'||terminal.has(f.status))continue;
    const auto=f.scope==='Business';
    const source:Source=auto?'business':verifiedManual(f)?'manual':'kernel';
    const assigned=positive(f.assignedVehicle)?String(f.assignedVehicle):'';
    const vehicle=(!auto || f.linkState==='Verified') ? assigned:'';
    const point=fleet.get(vehicle);
    const cell=validCell(f.currentCell) && (!auto || f.linkState==='Verified') ? f.currentCell:point?.fresh?point.cell:'';
    const b=!auto && assigned && f.blocker && f.blocker.rmsId===f.assignedVehicle ? f.blocker:null;
    const blocked=b && ['Waiting','TargetOccupied'].includes(b.kind);
    const risk=b?.kind==='Ahead';
    const blockers=blocked||risk ? [...new Set(b.blockerIds.filter(id=>positive(id) && id!==b.rmsId).map(String))] : [];
    const blockedAt=(blocked || risk) && validCell(b.cellCode) ? b.cellCode : '';
    const observed=point && point.fresh && point.state==='running' ? times.get(f.flowId):undefined;
    const step=activeNode(f);
    const level:Level= f.status==='ManualRequired'?'manual':
      blocked?'blocked':risk?'risk':f.status==='Blocked'?'blocked':observed!=null?'observe':
      ['Fault','Error','Unknown','Offline'].includes(f.status) || f.steps.some(n=>n.state==='Error')?'unknown':
      auto && f.linkState!=='Verified'?'unknown':
      ['Queued','Waiting','Held','Closing','New','Pending','Planning','VehicleCompleted'].includes(f.status) ||
        step?.state==='Waiting'?'wait':null;
    if(!level)continue;
    const group=blocked && blockers.length===1 && blockedAt && b.blockerIds.every(id=>String(id)===blockers[0]) ?
      [source,blockers[0],blockedAt].join('|'):undefined;
    const label=auto?'管理单 '+f.controlId:source==='manual'?'手动任务':'仅内核';
    const title=kindLabel(f)+' · '+(step?.title || statusLabel(f));
    const detail=observed!=null?'本页观察 '+observed+' 秒 · 确认步 '+f.confirmedStep+' / '+f.lastStep+' 未变':
      blocked ? (b.reason || '内核等待') : risk?'前方存在占用风险，不代表当前堵停':
      f.status==='Blocked'?'内核已挂起，未确认阻挡车':
      auto && f.linkState!=='Verified'?originLabels[f.linkState]+' · '+statusLabel(f):step?.reason || statusLabel(f);
    rows.push({key:source+':'+f.flowId,channel:auto?'business':'legacy',level,label,title,detail,vehicle,cell,
      floor:tier(cell),blockedAt,blockers,observed,cluster:group,link:flowLink(f,source),
      find:[label,title,f.flowId,f.jobId,f.requestId,f.routeId,f.source,f.destination,vehicle,cell,blockedAt,...blockers].join(' ').toLowerCase()});
  }
  return rows;
}

export function equipmentRows(fleet:Map<string,FleetPoint>, current:AlarmBatch|null):Evidence[] {
  const rows:Evidence[]=[], matched=new Set<string>();
  for(const item of current?.items ?? []) {
    const id=item.device, isCar=item.type?.toLowerCase()==='rgv';
    const point=isCar?fleet.get(id):null, cell=point?.fresh?point.cell:'';
    if(point)matched.add(id);
    rows.push({key:'alarm:'+id,level:'alarm',label:'当前设备',title:(isCar?'四向车':'设备 '+id)+' · 报警',
      detail:'设备报警码 '+(item.code??'未提供'),vehicle:isCar?id:'',cell,floor:tier(cell),channel:'current',
      link:{kind:'alarm',id},blockers:[],blockedAt:'',find:[id,item.code,cell,item.type].join(' ').toLowerCase()});
  }
  for(const v of fleet.values()) {
    if(matched.has(v.id) || !['offline','error','fault','unknown'].includes(v.state))continue;
    const alarm=v.fresh && ['error','fault'].includes(v.state);
    const cell=v.fresh?v.cell:'';
    rows.push({key:'fleet:'+v.id,level:alarm?'alarm':'unknown',label:'监控报位',title:alarm?'车辆报告故障':
      v.state==='offline'?'离线标记 · 待核实':'设备状态待核实',detail:alarm?'设备上报，未核实关联报警单':'不能据此确认当前在线状态',
      vehicle:v.id,cell,floor:tier(cell),channel:'fleet',blockers:[],blockedAt:'',find:[v.id,cell].join(' ').toLowerCase()});
  }
  return rows;
}

export interface Filter { level:Level|''; term:string; floor:string; }
export function selectRows(items:Evidence[],filter:Filter) {
  const q=filter.term.trim().toLowerCase();
  const result=items.filter(x=>(!filter.level||filter.level===x.level)&&
    (!filter.floor||String(x.floor)===filter.floor)&&(!q||x.find.includes(q)));
  result.sort((a,b)=>order.indexOf(a.level)-order.indexOf(b.level) || (b.observed??0)-(a.observed??0) ||
    (a.cluster?'0'+a.cluster:'1').localeCompare(b.cluster?'0'+b.cluster:'1') ||
    a.vehicle.localeCompare(b.vehicle,'en',{numeric:true}) || a.key.localeCompare(b.key));
  return result;
}
