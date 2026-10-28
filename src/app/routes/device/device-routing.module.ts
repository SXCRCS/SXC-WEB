import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';
import { MonitorComponent } from './monitor/monitor.component';
import { InstructionComponent } from './instruction/instruction.component';
import { VehicleTaskComponent } from './vehicle/task/task.component';
import { VehicleInstructionComponent } from './vehicle/instruction/instruction.component';
import { VehicleControlComponent } from './vehicle/control/control.component';
import { VehiclesComponent } from './vehicle/vehicles/vehicles.component';
import { DevicerouteComponent } from './vehicle/deviceroute/deviceroute.component'; 
import { ApplydisplayComponent } from './vehicle/applydisplay/applydisplay.component'; 


const routes: Routes = [
  {
    path: 'monitor',
    component: MonitorComponent
  },
  {
    path: 'instruction',
    component: InstructionComponent
  },
  {
    path: 'vtask',
    component: VehicleTaskComponent
  },
  {
    path: 'vinstruction',
    component: VehicleInstructionComponent
  },
  {
    path: 'vcontrol',
    component: VehicleControlComponent
  },
  {
    path: 'vvehicles',
    component: VehiclesComponent
  },
  {
    path: 'deviceroute',
    component: DevicerouteComponent
  },
  {
    path: 'applydisplay',
    component: ApplydisplayComponent 
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class DeviceRoutingModule { }
