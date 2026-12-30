/** Puts the recommendation into words. The numbers and the deciding criterion come from the API. */

import type { Route, Score, TripPlan } from '../api/types';
import { formatDuration, formatNumber } from '../lib/format';
import { RISK_LABELS, type RiskLevel } from '../lib/risk';

const HAZARDS: [keyof Score, RiskLevel][] = [
  ['no_travel_miles', 'no_travel'],
  ['severe_miles', 'severe'],
  ['high_miles', 'high'],
];

/** Why the recommended route was picked, compared with the route a driver might expect. */
export function explainChoice(plan: TripPlan): string {
  const { route_id, comparisons } = plan.recommendation;
  const best = plan.routes.find(({ id }) => id === route_id);
  // Compare with the fastest route, because giving up time is what needs a reason.
  const rivals = comparisons.map(({ route_id: id, decided_by }) => ({
    route: plan.routes.find((route) => route.id === id),
    decidedBy: decided_by,
  }));
  const rival = rivals.sort(
    (a, b) => (a.route?.travel_seconds ?? 0) - (b.route?.travel_seconds ?? 0),
  )[0];
  if (!best || !rival?.route) return 'The only route found for this trip.';
  return compare(best, rival.route, rival.decidedBy);
}

function compare(best: Route, other: Route, decidedBy: keyof Score | null): string {
  const hazard = HAZARDS.find(([field]) => field === decidedBy);
  if (hazard) {
    const [field, level] = hazard;
    const own = best.score[field];
    return `Route ${other.id} has ${count(other.score[field], level)}. This one has ${
      own ? `only ${formatNumber(own)}` : 'none'
    }.`;
  }
  if (decidedBy === 'average_risk') {
    const [own, others] = [best, other].map(({ score }) => score.average_risk.toFixed(2));
    return `Calmer than route ${other.id} overall, with an average risk of ${own} against ${others}.`;
  }
  const saved = other.travel_seconds - best.travel_seconds;
  return saved >= 60
    ? `As safe as route ${other.id}, and ${formatDuration(saved)} faster.`
    : `As safe and as fast as route ${other.id}.`;
}

/** "62 miles Severe, 18 miles High", or null on a route with neither. */
export function describeHazards({ score }: Route): string | null {
  const parts = HAZARDS.filter(([field]) => score[field] > 0).map(([field, level]) =>
    count(score[field], level),
  );
  return parts.length > 0 ? parts.join(', ') : null;
}

const count = (miles: number, level: RiskLevel) =>
  `${formatNumber(miles)} ${miles === 1 ? 'mile' : 'miles'} ${RISK_LABELS[level]}`;
