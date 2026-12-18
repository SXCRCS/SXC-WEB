import { NgModule } from '@angular/core';
import { SharedModule } from '@app/shared/shared.module';
import { TemplatesModule } from '../.templates/templates.module';
import { AttentionComponent } from './attention/attention.component';
import { DailyTasksComponent } from './daily-tasks/daily-tasks.component';
import { DeviceRoutingModule } from './device-routing.module';
import { MonitorBinComponent } from './monitor/bin/bin.component';
import { CapacityComponent } from './monitor/capacity.component';
import { MonitorErrorComponent } from './monitor/error/error.component';
import { FloorComponent } from './monitor/floor.component';
import { MonitorInstructComponent } from './monitor/instruct/instruct.component';
import { MapKeyComponent } from './monitor/map-key.component';
import { MonitorComponent } from './monitor/monitor.component';
import { MoveVehicleComponent } from './monitor/move-vehicle.component';
import { MonitorScannerComponent } from './monitor/scanner/scanner.component';
import { VehicleControllerComponent } from './monitor/vehicle-controller/vehicle-controller.component'; // yzc - 车辆遥控器
import { DevicerouteComponent } from './vehicle/deviceroute/deviceroute.component'; //  路径状态
import { DevicerouteEditComponent } from './vehicle/deviceroute/edit/devicerouteedit.component';
import { VehiclesComponent } from './vehicle/vehicles/vehicles.component';

@NgModule({
  declarations: [
    MonitorComponent,
    MoveVehicleComponent,
    MonitorErrorComponent,
    MonitorInstructComponent,
    MonitorScannerComponent,
    MonitorBinComponent,
    VehicleControllerComponent, // yzc - 车辆遥控器
    VehiclesComponent,
    DevicerouteComponent,
    DevicerouteEditComponent,
  ],
  imports: [
    FloorComponent,
    MapKeyComponent,
    CapacityComponent,
    AttentionComponent,
    DailyTasksComponent,
    SharedModule,
    DeviceRoutingModule,
    TemplatesModule
  ]
})
export class DeviceModule { }
