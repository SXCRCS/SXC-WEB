import { TaskReferenceComponent, TaskListBinding } from './task-reference';
import { NgModule } from '@angular/core';
import { SharedModule } from '@app/shared/shared.module';
import { DeviceRoutingModule } from './device-routing.module';
import { TemplatesModule } from '../.templates/templates.module';
import { MonitorComponent } from './monitor/monitor.component';
import { MoveVehicleComponent } from './monitor/move-vehicle.component';
import { FloorComponent } from './monitor/floor.component';
import { DailyTasksComponent } from './daily-tasks/daily-tasks.component';
import { AttentionComponent } from './attention/attention.component';
import { CapacityComponent } from './monitor/capacity.component';
import { MapKeyComponent } from './monitor/map-key.component';
import { MonitorErrorComponent } from './monitor/error/error.component';
import { MonitorInstructComponent } from './monitor/instruct/instruct.component';
import { MonitorScannerComponent } from './monitor/scanner/scanner.component';
import { MonitorBinComponent } from './monitor/bin/bin.component';
import { VehicleControllerComponent } from './monitor/vehicle-controller/vehicle-controller.component'; // yzc - 车辆遥控器
import { InstructionComponent } from './instruction/instruction.component';
import { InstructionEditComponent } from './instruction/edit/edit.component';
import { VehicleTaskComponent } from './vehicle/task/task.component';
import { VehicleTaskEditComponent } from './vehicle/task/edit/edit.component';
import { VehicleInstructionComponent } from './vehicle/instruction/instruction.component';
import { VehicleControlComponent } from './vehicle/control/control.component';
import { ControlCreateComponent } from './vehicle/control/create/create.component';
import { VehiclesComponent } from './vehicle/vehicles/vehicles.component';
import { DevicerouteComponent } from './vehicle/deviceroute/deviceroute.component'; //  路径状态
import { DevicerouteEditComponent } from './vehicle/deviceroute/edit/devicerouteedit.component';


@NgModule({
  declarations: [
    MonitorComponent,
    FloorComponent,
    MoveVehicleComponent,
    MapKeyComponent,
    MonitorErrorComponent,
    MonitorInstructComponent,
    MonitorScannerComponent,
    MonitorBinComponent,
    VehicleControllerComponent, // yzc - 车辆遥控器
    InstructionComponent,
    InstructionEditComponent,
    VehicleTaskComponent,
    VehicleTaskEditComponent,
    VehicleInstructionComponent,
    VehicleControlComponent,
    ControlCreateComponent,
    VehiclesComponent,
    DevicerouteComponent,
    DevicerouteEditComponent,
  ],
  imports: [
    TaskReferenceComponent,
    TaskListBinding,
    CapacityComponent,
    AttentionComponent,
    DailyTasksComponent,
    SharedModule,
    DeviceRoutingModule,
    TemplatesModule
  ]
})
export class DeviceModule { }
