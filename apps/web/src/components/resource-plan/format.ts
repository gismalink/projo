export const months = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
export const money = (v: number | null | undefined) =>
  v == null ? 'Нет оклада в ₽' : v.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';
export const total = (v: (number | null)[]) =>
  v.includes(null) ? null : v.reduce<number>((s, n) => s + (n ?? 0), 0);
export const amount = (n: number) => Number(n.toFixed(2));
