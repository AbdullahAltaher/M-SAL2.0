import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { hideBoot } from './app/core/boot';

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
