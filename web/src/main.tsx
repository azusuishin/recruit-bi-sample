import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { setSiteFavicon } from './favicon';
import './styles.css';

setSiteFavicon();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
