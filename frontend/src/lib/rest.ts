import type { Rest } from '../api/types';

/** "10 hours off duty", "30-minute break" or "Wait 3 hours" */
export function nameRest({ kind, seconds }: Pick<Rest, 'kind' | 'seconds'>): string {
  const minutes = Math.round(seconds / 60);
  const [amount, unit] = minutes % 60 === 0 ? [minutes / 60, 'hour'] : [minutes, 'minute'];
  if (kind === 'break') return `${amount}-${unit} break`;
  const time = `${amount} ${unit}${amount === 1 ? '' : 's'}`;
  return kind === 'wait' ? `Wait ${time}` : `${time} off duty`;
}
