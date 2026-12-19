import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import changelog from '../../../changelog.json';
import { isNewer } from '../../core/pwa/app-update';
import { Sheets } from '../../shared/sheet/sheets';

/** What changed since the version the user last saw (DESIGN.md D-51), opened from "تم التحديث". */
@Component({
  selector: 'app-whats-new-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="st-grp" dir="rtl">
      @for (v of versions(); track v.version) {
        <div class="av-ver">
          <p class="av-t">الإصدار <bdi dir="ltr">{{ v.version }}</bdi></p>
          <ul class="av-notes">
            @for (n of v.notes; track n) { <li>{{ n }}</li> }
          </ul>
        </div>
      }
    </div>
    <button class="g-btn primary ps-go" type="button" (click)="sheets.close()">تمام</button>
  `,
})
export class WhatsNewSheet {
  protected readonly sheets = inject(Sheets);
  /** The version seen before; '' when it was not kept (before 1.8.1): the newest alone */
  readonly since = input('');
  protected readonly versions = computed(() => {
    const list = this.since() ? changelog.filter((v) => isNewer(v.version, this.since())) : [];
    return list.length ? list : changelog.slice(0, 1);
  });
}
