import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/courier-prime/400.css';
import '@fontsource/courier-prime/700.css';
import './styles.css';
import { App } from './App';

// iOS Home Screen web apps currently have a WebKit bug (bugs.webkit.org/show_bug.cgi?id=301994):
// the page is shorter than the screen and a frosted band covers the top. When we detect it,
// tag the page so the gear and search sit below the blur.
function checkIosBand() {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches;
  const portrait = matchMedia('(orientation: portrait)').matches;
  const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  document.documentElement.classList.toggle('ios-band', !!standalone && full - innerHeight > 30);
}
checkIosBand();
addEventListener('resize', checkIosBand);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
