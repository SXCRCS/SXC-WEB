import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, Input, ViewChild, computed, inject, signal } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Observable, Subscription, map, timeout } from 'rxjs';
import { webApis } from '@app/core/services/http.service';
import { FLOW_WINDOW, FlowApi } from '../task-center/api/flow.api';
import { FlowSnapshot } from '../task-center/models/flow.model';
import { AlarmBatch, Evidence, Fleet, Jump, Level, Observations, currentAlarmBatch, equipmentRows, flowRows, levels, policy, selectRows } from './attention.model';
import { AttentionLink } from './attention-link';
import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { RollNumberComponent } from '@app/shared/components/roll-number/roll-number.component';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';

@Component({
  selector:'app-attention', standalone:true, imports:[NzButtonModule,NzDrawerModule,NzIconModule,NzPaginationModule,ActionButtonComponent,SegmentComponent,SegmentItemDirective,RollNumberComponent,FormsModule,NzInputModule,NzSelectModule,NzSkeletonModule], changeDetection:ChangeDetectionStrategy.OnPush,
  templateUrl:'./attention.component.html', styleUrls:['./attention.component.scss']
})
export class AttentionComponent {
  @Input({ required:true }) fleet!:()=>Fleet;
  @Input({ required:true }) locate!:(id:string)=>boolean;
  @ViewChild('rows') list:ElementRef<HTMLElement>;
  @ViewChild('trigger',{read:ElementRef}) trigger:ElementRef<HTMLButtonElement>;
  private readonly api=inject(FlowApi);
  private readonly http=inject(HttpClient);
  private readonly links=inject(AttentionLink);
  private readonly host=inject(ElementRef<HTMLElement>);
  private readonly stats={business:new Observations(),legacy:new Observations()};
  private awaitNext?:ReturnType<typeof setTimeout>;
  private expire?:ReturnType<typeof setTimeout>;
  private serial=0;
  private area=-1;
  private read?:Subscription;
  // 手动刷新的按钮结果；重复 resolve 无效果，轮询触发的读取不影响按钮
  private settle?:(result:ActionResult)=>void;
  private readingSince=0;
  readonly opened=signal(false);
  readonly items=signal<Evidence[]>([]);
  readonly points=signal(new Map<string,Fleet['points'][number]>());
  readonly categories=Object.keys(levels) as Level[];
  readonly labels=levels;
  readonly category=signal<Level|''>('');
  readonly query=signal('');
  readonly floor=signal('');
  readonly page=signal(0);
  readonly pageSize=12;
  readonly watching=signal(false);
  readonly stale=signal(false);
  readonly status=signal('');
  readonly notice=signal('');
  readonly sourceNote=signal('');
  readonly loading=signal(false);
  readonly blocked=signal(false);
  readonly canWatch=signal(false);
  readonly results=computed(()=>selectRows(this.items(),{level:this.category(),term:this.query(),floor:this.floor()}));
  readonly bands=computed(()=>this.categories.map(key=>({key,n:this.items().filter(row=>row.level===key).length})));
  readonly floors=computed(()=>[...new Set(this.items().map(x=>x.floor))].sort((a,b)=>a-b));
  readonly pages=computed(()=>Math.max(1,Math.ceil(this.results().length/this.pageSize)));
  readonly shown=computed(()=>{
    const rows=this.results(), count=new Map<string,number>();
    for(const row of rows) if(row.cluster) count.set(row.cluster,(count.get(row.cluster)??0)+1);
    const from=this.page()*this.pageSize;
    return rows.slice(from,from+this.pageSize).map((row,index)=>({row,
      group:row.cluster && count.get(row.cluster)>1 && (index===0||rows[from+index-1].cluster!==row.cluster)?count.get(row.cluster):0}));
  });

  constructor(){
    const nav=inject(Router).events.subscribe(e=>{
      if(e instanceof NavigationStart && this.opened())this.close(false);
    });
    inject(DestroyRef).onDestroy(()=>{ nav.unsubscribe();this.cancel(); });
  }

