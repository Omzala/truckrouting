import { RotateCw, WifiOff } from 'lucide-react';
import { useState } from 'react';

import type { TripPlan } from '../api/types';
import { formatDayClock } from '../lib/format';
import styles from './KeptNotice.module.css';

export interface KeptPlan {
  /** When this forecast was made. */
  at: string;
  because: 'no-signal' | 'under-way' | 'no-answer' | 'refreshing';
}

const REASONS: Record<KeptPlan['because'], string> = {
  'no-signal': 'You have no signal.',
  'under-way': 'You are on your way.',
  'no-answer': 'The forecast can’t be refreshed right now.',
  refreshing: 'Getting a new forecast.',
};

interface Props {
  plan: TripPlan;
  kept: KeptPlan;
  onCheckAgain: () => Promise<void>;
}

/** Says that a plan is the one from last time, and offers to check what is left of the trip. */
export function KeptNotice({ plan, kept, onCheckAgain }: Props) {
  const [isAsking, setIsAsking] = useState(false);
  return (
    <div className={styles.notice} role="status">
      {kept.because === 'no-signal' && <WifiOff size={20} aria-hidden="true" />}
      <p>
        <strong>{REASONS[kept.because]}</strong> This is the forecast from{' '}
        {formatDayClock(kept.at, plan.origin_timezone)}.
      </p>
      {kept.because === 'under-way' && (
        <button
          type="button"
          disabled={isAsking}
          onClick={() => {
            setIsAsking(true);
            void onCheckAgain().finally(() => {
              setIsAsking(false);
            });
          }}
        >
          <RotateCw size={16} aria-hidden="true" />
          {isAsking ? 'Finding you…' : 'Check the rest from here'}
        </button>
      )}
    </div>
  );
}
