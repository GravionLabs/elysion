import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { OutdatedBar } from './outdated-bar';

describe('OutdatedBar', () => {
  let fixture: ComponentFixture<OutdatedBar>;
  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().querySelector('.outdated-text')?.textContent?.replace(/\s+/g, ' ').trim();
  const buttons = () => [...el().querySelectorAll('button')];
  const labels = () => buttons().map((button) => button.textContent?.trim());

  const set = async (inputs: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [OutdatedBar] }).compileComponents();
    fixture = TestBed.createComponent(OutdatedBar);
    await fixture.whenStable();
  });

  it('is an empty polite live region while the tab is not too old, so that what appears in it is announced', async () => {
    await set({ pending: 2 });

    const region = el().querySelector('[role="status"]') as HTMLElement;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent?.trim()).toBe('');
  });

  it('asks for a reload and says nothing of changes when none are pending', async () => {
    await set({ outdated: true });

    expect(text()).toBe('Elysion was updated. Reload the page to go on working.');
    expect(labels()).toEqual(['Reload']);
  });

  it('says that pending changes are saved on this device and sent after the reload', async () => {
    await set({ outdated: true, pending: 2, stored: true });

    expect(text()).toContain('Your changes are saved on this device and sent after the reload.');
    expect(labels()).toEqual(['Reload']);
  });

  it('says that changes that are not stored are lost with the reload, and offers a copy', async () => {
    await set({ outdated: true, pending: 1, stored: false });

    expect(text()).toContain('are lost with the reload');
    expect(text()).not.toContain('sent after the reload');
    expect(labels()).toEqual(['Download a copy', 'Reload']);
  });

  it('tells the page which button was pressed', async () => {
    const pressed: string[] = [];
    fixture.componentInstance.reload.subscribe(() => pressed.push('reload'));
    fixture.componentInstance.downloadCopy.subscribe(() => pressed.push('copy'));
    await set({ outdated: true, pending: 1 });

    for (const button of buttons()) button.click();

    expect(pressed).toEqual(['copy', 'reload']);
  });
});
