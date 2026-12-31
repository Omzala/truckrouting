import { useEffect, useState } from 'react';

import { placeOnRoute, type Journey } from '../lib/journey';
import { clock } from '../timeline/clock';

/** Further from the road than this, and the driver is not on this route. */
const ON_ROUTE_MILES = 5;

export type DriverPosition =
  | { state: 'off' | 'waiting' | 'refused' }
  | { state: 'on-route'; behindSeconds: number }
  | { state: 'away'; miles: number };

/**
 * Follows the driver along the route. Their position moves the clock, and everything else follows
 * from it. It is worked out here, in the browser, and never sent anywhere.
 */
export function useDriverPosition(isOn: boolean, journey: Journey): DriverPosition {
  const [position, setPosition] = useState<DriverPosition>({ state: 'waiting' });

  useEffect(() => {
    if (!isOn) return;
    clock.pause();
    const departure = Date.parse(journey.route.checkpoints[0]?.eta ?? '');
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const place = placeOnRoute(journey, [coords.longitude, coords.latitude]);
        if (place.milesAway > ON_ROUTE_MILES) {
          setPosition({ state: 'away', miles: place.milesAway });
          return;
        }
        clock.set(place.seconds / 3600);
        const planned = departure + place.seconds * 1000;
        setPosition({ state: 'on-route', behindSeconds: (Date.now() - planned) / 1000 });
      },
      () => {
        setPosition({ state: 'refused' });
      },
      { enableHighAccuracy: true, maximumAge: 5_000 },
    );
    return () => {
      navigator.geolocation.clearWatch(watch);
      setPosition({ state: 'waiting' });
    };
  }, [isOn, journey]);

  return isOn ? position : { state: 'off' };
}
