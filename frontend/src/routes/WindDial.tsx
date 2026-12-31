import type { Checkpoint } from '../api/types';
import styles from './WindDial.module.css';

/** Closer to straight ahead or behind than this, wind does not push against the side. */
const HEAD_ON_DEGREES = 30;

/**
 * The truck from above, driving up the page, with the wind on the side it really comes from. A
 * compass direction means little to a driver. "From the left" does.
 */
export function WindDial({ checkpoint }: { checkpoint: Checkpoint }) {
  const { heading, weather, risk } = checkpoint;
  if (weather.wind_from === null) return null;
  const angle = (weather.wind_from - heading + 360) % 360;
  return (
    <figure className={styles.dial}>
      <svg viewBox="-36 -36 72 72" width={72} height={72} aria-hidden="true">
        <circle className={styles.ring} r={35} />
        <g className={styles.truck}>
          <rect x={-6.5} y={-17} width={13} height={9} rx={3} />
          <rect x={-7.5} y={-6.5} width={15} height={25} rx={2} />
        </g>
        <g className={styles.arrow} data-level={risk.wind} transform={`rotate(${angle})`}>
          <path d="M0-34V-23M-5-27.5L0-22L5-27.5" />
        </g>
      </svg>
      <figcaption>{describeSide(angle)}</figcaption>
    </figure>
  );
}

/** From where the wind meets the truck, for an angle clockwise from straight ahead. */
export function describeSide(angle: number): string {
  if (angle <= HEAD_ON_DEGREES || angle >= 360 - HEAD_ON_DEGREES) return 'Headwind';
  if (Math.abs(angle - 180) <= HEAD_ON_DEGREES) return 'Tailwind';
  return angle < 180 ? 'From the right' : 'From the left';
}
