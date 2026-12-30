import { Link2, Moon, Sun } from 'lucide-react';
import { useRef, useState } from 'react';

import styles from './Header.module.css';
import { RulesDialog } from './routes/RulesDialog';
import { useView } from './state/view';

export function Header({ canShare }: { canShare: boolean }) {
  const theme = useView((view) => view.theme);
  const setTheme = useView((view) => view.setTheme);
  const rules = useRef<HTMLDialogElement>(null);
  const isDark = theme === 'dark';

  return (
    <header className={styles.header}>
      <svg className={styles.logo} viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="var(--sign)" />
        <rect x="2.5" y="2.5" width="27" height="27" rx="5" fill="none" stroke="#fff" />
        <path d="M11 24v-6.5a5 5 0 0 1 5-5h5M17.5 8l4.5 4.5-4.5 4.5" />
      </svg>
      <h1>Haulcast</h1>
      <div className={styles.actions}>
        <button type="button" onClick={() => rules.current?.showModal()}>
          Risk rules
        </button>
        {canShare && <ShareButton />}
        <button
          type="button"
          aria-label={isDark ? 'Switch to day colours' : 'Switch to night colours'}
          onClick={() => {
            setTheme(isDark ? 'light' : 'dark');
          }}
        >
          {isDark ? <Sun size={19} /> : <Moon size={19} />}
        </button>
      </div>
      <RulesDialog ref={rules} />
    </header>
  );
}

function ShareButton() {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const label = { idle: 'Copy link to this trip', copied: 'Link copied', failed: 'Copy failed' };

  const copy = () => {
    navigator.clipboard
      .writeText(location.href)
      .then(() => {
        setStatus('copied');
      })
      .catch(() => {
        setStatus('failed');
      })
      .finally(() => {
        setTimeout(() => {
          setStatus('idle');
        }, 2500);
      });
  };

  return (
    <button type="button" aria-label={label[status]} aria-live="polite" onClick={copy}>
      {status === 'idle' ? <Link2 size={19} /> : label[status]}
    </button>
  );
}
