import { ChangeDetectionStrategy, Component, DestroyRef, Directive, Input, OnInit, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { CrudComponent } from '../.templates/crud/crud.component';
import { AttentionLink } from './attention/attention-link';

const fields = { control: 'controlID', instruction: 'task', rmstask: 'relativeTaskNo' } as const;
type Page = keyof typeof fields;

// An equipment number, shuttle task number or vehicle ID is not a management index.
function validIndex(value: unknown): boolean {
  return (typeof value === 'number' || typeof value === 'string') &&
    /^[1-9]\d{0,9}$/.test(String(value)) && Number(value) <= 2147483647;
}

@Directive({ selector: 'crud-template[taskList]', standalone: true })
export class TaskListBinding implements OnInit {
  @Input({required: true}) taskList!: Page;
  private readonly links = inject(AttentionLink);
  private readonly destroy = inject(DestroyRef);
  private readonly list = inject(CrudComponent);

  ngOnInit() {
    this.links.bind([this.taskList], this.destroy, target => {
      if (validIndex(target.id)) this.list.focusReference(fields[this.taskList], target.id);
    });
  }
}

@Component({
  selector: 'app-task-reference', standalone: true, imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <span>{{ index ?? '—' }}</span>
    @if (valid(index)) {
      @for (to of destinations; track to) {
        @if (page !== to && links.allowed(to)) {
          <button type="button" (click)="$event.stopPropagation(); open(to)">
            {{ 'routes.device.taskLists.' + to | translate }}
          </button>
        }
      }
    }`,
  styles: [':host{display:inline-flex;align-items:center;gap:7px}button{border:0;background:none;padding:2px 0;color:var(--app-primary);cursor:pointer}button:hover,button:focus-visible{text-decoration:underline}']
})
export class TaskReferenceComponent {
  @Input({required: true}) page!: Page;
  @Input({required: true}) index!: unknown;
  readonly destinations = ['flow', 'control', 'instruction', 'rmstask'] as const;
  readonly valid = validIndex;
  readonly links = inject(AttentionLink);

  open(kind: Page | 'flow') {
    if (!validIndex(this.index)) return;
    const id = String(this.index);
    void this.links.go(kind === 'flow'
      ? { kind, source: 'business', id: 'CTRL:' + id, currentOnly: true }
      : { kind, id });
  }
}
