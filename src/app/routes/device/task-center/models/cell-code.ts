/** 从 “1 / 01-02-25” 这类写法里取出货位码；站台号等不是货位的返回空 */
export const cellCode = (text: string | null | undefined): string => /\d{2}-\d{2}-\d{2}/.exec(text ?? '')?.[0] ?? '';
