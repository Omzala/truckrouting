/** The names and pictures of what makes a road dangerous beyond the brief's three limits. */

import {
  CloudFog,
  CloudLightning,
  Fuel,
  Snowflake,
  Sunset,
  Wind,
  type LucideIcon,
} from 'lucide-react';

import type { Advisory, Hazard } from '../api/types';

export const HAZARD_ICONS: Record<Hazard, LucideIcon> = {
  crosswind: Wind,
  ice: Snowflake,
  low_visibility: CloudFog,
  thunder: CloudLightning,
  glare: Sunset,
  gelling: Fuel,
};

const NAMES: Record<Hazard, string> = {
  crosswind: 'Crosswind',
  ice: 'Black ice',
  low_visibility: 'Low visibility',
  thunder: 'Thunderstorms',
  glare: 'Low sun ahead',
  gelling: 'Diesel can gel',
};

export const nameHazard = ({ hazard, side }: Pick<Advisory, 'hazard' | 'side'>) =>
  side === null ? NAMES[hazard] : `${NAMES[hazard]} from the ${side}`;
