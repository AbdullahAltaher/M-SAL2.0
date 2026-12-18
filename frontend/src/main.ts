import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { isStandalone } from './app/core/pwa/device';

/**
 * The animated start in index.html fades out once Angular is up. In the installed app it plays
 * to the end (about 1.6s from launch, then a 0.45s fade: it was 2.9s and 0.9s, D-45); in a
 * browser tab, or with "reduce motion", it waits for nothing.
 */
function hideBoot(): void {
  const boot = document.getElementById('boot');
  if (!boot) return;
  const reduced = matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const minimum = isStandalone() && !reduced ? 1600 : 0;
  setTimeout(() => {
    boot.classList.add('out');
    setTimeout(() => boot.remove(), 500);
  }, Math.max(0, minimum - performance.now()));
}

/**
 * Safari on the iPhone shows a press (:active, the buttons' small shrink) only on a page that
 * listens to touches. An empty, passive listener costs nothing and blocks no scroll (D-44).
 */
document.addEventListener('touchstart', () => undefined, { passive: true });

bootstrapApplication(App, appConfig)
  .then(hideBoot)
  .catch((err) => {
    console.error(err);
    hideBoot();
  });
