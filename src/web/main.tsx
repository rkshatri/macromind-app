import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { setPendingOpen } from './api';
import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/nunito';
import '@fontsource/shantell-sans/500.css';
import '@fontsource/shantell-sans/600.css';
import './styles.css';
import './kitchen.css';

// Opened from a reminder notification: record it once (after the session starts) and clean the URL.
{
  const url = new URL(location.href);
  const src = url.searchParams.get('src');
  if (src === 'push') {
    setPendingOpen(src);
    url.searchParams.delete('src');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Service worker (web push reminders only). Registered in production and on localhost for testing.
if ('serviceWorker' in navigator && (import.meta.env.PROD || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((e) => console.warn('Service worker registration failed', e));
  });
}
