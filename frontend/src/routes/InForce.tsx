import { Siren } from 'lucide-react';

import type { RouteWarnings } from '../api/queries';
import { namesInForce } from '../road/briefing';
import styles from './InForce.module.css';

interface Props {
  warnings: RouteWarnings | undefined;
  /** Names the route, where that is not clear from what stands around it. */
  route?: string;
}

/**
 * Official warnings on a route. They stand wherever a route is offered, because they can be right
 * where the forecast that ranks the routes sees nothing.
 */
export function InForce({ warnings, route }: Props) {
  const names = namesInForce(warnings?.data);
  if (names.length === 0) return null;
  const [first, second, ...others] = names;
  return (
    <span className={styles.inForce}>
      <Siren size={18} aria-hidden="true" />
      <span>
        {route && `Route ${route}: `}
        {[first, second].filter(Boolean).join(', ')}
        {others.length > 0 && ` and ${others.length} more`}
      </span>
    </span>
  );
}
