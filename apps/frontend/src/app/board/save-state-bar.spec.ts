import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { SaveStateBar, type SaveStateNotice } from './save-state-bar';

describe('SaveStateBar', () => {
  let fixture: ComponentFixture<SaveStateBar>;
  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent?.replace(/\s+/g, ' ').trim() ?? '';

  const show = async (state: SaveStateNotice) => {
    fixture.componentRef.setInput('state', state);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [SaveStateBar] }).compileComponents();
    fixture = TestBed.createComponent(SaveStateBar);
    await fixture.whenStable();
  });

  it('is an empty polite live region while there is nothing to say', () => {
    const region = el().querySelector('[role="status"]') as HTMLElement;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(text()).toBe('');
  });

  it('says in the live region that changes are not stored, then that they are stored again', async () => {
    const region = el().querySelector('[role="status"]') as HTMLElement;

    await show('failing');
    expect(region.textContent).toContain('not being stored at the moment');

    await show('restored');
    expect(region.textContent).toContain('stored again');
    expect(region.textContent).not.toContain('not being stored');

    await show(null);
    expect(text()).toBe('');
  });
});
