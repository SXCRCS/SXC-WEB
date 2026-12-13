/**
 * yzc 列表状态胶囊配置（管理任务、设备任务、四向车任务、四向车指令共用）
 * tone 对应 theme/status.scss 的 tone-xxx（胶囊）和 theme/table.scss 的 row-tone-xxx（整行色条）
 */
export type StatusTone = 'gray' | 'orange' | 'purple' | 'cyan' | 'blue' | 'green' | 'red';

export interface StatusPill {
  tone: StatusTone;
  icon: string;
  text: string;
  theme?: 'fill' | 'outline';
  spin?: boolean;
  /** 运行中：显示呼吸点 */
  running?: boolean;
  /** 图标小动画：drive 左右晃 / drop 上下跳 */
  anim?: 'drive' | 'drop';
}
