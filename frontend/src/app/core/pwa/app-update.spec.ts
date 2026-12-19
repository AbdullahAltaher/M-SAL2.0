import { TestBed } from '@angular/core/testing';
import { SwUpdate } from '@angular/service-worker';
import { Subject } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AppUpdate, isNewer } from './app-update';

const NEXT = '99.0.0';

describe('isNewer', () => {
  it('compares numbers, not letters', () => {
    expect(isNewer('1.10.0', '1.9.9')).toBe(true);
    expect(isNewer('1.8.1', '1.8.1')).toBe(false);
    expect(isNewer('1.8.0', '1.8.1')).toBe(false);
  });
});

describe('Updates the user can see (DESIGN.md D-51)', () => {
  let deployed: string | null;
  let found: (yes: boolean) => void;
  let asked: number;
  const events = new Subject<{ type: string }>();
  const settle = () => new Promise((r) => setTimeout(r, 5));

  beforeEach(() => {
    asked = 0;
    deployed = environment.version;
    localStorage.clear();
    vi.stubGlobal('fetch', async () => {
      if (deployed === null) throw new TypeError('offline');
      return new Response(JSON.stringify({ version: deployed }));
    });
    TestBed.configureTestingModule({
      providers: [{
        provide: SwUpdate,
        useValue: { isEnabled: true, versionUpdates: events, activateUpdate: async () => true, checkForUpdate: () => {
          asked++;
          return new Promise<boolean>((r) => (found = r));
        } },
      }],
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('says this is the latest, without troubling the worker', async () => {
    const u = TestBed.inject(AppUpdate);
    expect(u.state().at).toBe('checking');
    await settle();
    expect(u.state().at).toBe('latest');
    expect(asked).toBe(0);
  });

  it('says there is one at once at opening, then that it is ready when the worker has it', async () => {
    deployed = NEXT;
    const u = TestBed.inject(AppUpdate);
    await settle();
    expect(u.state()).toEqual({ at: 'loading', version: NEXT });
    // asking again meanwhile changes nothing
    await u.check();
    expect(u.state().at).toBe('loading');
    expect(asked).toBe(1);
    found(true);
    await settle();
    expect(u.state()).toEqual({ at: 'ready', version: NEXT });
  });

  it('is ready too when the worker fetched it by itself', async () => {
    const u = TestBed.inject(AppUpdate);
    await settle();
    deployed = NEXT;
    events.next({ type: 'VERSION_READY' });
    await settle();
    expect(u.state()).toEqual({ at: 'ready', version: NEXT });
    expect(asked).toBe(0);
  });

  it('without a connection it does not know, and keeps an update already found', async () => {
    deployed = null;
    const u = TestBed.inject(AppUpdate);
    await settle();
    expect(u.state().at).toBe('unknown');
    deployed = NEXT;
    await u.check();
    deployed = null;
    await u.check();
    expect(u.state().at).toBe('loading');
  });

  it('never offers an older, cached answer', async () => {
    deployed = '0.1.0';
    const u = TestBed.inject(AppUpdate);
    await settle();
    expect(u.state().at).toBe('latest');
  });

  it('tells once after an update, also from a version that did not keep its number, and never on a new device', () => {
    const open = () => {
      TestBed.resetTestingModule();
      return TestBed.inject(AppUpdate);
    };
    expect(open().updated()).toBeNull();

    localStorage.setItem('msal2.version', '1.0.0');
    const u = open();
    expect(u.updated()).toBe('1.0.0');
    // closed before it was shown: again next time
    expect(open().updated()).toBe('1.0.0');
    u.seen();
    expect(open().updated()).toBeNull();

    localStorage.clear();
    localStorage.setItem('msal2.tab', 'expenses');
    expect(open().updated()).toBe('');
  });
});
