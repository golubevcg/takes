import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/base.css';
import './styles/script.css';
import './notes/notes.css';
import './shell/shell.css';
import './sidebar/sidebar.css';
import './start/start.css';
import './history/history.css';
import './timeline/timeline.css';
import { App } from './app/App';
import { startSession } from './app/launch';
import { markWindowControls } from './shell/platform';
import { installZoom } from './shell/useZoom';
import { applyTheme, initialTheme } from './theme/useTheme';

// Set the theme and platform markers before the first render to avoid a flash.
applyTheme(initialTheme());
markWindowControls();
installZoom();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

// The last script reopens (or a new one starts) before the first render.
startSession().then(
  (launch) => {
    createRoot(root).render(
      <StrictMode>
        <App launch={launch} />
      </StrictMode>,
    );
  },
  (error: unknown) => {
    root.textContent = `Takes couldn't start: ${error instanceof Error ? error.message : String(error)}`;
  },
);
