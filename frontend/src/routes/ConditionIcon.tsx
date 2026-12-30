import { CloudRain, Snowflake, Wind } from 'lucide-react';

import type { Reading } from '../lib/format';

const ICONS = { wind: Wind, rain: CloudRain, snow: Snowflake };
const NAMES = { wind: 'Wind', rain: 'Rain', snow: 'Snow' };

export function ConditionIcon({ kind }: { kind: Reading['kind'] }) {
  const Icon = ICONS[kind];
  return <Icon size={15} role="img" aria-label={NAMES[kind]} />;
}
