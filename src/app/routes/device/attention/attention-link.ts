import { DestroyRef, Injectable, inject } from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { RouterService } from '@app/core/services/router.service';
import { Jump } from './attention.model';

const destinations={ control:'/device/vcontrol', instruction:'/device/instruction', rmstask:'/device/vtask', alarm:'/device/alarms', flow:'/device/kernel-flow', map:'/device/monitor', queue:'/device/monitor' };

// 只移交一次定位意图，不保存响应、不写 URL、路由历史、持久化或控制命令。
@Injectable({providedIn:'root'})
export class AttentionLink {
  private readonly routes=inject(RouterService);
  private readonly router=inject(Router);
  private next?:Jump;
  private opening?:number;
  constructor(){
    // 首次进入时 navigate() 可能在 ngOnInit 之前完成。意图只交给这一次路由，
    // 不能早清、延时猜测，或在用户随后直达其他页面时误用。
    const sub=this.router.events.subscribe(e=>{
      if(!this.next || !(e instanceof NavigationStart))return;
      if(this.opening!==undefined || e.url!==destinations[this.next.kind])this.next=undefined;
      else this.opening=e.id;
    });
    inject(DestroyRef).onDestroy(()=>sub.unsubscribe());
  }
  allowed(kind:Jump['kind']) {return this.routes.hasMenu(destinations[kind]);}
  async go(target:Jump) {
    if(!this.allowed(target.kind) || this.next)return false;
    this.opening=undefined;
    this.next=target;
    let entered=false;
    try {
      const url=destinations[target.kind];
      entered=(await this.routes.navigate(url)) && this.router.url===url;
      return entered;
    } catch { return false; }
    finally { if(!entered && this.next===target)this.next=undefined; }
  }

  // 同时支持首次进页和原壳 detach / attach。守卫未放行时不会进入目标组件。
  bind<K extends Jump['kind']>(kinds:K[],destroy:DestroyRef, handler:(to:Extract<Jump,{kind:K}>)=>void) {
    const apply=(url?:string)=>{
      const request=this.next;
      if(!request || !kinds.includes(request.kind as K) || url && url!==destinations[request.kind]) return false;
      this.next=undefined;
      handler(request as Extract<Jump,{kind:K}>);
      return true;
    };
    const sub=this.router.events.subscribe(e=>{if(e instanceof NavigationEnd)apply(e.urlAfterRedirects);});
    destroy.onDestroy(()=>sub.unsubscribe());
    return apply();
  }
}
