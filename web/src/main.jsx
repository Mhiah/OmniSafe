// Entry point. Fonts and icon styles are served from the site itself.
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '@fortawesome/fontawesome-svg-core/styles.css';
import { config } from '@fortawesome/fontawesome-svg-core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.jsx';
import { createKeyStore, wipeOnLeave } from './keys.js';

config.autoAddCss = false; // the styles above are bundled; no runtime <style> injection

const keyStore = createKeyStore(); // the page's only place for keys
wipeOnLeave(keyStore, window);

createRoot(document.getElementById('root')).render(<StrictMode><App keyStore={keyStore} /></StrictMode>);
