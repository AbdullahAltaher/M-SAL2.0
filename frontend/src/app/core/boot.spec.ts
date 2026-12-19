import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { Boot, PreloadAfterBoot, hideBoot } from './boot';

describe('The start screen (D-45, D-50)', () => {
  it('holds the other screens until it has gone, then removes itself and shows the app', async () => {
    document.documentElement.classList.add('x-boot');
    const boot = document.createElement('div');
    boot.id = 'boot';
    document.body.appendChild(boot);
    let gone = false;
    void TestBed.inject(Boot).gone.then(() => (gone = true));
    const load = vi.fn(() => of('screen'));
    TestBed.inject(PreloadAfterBoot).preload({}, load).subscribe();
    await new Promise((r) => setTimeout(r));
    expect(load).not.toHaveBeenCalled();

    vi.useFakeTimers();
    hideBoot();
    await vi.advanceTimersByTimeAsync(10);
    // in a browser tab it waits for nothing: the app is shown and the start screen is fading
    expect(document.documentElement.classList).not.toContain('x-boot');
    expect(boot.classList).toContain('out');
    expect(gone).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    await new Promise((r) => setTimeout(r));
    expect(boot.isConnected).toBe(false);
    expect(gone).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
