import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Place } from '../api/types';
import { TripForm } from './TripForm';
import { emptyDraft, type TripRequest } from './tripRequest';

const PLACES: Place[] = [
  {
    label: 'Dallas, TX',
    detail: 'Dallas County',
    lat: 32.78,
    lon: -96.8,
    timezone: 'America/Chicago',
  },
  {
    label: 'Dallas, GA',
    detail: 'Paulding County',
    lat: 33.92,
    lon: -84.84,
    timezone: 'America/New_York',
  },
];

const answer = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.includes('/places/')
        ? answer({ places: PLACES })
        : answer({
            thresholds: { wind_mph: [{ level: 'severe', starts_at: 45, inclusive: true }] },
            load_rules: [{ above_lb: 30_000, wind_level: 'severe', becomes: 'no_travel' }],
          }),
    ),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

function renderForm() {
  const onSubmit = vi.fn<(trip: TripRequest) => void>();
  function Harness() {
    const [draft, setDraft] = useState(emptyDraft);
    return (
      <TripForm
        draft={draft}
        onChange={(change) => {
          setDraft((current) => ({ ...current, ...change }));
        }}
        onSubmit={onSubmit}
        serverErrors={{}}
        isPlanning={false}
        submitLabel="Plan trip"
        status={null}
      />
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness />
    </QueryClientProvider>,
  );
  return onSubmit;
}

test('a place can be found and chosen with the keyboard alone', async () => {
  const user = userEvent.setup();
  renderForm();
  const from = screen.getByRole('combobox', { name: 'From' });
  await user.type(from, 'dallas');
  expect(await screen.findAllByRole('option')).toHaveLength(2);
  await user.keyboard('{ArrowDown}{Enter}');
  expect(from).toHaveValue('Dallas, GA');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(screen.getByText(/Local time in Dallas, GA/)).toBeInTheDocument();
});

test('typing a name and moving on picks the first suggestion', async () => {
  const user = userEvent.setup();
  renderForm();
  const to = screen.getByRole('combobox', { name: 'To' });
  await user.type(to, 'dallas');
  await screen.findAllByRole('option');
  await user.tab();
  expect(to).toHaveValue('Dallas, TX');
});

test.each(['{Tab}', '{Enter}'])(
  'typing faster than the suggestions, then %s, works too',
  async (key) => {
    const user = userEvent.setup();
    const onSubmit = renderForm();
    const from = screen.getByRole('combobox', { name: 'From' });
    await user.type(from, `dallas${key}`);
    await waitFor(() => {
      expect(from).toHaveValue('Dallas, TX');
    });
    expect(onSubmit).not.toHaveBeenCalled();
  },
);

test('leaves as soon as possible by the clock where the trip starts, until a time is picked', async () => {
  // The tests run on UTC. Texas is six hours behind that, and Georgia five.
  vi.useFakeTimers({ now: new Date('2026-12-30T18:05:00Z'), toFake: ['Date'] });
  const user = userEvent.setup();
  const onSubmit = renderForm();
  const from = screen.getByRole('combobox', { name: 'From' });
  const departure = screen.getByLabelText('Departure');
  const choose = async (place: RegExp) => {
    await user.clear(from);
    await user.type(from, 'dallas');
    await user.click(await screen.findByRole('option', { name: place }));
  };
  await choose(/Dallas, TX/);
  expect(departure).toHaveValue('2026-12-30T12:15');
  await choose(/Dallas, GA/);
  expect(departure).toHaveValue('2026-12-30T13:15');

  fireEvent.change(departure, { target: { value: '2026-12-31T06:00' } });
  await choose(/Dallas, TX/);
  expect(departure).toHaveValue('2026-12-31T06:00');

  await user.click(screen.getByRole('button', { name: 'Now' }));
  await user.type(screen.getByRole('combobox', { name: 'To' }), 'dallas');
  await user.click(screen.getByRole('button', { name: 'Plan trip' }));
  await waitFor(() => {
    expect(onSubmit).toHaveBeenCalledOnce();
  });
  expect(onSubmit.mock.calls[0]?.[0].departure).toBe('2026-12-30T12:15');
});

test('planning before the places are found waits for them', async () => {
  const user = userEvent.setup();
  const onSubmit = renderForm();
  await user.type(screen.getByRole('combobox', { name: 'From' }), 'dallas');
  await user.type(screen.getByRole('combobox', { name: 'To' }), 'dallas');
  await user.click(screen.getByRole('button', { name: 'Plan trip' }));
  await waitFor(() => {
    expect(onSubmit).toHaveBeenCalledOnce();
  });
  const trip = onSubmit.mock.calls[0]?.[0];
  expect([trip?.origin.label, trip?.destination.label]).toEqual(['Dallas, TX', 'Dallas, TX']);
});

test('says what is missing instead of submitting', async () => {
  const user = userEvent.setup();
  const onSubmit = renderForm();
  await user.click(screen.getByRole('button', { name: 'Plan trip' }));
  expect(await screen.findByText('Pick a starting place from the list.')).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'To' })).toBeInvalid();
  expect(onSubmit).not.toHaveBeenCalled();
});

test('explains what the load does to the wind limits', async () => {
  const user = userEvent.setup();
  renderForm();
  expect(await screen.findByText('Over 30,000 lb: wind of 45 mph is No travel.')).toBeVisible();
  const weight = screen.getByRole('spinbutton', { name: 'Load weight' });
  await user.clear(weight);
  await user.type(weight, '20000');
  await waitFor(() => {
    expect(screen.getByText('No extra wind limits at this weight.')).toBeVisible();
  });
});
