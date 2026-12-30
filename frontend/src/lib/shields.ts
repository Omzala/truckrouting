/** Outlines of US highway signs, drawn on a 60 by 60 square. Used in the page and on the map. */

export type ShieldKind = 'interstate' | 'us' | 'state';

export interface Highway {
  kind: ShieldKind;
  number: string;
}

export const SHIELD_PATHS: Record<ShieldKind, string> = {
  interstate:
    'M10 3C16 6.5 23 6.5 30 2.5C37 6.5 44 6.5 50 3C55 9 57.5 15 57.5 22.5C57.5 39 45 51 30 57.5C15 51 2.5 39 2.5 22.5C2.5 15 5 9 10 3Z',
  us: 'M12.5 3C18 7 24.5 7 30 3C35.5 7 42 7 47.5 3L57 13C53 19 53.5 25.5 56 31C59 43 48 50 30 57.5C12 50 1 43 4 31C6.5 25.5 7 19 3 13Z',
  state: 'M30 4C46 4 56 15 56 30C56 45 46 56 30 56C14 56 4 45 4 30C4 15 14 4 30 4Z',
};

/** The red band across the top of an interstate sign ends here. */
export const INTERSTATE_BAND = 17;

/** "I-80" becomes an interstate sign with the number 80. */
export function parseHighway(name: string): Highway {
  const [prefix = '', number = name] = name.split('-');
  if (prefix === 'I') return { kind: 'interstate', number };
  return { kind: prefix === 'US' ? 'us' : 'state', number };
}
