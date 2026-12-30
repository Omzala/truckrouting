import { INTERSTATE_BAND, parseHighway, SHIELD_PATHS, type Highway } from '../lib/shields';
import styles from './HighwayShields.module.css';

/** A route's highways as the signs a driver will see along it. */
export function HighwayShields({ highways }: { highways: string[] }) {
  if (highways.length === 0) return <span className={styles.local}>Local roads</span>;
  return (
    <span className={styles.row}>
      <span className="visually-hidden">{highways.join(', ')}</span>
      {highways.map((name) => (
        <Shield key={name} {...parseHighway(name)} />
      ))}
    </span>
  );
}

function Shield({ kind, number }: Highway) {
  const isInterstate = kind === 'interstate';
  const clip = `shield-${kind}-${number}`;
  return (
    <svg className={styles.shield} viewBox="0 0 60 60" aria-hidden="true">
      {isInterstate ? (
        <>
          <clipPath id={clip}>
            <path d={SHIELD_PATHS.interstate} />
          </clipPath>
          <g clipPath={`url(#${clip})`}>
            <rect width="60" height="60" fill="#1d4f91" />
            <rect width="60" height={INTERSTATE_BAND} fill="#b22234" />
          </g>
          <path d={SHIELD_PATHS.interstate} fill="none" stroke="#ffffff" strokeWidth="3" />
        </>
      ) : (
        <path d={SHIELD_PATHS[kind]} fill="#ffffff" stroke="#1a1f1e" strokeWidth="3" />
      )}
      <text
        x="30"
        y={isInterstate ? 45 : 40}
        textAnchor="middle"
        fontSize={number.length > 2 ? 21 : 27}
        fontWeight="800"
        fill={isInterstate ? '#ffffff' : '#1a1f1e'}
      >
        {number}
      </text>
    </svg>
  );
}