  open() {
    if(this.opened())return;
    this.items.set([]);this.points.set(new Map());this.notice.set('');this.status.set('');this.sourceNote.set('');
    this.stale.set(false);this.category.set('');this.floor.set('');this.query.set('');this.page.set(0);
    this.area=this.fleet().area;
    this.opened.set(true);
    this.refresh();
  }

  private forget(){this.stats.business.clear();this.stats.legacy.clear();}
  private cancel(){
    this.settle?.('cancelled');
    this.serial++;this.read?.unsubscribe();this.loading.set(false);
    clearTimeout(this.awaitNext);clearTimeout(this.expire);this.watching.set(false);this.forget();
  }
  close(restore=true){
    this.cancel();this.opened.set(false);
    this.items.set([]);this.points.set(new Map());
    if(restore)this.trigger.nativeElement.focus({preventScroll:true});
  }
  @HostListener('document:visibilitychange')
  suspend(){if(document.hidden && this.opened())this.pause('页面已隐藏，需重新读取');}
  private pause(message:string){
    this.cancel();this.stale.set(true);this.notice.set(message);
    this.items.update(items=>items.filter(x=>x.level!=='observe'));
    this.page.update(p=>Math.min(p,this.pages()-1));
  }
  watch(){
    this.watching.update(v=>!v);clearTimeout(this.awaitNext);this.forget();
    if(this.watching())this.refresh();
    else this.pause('已暂停观察，请刷新核对当前状态');
  }

  changePage(to=0){
    this.page.set(Math.min(this.pages()-1,Math.max(to,0)));
    this.list?.nativeElement.scrollTo({top:0});
  }
  filter(key:Level|''){this.category.set(key);this.changePage();}
  find(value:string){this.query.set(value);this.changePage();}
  layer(value:string){this.floor.set(value);this.changePage();}

  readonly reload=()=>new Promise<ActionResult>(done=>{
    if(this.loading()){done('cancelled');return;}
    this.settle=done;
    this.refresh();
    if(!this.loading())done('cancelled');
  });

