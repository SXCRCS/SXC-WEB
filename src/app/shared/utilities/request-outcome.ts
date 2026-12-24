import type { ActionResult } from '@app/shared/components/action-button/action-button.component';

/** 没有得到明确答复：超时、断网或服务端异常。操作可能已经受理，不能当成失败，更不能引导重试 */
export function isUnconfirmed(error: any): boolean {
  const status = Number(error?.status);
  return error?.name === 'TimeoutError' || status === 408 || !(status >= 400 && status < 500);
}

/** 写操作出错后按钮显示什么：明确被拒才是失败，结果不明交给提示说明 */
export function failureResult(error: any): ActionResult {
  return isUnconfirmed(error) ? 'cancelled' : 'failed';
}
