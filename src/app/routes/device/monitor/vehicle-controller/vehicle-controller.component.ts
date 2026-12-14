// yzc - 车辆遥控器弹窗组件：方向键控制车辆移动，并支持原地顶升取货/放下放货单步指令
import { Component, Input, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { DialogService } from '@app/core/services/dialog.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { executeManualLift, ManualLiftAction } from '../manual-lift';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-vehicle-controller',
  templateUrl: './vehicle-controller.component.html',
  styleUrls: ['./vehicle-controller.component.scss']
})
export class VehicleControllerComponent {

  @Input()
  public data: { deviceId: string; deviceData: any };

  // yzc - 目标坐标（用户点击方向键后设置）
  private _targetCoord: string | null = null;
  // yzc - 当前移动方向描述
  private _direction: string = '';
  // yzc - 任务步骤：1=空车去起点，3=载货去终点
  private _status: string = '1';
  // 原地取放货执行状态
  public liftAction: ManualLiftAction | null = null;
  public liftError = '';

  constructor(
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _dialogService: DialogService,
    private _cdr: ChangeDetectorRef,
    private _modalRef: NzModalRef
  ) { }

  // yzc - 设备 ID（车号）
  public get deviceId(): string {
    return this.data.deviceId;
  }

  // yzc - 当前设备实时数据（直接从侧栏传入的 userData.data）
  private get _deviceData(): any {
    return this.data.deviceData;
  }

  // yzc - 当前列 Bay
  public get currentBay(): number {
    return Number(this._deviceData?.raw?.Bay ?? 0);
  }

  // yzc - 当前排 Row
  public get currentRow(): number {
    return Number(this._deviceData?.raw?.Row ?? 0);
  }

  // yzc - 当前层 Tier
  public get currentTier(): number {
    return Number(this._deviceData?.raw?.Tier ?? 0);
  }

  // yzc - 格式化坐标：层-列-排（Tier-Bay-Row），两位补零
  private formatCoord(tier: number, bay: number, row: number): string {
    const pad = (n: number) => String(Math.max(0, n)).padStart(2, '0');
    return `${pad(tier)}-${pad(bay)}-${pad(row)}`;
  }

  // yzc - 当前坐标字符串（层-列-排）
  public get currentCoord(): string {
    return this.formatCoord(this.currentTier, this.currentBay, this.currentRow);
  }

  // yzc - 设备状态
  public get deviceState(): string {
    return this._deviceData?.state ?? 'unknown';
  }

  // yzc - 设备是否启用
  public get deviceEnabled(): boolean {
    return !!this._deviceData?.enabled;
  }

  // yzc - 电量
  public get battery(): string {
    const val = this._deviceData?.raw?.BatteryStatus;
    return val !== undefined && val !== null ? `${val}` : '--';
  }

  // yzc - 目标坐标
  public get targetCoord(): string | null {
    return this._targetCoord;
  }

  // yzc - 当前移动方向描述
  public get direction(): string {
    return this._direction;
  }

  // yzc - 是否可以发送（已选择目标坐标）
  public get canSend(): boolean {
    return this._targetCoord !== null;
  }

  // yzc - 当前任务步骤
  public get status(): string {
    return this._status;
  }

  // yzc - 任务步骤按钮文案：1=空车，3=载货
  public get statusLabel(): string {
    return this._status === '1'
      ? this._i18nService.translate('vehicleController.statusEmpty')
      : this._i18nService.translate('vehicleController.statusLoaded');
  }

  // yzc - 切换任务步骤：1 ↔ 3
  public toggleStatus(): void {
    this._status = this._status === '1' ? '3' : '1';
  }

  // yzc - 上移：排 - 1（Row - 1），层/列不变
  public moveForward(): void {
    this._targetCoord = this.formatCoord(this.currentTier, this.currentBay, this.currentRow - 1);
    this._direction = this._i18nService.translate('vehicleController.moveForward');
  }

  // yzc - 下移：排 + 1（Row + 1），层/列不变
  public moveBackward(): void {
    this._targetCoord = this.formatCoord(this.currentTier, this.currentBay, this.currentRow + 1);
    this._direction = this._i18nService.translate('vehicleController.moveBackward');
  }

  // yzc - 左移：列 - 1（Bay - 1），层/排不变
  public moveLeft(): void {
    this._targetCoord = this.formatCoord(this.currentTier, this.currentBay - 1, this.currentRow);
    this._direction = this._i18nService.translate('vehicleController.moveLeft');
  }

  // yzc - 右移：列 + 1（Bay + 1），层/排不变
  public moveRight(): void {
    this._targetCoord = this.formatCoord(this.currentTier, this.currentBay + 1, this.currentRow);
    this._direction = this._i18nService.translate('vehicleController.moveRight');
  }

  // yzc - 重置目标坐标
  public resetTarget(): void {
    this._targetCoord = null;
    this._direction = '';
  }

  // yzc - 发送手工避让任务指令
  public sendCommand = async (): Promise<void> => {
    if (!this._targetCoord || this.liftAction) {
      return;
    }
    const res = await this._httpService.post('rmstask', {
      id: 0,
      device: this.data.deviceId,
      OriginalCoordinate: this._targetCoord,
      DestinationCoordinate: this._targetCoord,
      status: this._status,
      taskKind: '100',
      barcode: this.data.deviceId
    }).catch(() => undefined);
    if (res !== undefined) {
      this._toastService.show(this._i18nService.translate('vehicleController.sendSuccess'));
      // yzc - 发送成功后清空目标，等待下一次操作
      this._targetCoord = null;
      this._direction = '';
    }
  }

  // 原地单步取货（顶升）/ 放货（放下）
  public sendLift = async (action: ManualLiftAction): Promise<void> => {
    if (this.liftAction) {
      return;
    }
    const confirmKey = action === 'PickUp' ? 'vehicleController.pickUpConfirm' : 'vehicleController.dropOffConfirm';
    const confirmed = await this._dialogService.confirm(
      this._i18nService.translate(confirmKey, { id: this.deviceId })
    );
    if (!confirmed) {
      return;
    }
    this.liftAction = action;
    this.liftError = '';
    this._cdr.markForCheck();
    try {
      const reason = action === 'PickUp' ? '遥控器原地顶升取货' : '遥控器原地放下放货';
      const res = await executeManualLift(
        this._httpService,
        this._i18nService,
        this.deviceId,
        action,
        'ui:controller',
        reason
      );
      if (res.ok) {
        this._toastService.show(res.message);
      } else if (!res.silent && res.message) {
        this.liftError = res.message;
        this._dialogService.actionAlert(res.message);
      }
    } finally {
      this.liftAction = null;
      this._cdr.markForCheck();
    }
  };

  public close(): void {
    this._modalRef.close();
  }
}
