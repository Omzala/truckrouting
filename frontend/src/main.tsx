import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { ApiError } from './api/client';
import { App } from './App';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';

// The library takes a connection for granted. Opened in a dead zone, it would miss the end of it.
onlineManager.setOnline(navigator.onLine);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      // Without a signal, ask anyway: the answer is then what was kept from last time. Ask again as
      // soon as there is one.
      networkMode: 'always',
      refetchOnReconnect: true,
      // Retry only when the connection dropped. The server already retries its own sources.
      retry: (failures, error) =>
        failures < 2 && navigator.onLine && error instanceof ApiError && error.code === 'offline',
    },
  },
});

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root');
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
