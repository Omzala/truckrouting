/** Reads the briefing aloud, for a driver who is getting ready to leave. */

import type { RoadEvent } from './briefing';

/** Written units as they are spoken. Longer ones first, so that "in/hr" is not read as "in". */
const SPOKEN: [RegExp, string][] = [
  [/(\d) in\/hr/g, '$1 inches an hour'],
  [/(\d) mph/g, '$1 mile an hour'],
  [/(\d)°F/g, '$1 degrees'],
  [/\b1 h\b/g, '1 hour'],
  [/(\d) h\b/g, '$1 hours'],
  [/(\d) (m|min)\b/g, '$1 minutes'],
  [/\bNWS\b/g, 'National Weather Service,'],
  [/\bNear\b/g, 'near'],
];

export function toSpeech({ time, title, detail }: RoadEvent): string {
  const text = SPOKEN.reduce(
    (spoken, [written, said]) => spoken.replace(written, said),
    `${title}. ${detail}`,
  );
  return `${time}. ${text}`;
}

export const canSpeak = () => 'speechSynthesis' in window;

/** Speaks one event after another. Returns a function that stops it. */
export function narrate(
  events: RoadEvent[],
  onEvent: (event: RoadEvent) => void,
  onEnd: () => void,
): () => void {
  let isStopped = false;
  speechSynthesis.cancel();
  const speakFrom = (index: number) => {
    const event = events[index];
    if (isStopped) return;
    if (!event) {
      onEnd();
      return;
    }
    // One at a time, because browsers cut off a voice that speaks for too long without a pause.
    const utterance = new SpeechSynthesisUtterance(toSpeech(event));
    utterance.lang = 'en-US';
    utterance.onstart = () => {
      onEvent(event);
    };
    utterance.onend = () => {
      speakFrom(index + 1);
    };
    utterance.onerror = () => {
      if (!isStopped) onEnd();
    };
    speechSynthesis.speak(utterance);
  };
  speakFrom(0);
  return () => {
    isStopped = true;
    speechSynthesis.cancel();
  };
}
