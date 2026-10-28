import { NgModule } from '@angular/core';
import { SharedModule } from '@app/shared/shared.module';
import { DeviceRoutingModule } from './device-routing.module';
import { TemplatesModule } from '../.templates/templates.module';
import { MonitorComponent } from './monitor/monitor.component';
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
import { ControleditComponent } from './vehicle/control/edit/controledit.component'; //  异常完成
import { ControlCreateComponent } from './vehicle/control/create/create.component';
import { VehiclesComponent } from './vehicle/vehicles/vehicles.component';
import { DevicerouteComponent } from './vehicle/deviceroute/deviceroute.component'; //  路径状态
import { DevicerouteEditComponent } from './vehicle/deviceroute/edit/devicerouteedit.component';
import { ApplydisplayComponent } from './vehicle/applydisplay/applydisplay.component'; //  TVdisplay
import { ApplydisplayeditComponent } from './vehicle/applydisplay/edit/applydisplayedit.component';


@NgModule({
  declarations: [
    MonitorComponent,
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
    ControleditComponent, //  异常完成
    ControlCreateComponent,
    VehiclesComponent,
    DevicerouteComponent,
    DevicerouteEditComponent,
    ApplydisplayComponent, //  TVdisplay
    ApplydisplayeditComponent,
  ],
  imports: [
    SharedModule,
    DeviceRoutingModule,
    TemplatesModule
  ]
})
export class DeviceModule { }
