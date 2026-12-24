import moment from 'moment';

const FORMAT = 'YYYY-MM-DD';

/** 页面和接口都用 "2026-12-21" 这种文字，只在日期控件内部换成 Date */
export const toDate = (text: string | null | undefined): Date | null => {
  const day = moment(text, FORMAT, true);
  return day.isValid() ? day.toDate() : null;
};

export const toText = (date: Date | null | undefined): string => date ? moment(date).format(FORMAT) : '';

/** 可选范围之外的日期 */
export const outside = (min: string, max: string) => (date: Date): boolean => {
  const text = toText(date);
  return !!min && text < min || !!max && text > max;
};
