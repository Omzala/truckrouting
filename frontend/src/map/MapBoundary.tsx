import { Component, type ReactNode } from 'react';

import styles from './MapBoundary.module.css';

/** Keeps routes and checkpoints usable when the map cannot start, e.g. without WebGL. */
export class MapBoundary extends Component<{ children: ReactNode }, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  override render() {
    if (!this.state.hasFailed) return this.props.children;
    return (
      <p className={styles.message}>
        The map couldn’t start. It needs WebGL 2, which this browser may have turned off. Routes,
        checkpoints and risk levels still work.
      </p>
    );
  }
}
