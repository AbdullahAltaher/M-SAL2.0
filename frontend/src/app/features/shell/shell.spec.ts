import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { environment } from '../../../environments/environment';
import { SupabaseAuth } from '../../core/auth/supabase-auth';
import { testMe } from '../../testing/test-me';
import { Shell } from './shell';

describe('Shell (the shared header)', () => {
  it('shows the open person\'s name, its menu (people, new, rename, delete), and the two tabs', async () => {
    await TestBed.configureTestingModule({
      imports: [Shell],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: SupabaseAuth, useValue: { signOut: async () => undefined } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(Shell);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${environment.apiUrl}/me`).flush(testMe(['SRV-000', 'SRV-001', 'SRV-002']));
    http.expectOne(`${environment.apiUrl}/budgets`).flush([
      { id: 'b1', name: 'الأساسي', monthLabel: 'نوفمبر 2026', sortOrder: 1, version: 0 },
      { id: 'b2', name: 'أمي', monthLabel: 'نوفمبر 2026', sortOrder: 2, version: 0 },
    ]);
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const who = el.querySelector<HTMLButtonElement>('.who')!;
    expect(who.textContent?.trim()).toBe('أمي');
    expect(el.querySelector('.who-menu')).toBeNull();

    who.click();
    fixture.detectChanges();
    const items = [...el.querySelectorAll<HTMLElement>('.who-menu .wm-item')];
    expect(items.map((i) => i.querySelector('.nm')?.textContent?.trim()))
      .toEqual(['الأساسي', 'أمي', 'شخص جديد', 'إعادة تسمية', 'حذف']);
    expect(items[1].getAttribute('aria-checked')).toBe('true');
    expect(who.getAttribute('aria-expanded')).toBe('true');

    // a tap outside closes it
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('.who-menu')).toBeNull();

    expect([...el.querySelectorAll('.tab')].map((t) => t.textContent?.trim())).toEqual(['الميزانية', 'المصاريف']);
  });

  it('slides the header away going down the page, and back going up or near the top (D-45)', async () => {
    await TestBed.configureTestingModule({
      imports: [Shell],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: SupabaseAuth, useValue: { signOut: async () => undefined } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(Shell);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${environment.apiUrl}/me`).flush(testMe(['SRV-000', 'SRV-001', 'SRV-002']));
    http.expectOne(`${environment.apiUrl}/budgets`).flush([{ id: 'b1', name: 'الأساسي', monthLabel: 'نوفمبر 2026', sortOrder: 1, version: 0 }]);
    await fixture.whenStable();
    const header = (fixture.nativeElement as HTMLElement).querySelector('header.top')!;
    const scrollTo = (y: number) => {
      Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
      window.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
    };
    try {
      scrollTo(300);
      expect(header.classList).toContain('away');
      scrollTo(305); // a finger resting: no change
      expect(header.classList).toContain('away');
      scrollTo(250);
      expect(header.classList).not.toContain('away');
      scrollTo(400);
      expect(header.classList).toContain('away');
      scrollTo(40);
      expect(header.classList).not.toContain('away');
    } finally {
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    }
  });
});
