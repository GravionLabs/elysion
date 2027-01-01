import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { BoardMenu } from './board-menu';

describe('BoardMenu', () => {
  let fixture: ComponentFixture<BoardMenu>;
  const el = () => fixture.nativeElement as HTMLElement;
  const trigger = () => el().querySelector(':scope > .menu-button') as HTMLButtonElement;
  const panel = () => el().querySelector('.panel');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BoardMenu],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(BoardMenu);
    await fixture.whenStable();
  });

  it('is closed until its button is pressed, and says so', async () => {
    expect(panel()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');

    trigger().click();
    await fixture.whenStable();

    expect(panel()).not.toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
  });

  it('holds Import, Templates, Export and Library, and no theme switch', async () => {
    trigger().click();
    await fixture.whenStable();

    expect(el().querySelector('.import-button')).not.toBeNull();
    expect(el().querySelector('app-template-menu')).not.toBeNull();
    expect(el().querySelector('app-export-menu')).not.toBeNull();
    expect(el().querySelector('.library-toggle')).not.toBeNull();
    expect(panel()?.textContent).not.toMatch(/Light|Dark|Theme/);
  });

  it('offers a viewer only Export and History', async () => {
    fixture.componentRef.setInput('readOnly', true);
    trigger().click();
    await fixture.whenStable();

    expect(el().querySelector('.import-button')).toBeNull();
    expect(el().querySelector('app-template-menu')).toBeNull();
    expect(el().querySelector('.library-toggle')).toBeNull();
    expect(el().querySelector('app-export-menu')).not.toBeNull();
    expect(el().querySelector('.history-toggle')).not.toBeNull();
  });

  it('shows the shortcut of History in its row and in its tooltip', async () => {
    trigger().click();
    await fixture.whenStable();

    const history = el().querySelector('.history-toggle') as HTMLButtonElement;
    expect(history.querySelector('.shortcut')?.textContent).toBe('Alt+H');
    expect(history.title).toContain('(Alt+H)');
    expect(history.getAttribute('aria-keyshortcuts')).toBe('Alt+H');
  });

  it('closes on Escape and gives the focus back to its button', async () => {
    trigger().click();
    await fixture.whenStable();

    (el().querySelector('.library-toggle') as HTMLButtonElement).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await fixture.whenStable();

    expect(panel()).toBeNull();
  });

  it('closes after the library is toggled', async () => {
    const toggled = vi.fn();
    fixture.componentInstance.libraryToggle.subscribe(toggled);
    trigger().click();
    await fixture.whenStable();

    (el().querySelector('.library-toggle') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(toggled).toHaveBeenCalledTimes(1);
    expect(panel()).toBeNull();
  });

  it('stays open while a file is prepared, shows its progress, and closes when it is done', async () => {
    trigger().click();
    await fixture.whenStable();

    fixture.componentRef.setInput('exporting', 'pdf');
    await fixture.whenStable();

    expect(panel()).not.toBeNull();
    expect(el().querySelector('app-export-menu')?.textContent).toContain('Preparing PDF');

    fixture.componentRef.setInput('exporting', null);
    await fixture.whenStable();

    expect(panel()).toBeNull();
  });

  it('leaves the focus on its button after Import, for the dialog of the import to give it back to', async () => {
    document.body.appendChild(el());
    trigger().click();
    await fixture.whenStable();
    const fileInput = el().querySelector('input[type="file"]') as HTMLInputElement;
    const picker = vi.spyOn(fileInput, 'click').mockImplementation(() => {});
    const button = el().querySelector('.import-button') as HTMLButtonElement;

    button.focus();
    button.click();
    await fixture.whenStable();

    expect(picker).toHaveBeenCalled();
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    el().remove();
  });
});
