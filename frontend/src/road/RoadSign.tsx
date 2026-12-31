import {
  BedDouble,
  CircleHelp,
  Clock,
  Coffee,
  Flag,
  Hourglass,
  MoonStar,
  Siren,
  Snowflake,
  Sunrise,
  Truck,
  Umbrella,
  Wind,
  type LucideIcon,
} from 'lucide-react';
import { createElement } from 'react';

import type { Checkpoint } from '../api/types';
import type { RoadEvent } from './briefing';
import { HAZARD_ICONS } from './hazards';
import styles from './RoadSign.module.css';

const REST_ICONS = { off_duty: BedDouble, break: Coffee, wait: Hourglass } as const;

/**
 * An event as the kind of sign a driver knows it by: a yellow diamond warns, a blue square is about
 * services, a green one names a place.
 */
export function RoadSign({ event, checkpoint }: { event: RoadEvent; checkpoint?: Checkpoint }) {
  const icon = createElement(iconOf(event, checkpoint), { size: SMALL.has(event.kind) ? 15 : 21 });
  return (
    <span
      className={styles.sign}
      data-kind={event.kind}
      data-level={event.level}
      data-met={event.warning ? event.warning.is_met : undefined}
      aria-hidden="true"
    >
      {icon}
    </span>
  );
}

const SMALL = new Set(['dusk', 'dawn', 'clocks']);

function iconOf({ kind, hazard, rest }: RoadEvent, checkpoint?: Checkpoint): LucideIcon {
  switch (kind) {
    case 'leave':
      return Truck;
    case 'arrive':
      return Flag;
    case 'dusk':
      return MoonStar;
    case 'dawn':
      return Sunrise;
    case 'clocks':
      return Clock;
    case 'warning':
      return Siren;
    case 'rest':
      return rest ? REST_ICONS[rest.kind] : Coffee;
    case 'hazard':
      return hazard ? HAZARD_ICONS[hazard] : CircleHelp;
    case 'weather':
      return mainCause(checkpoint);
  }
}

/** What makes the weather at a checkpoint as bad as it is. */
function mainCause(checkpoint?: Checkpoint): LucideIcon {
  if (!checkpoint) return Wind;
  const { risk } = checkpoint;
  if (risk.snow === risk.level) return Snowflake;
  return risk.rain === risk.level ? Umbrella : Wind;
}
