import 'react';

declare module 'react' {
  interface CSSProperties {
    /** Custom properties, for passing a value to a stylesheet. */
    [name: `--${string}`]: string | number;
  }
}
