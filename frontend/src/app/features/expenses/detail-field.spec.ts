import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { searchKey } from '../../core/util/text';
import { DetailField, detailsOf } from './detail-field';

@Component({
  imports: [DetailField],
  template: `<app-detail-field [(value)]="value" [options]="options()" />`,
})
class Host {
  value = signal('');
  options = signal<string[]>([]);
}

describe('The detail under a description (D-60)', () => {
  function render(value = '', options: string[] = []) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.value.set(value);
    fixture.componentInstance.options.set(options);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const tap = (selector: string) => {
      el.querySelector<HTMLButtonElement>(selector)!.click();
      fixture.detectChanges();
    };
    return { fixture, el, tap, host: fixture.componentInstance };
  }

  it('compares text as the server does', () => {
    expect(searchKey(' قَهْوَة ')).toBe(searchKey('قهوه'));
    expect(searchKey('إدارة ١٢ Apple')).toBe('اداره 12 apple');
  });

  it('offers what was written under the same description only', () => {
    const all = [{ name: 'فواتير Apple', details: ['Insta Plus'] }];
    expect(detailsOf(all, 'فواتير apple ')).toEqual(['Insta Plus']);
    expect(detailsOf(all, 'كهرباء')).toEqual([]);
    expect(detailsOf(all, '')).toEqual([]);
  });

  it('is a button until wanted, then a box whose picks fill it', () => {
    const { el, tap, host } = render('', ['Insta Plus', 'Snap Plus']);
    expect(el.querySelector('input')).toBeNull();
    tap('.df-add');
    tap('.g-fchip');
    expect(host.value()).toBe('Insta Plus');
    expect(el.querySelector('input')!.value).toBe('Insta Plus');
    tap('.df-x');
    expect(host.value()).toBe('');
    expect(el.querySelector('.df-add')).not.toBeNull();
  });

  it('opens with a detail already there, and stays open while it is rubbed out', () => {
    const { el, fixture, host } = render('iCloud');
    const input = el.querySelector('input')!;
    input.value = '';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(host.value()).toBe('');
    expect(el.querySelector('input')).not.toBeNull();
  });
});