  refresh(){
    if(this.loading()||!this.opened()||document.hidden)return;
    if(!this.host.nativeElement.isConnected||this.area!==this.fleet().area) {
      this.close();return;
    }
    clearTimeout(this.awaitNext);
    this.loading.set(true);this.notice.set('');this.readingSince=performance.now();
    const seq=++this.serial;
    const canFlow=this.links.allowed('flow'), canOrders=this.links.allowed('control'), canAlarm=this.links.allowed('alarm');
    this.canWatch.set(canFlow);
    const messages:string[]=[],notes:string[]=[],rows:Evidence[]=[];
    this.read=new Subscription();
    const chain:(()=>void)[]=[];
    const fresh=this.fleet();
    const points=new Map(fresh.points.map(p=>[p.id,p]));
    const unique=points.size===fresh.points.length;
    if(!unique){ points.clear();messages.push('监控车号重复，暂不关联'); }
    let current:AlarmBatch|null=null,failed=false,denied=false;
    const finish=()=>{
      if(seq!==this.serial)return;
      this.settle?.(failed?'failed':'done');
      const latest=this.fleet();
      if(!this.host.nativeElement.isConnected||this.area!==latest.area){this.close();return;}
      this.loading.set(false);
      this.blocked.set(latest.picking);
      this.points.set(points);
      if(!canFlow)notes.push('无任务菜单');
      if(!canOrders)notes.push('无业务单据菜单');
      if(!canAlarm)notes.push('无报警菜单');
      if(!latest.connected)messages.push('监控未连接，位置待核');
      if(latest.picking)messages.push('选点中，先退出选点再定位');
      const equipment=equipmentRows(points,current);
      if(denied) {
        this.cancel();this.points.set(new Map());this.items.set([]);this.sourceNote.set('');
        this.status.set('');this.notice.set('权限已变化，已清空。请核对登录和菜单权限。');this.stale.set(true);return;
      }
      if(failed || !latest.connected || !unique || !canFlow){this.watching.set(false);this.forget();}
      if(!this.watching()){
        this.items.set([...rows.filter(x=>x.level!=='observe'),...equipment]);
      } else {
        this.items.set([...rows,...equipment]);
      }
      this.page.update(p=>Math.min(p,this.pages()-1));
      this.sourceNote.set(notes.join(' · '));
      this.notice.set(messages.join(' · '));
      this.status.set(new Date().toLocaleTimeString('zh-CN',{hour12:false}));
      clearTimeout(this.expire);this.stale.set(false);
      const remaining=policy.staleMs-(performance.now()-this.readingSince);
      if(remaining<=0){this.pause('本批读取耗时过长，快照已失效');return;}
      this.expire=setTimeout(()=>this.pause('快照已过期，重新读取后再定位'),remaining);
      if(this.watching()&&canFlow)this.awaitNext=setTimeout(()=>this.refresh(),policy.sampleMs);
    };
    const advance=()=>{ if(seq===this.serial)(chain.shift()??finish)(); };
    for(const channel of (['business','legacy','current'] as const)){
      // 每一路按后端校验的菜单放行：管理单留痕查 /device/vcontrol，内核流程查 /device/vtask。
      if(channel==='current'?!canAlarm:channel==='business'?!canOrders:!canFlow)continue;
      chain.push(()=>{
        const label=channel==='business'?'管理单':channel==='legacy'?'内核':'当前报警';
        const request:Observable<AlarmBatch | FlowSnapshot>=channel==='current'?this.http.get<AlarmBatch>(webApis['default']+'/api/kernel/alarm-records',
          {params:{source:'current'}}).pipe(timeout(10000),map(currentAlarmBatch)):
          this.api.snapshot(channel);
        this.read.add(request.subscribe({
          next:(data:AlarmBatch|FlowSnapshot)=>{
            if(seq!==this.serial)return;
            if(channel==='current') {
              current=data as AlarmBatch;
              notes.push(label+' '+current.items.length+(current.truncated?'（截断）':''));
            } else {
              const frame=data as FlowSnapshot;
              const eligible=frame.items.filter(f=>{
                const p=points.get(String(f.assignedVehicle));
                return fresh.connected && p?.fresh && p.state==='running';
              });
              const times=this.watching()?this.stats[channel].accept({...frame,items:eligible},performance.now()):new Map<string,number>();
              rows.push(...flowRows(frame,times,points));
              notes.push(label+' '+frame.items.length+'/'+FLOW_WINDOW);
            }
          },
          error:(err:any)=>{
            if(seq!==this.serial)return;
            failed=true;
            if([401,403,419,428].includes(err?.status)){denied=true;finish();return;}
            // 反馈留在抽屉内；观察失败不循环叠加弹窗。
            const reason=err?.name==='TimeoutError' || [408,504].includes(err?.status) ? '请求超时' :
              typeof err?.error?.message==='string' ? err.error.message.trim().slice(0,80) : '';
            messages.push(label+'读取失败，未计入'+(reason?'：'+reason:''));advance();
          },
          complete:advance
        }));
      });
    }
    advance();
  }

  mapAllowed(row:Evidence){
    const point=this.points().get(row.vehicle);
    return !this.blocked() && !!point?.fresh && !!point.cell;
  }
  goMap(row:Evidence){
    if(this.loading()||this.stale()||!this.mapAllowed(row))return;
    if(this.area!==this.fleet().area){ this.pause('区域已变化，请重新打开'); return; }
    if(this.locate(row.vehicle)){this.close(false);return;}
    this.pause('报位已变化或无法定位，请重新读取');
  }
  async openRecord(link:Jump){
    if(this.loading()||this.stale()||!link)return;
    this.close(false);
    if(!(await this.links.go(link)) && this.host.nativeElement.isConnected){
      this.open();this.notice.set('无法进入，请检查页面权限');
    }
  }
}
