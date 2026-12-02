import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Analytics from './Analytics';
import api from '../services/api';

vi.mock('../services/api', () => ({ default: { get: vi.fn() }, API: '/api' }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'dark' }) }));
vi.mock('../components/ui/AnimatedNumber', () => ({ default: ({ value }) => value }));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.clearAllMocks();
});

function renderState(snapshot) {
  api.get.mockImplementation(async (path) => ({ data: path === '/analytics/state-extraction' ? snapshot : {} }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><Analytics /></QueryClientProvider>);
}

it('shows every mapped state and keeps the global counts when filtering', async () => {
  const codes = 'AL AK AZ AR CA CO CT DE FL GA HI DC'.split(' ');
  sessionStorage.setItem('an_selectedStates', JSON.stringify(['ON']));
  renderState({
    total_recruiters: 15, known_state_count: 12, explicit_state_count: 2, inferred_state_count: 6,
    unprovenanced_state_count: 4, unknown_state_count: 3,
    state_distribution: codes.map((state) => ({ state, count: 1 })),
  });
  const card = (name) => screen.getByText(name).closest('.sylva-metric');
  await screen.findByText('Known US State');
  expect(card('Known US State')).toHaveTextContent('12');
  expect(card('Unknown / Non-US State')).toHaveTextContent('3');
  const chart = screen.getByRole('heading', { name: 'State-wise Recruiters Distribution' }).closest('section');
  expect(within(chart).getAllByRole('button')).toHaveLength(12);
  expect(within(chart).queryByRole('button', { name: 'ON' })).toBeNull();
  fireEvent.click(within(chart).getByRole('button', { name: 'DC' }));
  expect(within(chart).getByText('1 of 12 mapped recruiters')).toBeInTheDocument();
  expect(card('Known US State')).toHaveTextContent('12');
  fireEvent.click(within(chart).getByRole('button', { name: 'Clear Selection' }));
  expect(within(chart).queryByText('1 of 12 mapped recruiters')).toBeNull();
});

it('shows unavailable counts when the local source cannot be read', async () => {
  renderState({ data_source: 'unavailable', state_distribution: null });
  expect(await screen.findByText('Recruiter state data is unavailable.')).toBeInTheDocument();
  expect(screen.queryByText('Known US State')).toBeNull();
});
