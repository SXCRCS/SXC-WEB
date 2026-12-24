import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';
import { AlarmsComponent } from './alarms/alarms.component';
import { ApplyHistoryComponent } from './applyhis/apply-history.component';
import { ControlHistoryComponent } from './controlhis/control-history.component';
import { MonitorComponent } from './monitor/monitor.component';
import { RmsTaskHistoryComponent } from './rmstaskhis/rms-task-history.component';
import { BusinessOrdersPage } from './task-center/pages/business-orders.page';
import { EquipmentTasksPage } from './task-center/pages/equipment-tasks.page';
import { ShuttleCommandHistoryPage } from './task-center/pages/shuttle-command-history.page';
import { ShuttleCommandsPage } from './task-center/pages/shuttle-commands.page';
import { ShuttleDispatchPage } from './task-center/pages/shuttle-dispatch.page';
import { UserOpHistoryComponent } from './userops/user-op-history.component';
import { EvasionHotspotComponent } from './evasion/evasion-hotspot.component';
import { DevicerouteComponent } from './vehicle/deviceroute/deviceroute.component';
import { VehiclesComponent } from './vehicle/vehicles/vehicles.component';

const routes: Routes = [
  { path: 'kernel-flow', redirectTo: 'vtask', pathMatch: 'full' },
  { path: 'alarms', component: AlarmsComponent },
  { path: 'applyhis', component: ApplyHistoryComponent },
  { path: 'controlhis', component: ControlHistoryComponent },
  { path: 'rmstaskhis', component: RmsTaskHistoryComponent },
  { path: 'userops', component: UserOpHistoryComponent },
  { path: 'evasion', component: EvasionHotspotComponent },
  {
    path: 'monitor',
    component: MonitorComponent,
    data: { pageMotion: false, keepAlive: true } // 2D/3D 画面重：直接切换不加过渡，离开后保留场景，回来不重建
  },
  {
    path: 'instruction',
    component: EquipmentTasksPage
  },
  {
    path: 'vtask',
    component: ShuttleDispatchPage
  },
  {
    path: 'vcommand',
    component: ShuttleCommandsPage
  },
  {
    path: 'vcommandhis',
    component: ShuttleCommandHistoryPage
  },
  {
    path: 'vinstruction',
    redirectTo: 'vtask',
    pathMatch: 'full'
  },
  {
    path: 'vcontrol',
    component: BusinessOrdersPage
  },
  {
    path: 'vvehicles',
    component: VehiclesComponent
  },
  {
    path: 'deviceroute',
    component: DevicerouteComponent
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class DeviceRoutingModule { }
