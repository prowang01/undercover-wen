import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import { EVENT_TITLE } from './theme';

if (EVENT_TITLE) document.title = `Undercover Wen · ${EVENT_TITLE}`;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
