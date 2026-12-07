import './lib/migrateStorage';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { initTheme } from './lib/theme';
import { initPalette } from './lib/palette';
import './index.css';

initTheme();
initPalette();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
