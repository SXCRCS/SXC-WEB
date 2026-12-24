import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DialogService } from '@app/core/services/dialog.service';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { formatShortStamp } from '../models/duration.util';
import { EQUIPMENT_STATE_LEGEND } from '../models/status-meta';
import type { EquipmentTaskItem, PillTone } from '../models/task-center.models';
import { EquipmentTaskStore } from '../stores/equipment-task.store';
import {
  CreateEquipmentTaskDialogComponent,
  CreateEquipmentTaskDialogData
} from '../ui/components/create-equipment-task-dialog.component';
import { FlowRowsDirective } from '@app/shared/directives/flow-rows.directive';
import { ActionButtonComponent } from '@app/shared/components/action-button/action-button.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { RollNumberComponent } from '@app/shared/components/roll-number/roll-number.component';

interface StatusChipItem {
  key: string;
  label: string;
  tone: PillTone | 'all';
  hint: string;
}

const LEGEND_HINT_BY_LABEL = new Map(EQUIPMENT_STATE_LEGEND.map(item => [item.label, item.hint]));

@Component({
  selector: 'app-equipment-tasks-page',
  standalone: true,
  providers: [EquipmentTaskStore],
  imports: [
    FormsModule,
    NzAlertModule,
    NzEmptyModule,
    NzButtonModule,
    NzIconModule,
    NzInputModule,
    NzPaginationModule,
    NzSpinModule,
    NzTooltipModule,
    FlowRowsDirective,
    ActionButtonComponent,
    SegmentComponent,
    SegmentItemDirective,
    RollNumberComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './equipment-tasks.page.html',
  styleUrls: ['./equipment-tasks.page.scss']
})
export class EquipmentTasksPage {
  readonly store = inject(EquipmentTaskStore);
  private readonly dialog = inject(DialogService);

  readonly legend = EQUIPMENT_STATE_LEGEND;

  readonly statusChips: readonly StatusChipItem[] = [
    { key: '', label: '全部', tone: 'all', hint: '' },
    { key: 'Error', label: '异常', tone: 'red', hint: LEGEND_HINT_BY_LABEL.get('异常') ?? '' },
    { key: 'Blocked', label: '就绪受阻', tone: 'orange', hint: LEGEND_HINT_BY_LABEL.get('就绪受阻') ?? '' },
    { key: 'Running', label: '运行中', tone: 'blue', hint: LEGEND_HINT_BY_LABEL.get('运行中') ?? '' },
    { key: 'Sent', label: '已下发 PLC', tone: 'purple', hint: LEGEND_HINT_BY_LABEL.get('已下发 PLC') ?? '' },
    { key: 'Ready', label: '就绪', tone: 'gray', hint: LEGEND_HINT_BY_LABEL.get('就绪') ?? '' },
    { key: 'Created', label: '已创建', tone: 'gray', hint: LEGEND_HINT_BY_LABEL.get('已创建') ?? '' },
    { key: 'Completed', label: '已完成', tone: 'green', hint: LEGEND_HINT_BY_LABEL.get('已完成') ?? '' }
  ];

  readonly timeStr = formatShortStamp;

  chipCount(key: string): number | null {
    const active = this.store.stateFilter();
    const counts = this.store.stateCounts();
    if (!active) {
      return key === '' ? counts['all'] : (counts[key] ?? 0);
    }
    if (key === active) {
      return counts[key] ?? this.store.visibleItems().length;
    }
    return null;
  }

  primaryTime(row: EquipmentTaskItem): { tag: string; value: string } {
    if (row.updateTime) return { tag: '更', value: this.timeStr(row.updateTime) };
    if (row.completedTime) return { tag: '完', value: this.timeStr(row.completedTime) };
    if (row.startedTime) return { tag: '始', value: this.timeStr(row.startedTime) };
    return { tag: '创', value: this.timeStr(row.createTime) };
  }

  secondaryTime(row: EquipmentTaskItem): { tag: string; value: string } | null {
    if (row.updateTime && row.createTime) return { tag: '创', value: this.timeStr(row.createTime) };
    if (row.completedTime && row.startedTime) return { tag: '始', value: this.timeStr(row.startedTime) };
    return null;
  }

  openCreateDialog(): void {
    const data: CreateEquipmentTaskDialogData = {
      devices: this.store.devices(),
      loadVehicles: () => this.store.loadVehicles(),
      submitFn: payload => this.store.create(payload)
    };
    void this.dialog.open(CreateEquipmentTaskDialogComponent, {
      width: '500px',
      disableClose: true,
      data
    });
  }
}
