import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { FieldDialog } from './FieldDialog';

afterEach(cleanup);

function open(props: Partial<Parameters<typeof FieldDialog>[0]> = {}, locale: 'en' | 'de' = 'en') {
  const calls = {
    onSave: vi.fn<(name: string) => string | null>(() => null),
    onRemove: vi.fn<() => string | null>(() => null),
    onCancel: vi.fn(),
  };
  render(
    <I18nProvider locale={locale}>
      <FieldDialog name={null} taken={() => false} {...calls} {...props} />
    </I18nProvider>,
  );
  return { ...calls, input: screen.getByRole<HTMLInputElement>('textbox') };
}
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const press = (target: Element, key: string) => fireEvent.keyDown(target, { key });

describe('FieldDialog', () => {
  it('shows the name, has the focus in the field and offers to remove only a name', () => {
    const { input, onRemove } = open({ name: 'Goal' });
    expect(input.value).toBe('Goal');
    expect(document.activeElement).toBe(input);
    fireEvent.click(screen.getByRole('button', { name: 'Remove name' }));
    expect(onRemove).toHaveBeenCalledOnce();
    cleanup();

    open();
    expect(screen.queryByRole('button', { name: 'Remove name' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('saves the trimmed name on Enter and cancels on Escape', () => {
    const { input, onSave, onCancel } = open();
    type(input, '  Next steps ');
    press(input, 'Enter');
    expect(onSave).toHaveBeenCalledExactlyOnceWith('Next steps');
    press(input, 'Escape');
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('refuses an empty and a too long name with a message', () => {
    const { input, onSave } = open();
    press(input, 'Enter');
    expect(screen.getByRole('alert').textContent).toBe('Enter a name.');
    expect(input.getAttribute('aria-invalid')).toBe('true');

    type(input, 'a'.repeat(121));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toBe('A name has at most 120 characters.');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('says that a name is taken and still saves it', () => {
    const { input, onSave } = open({ taken: (name) => name === 'Goal' });
    type(input, 'Goal');
    expect(screen.getByRole('status').textContent).toContain('has this name');
    press(input, 'Enter');
    expect(onSave).toHaveBeenCalledWith('Goal');
  });

  it('says why nothing was written', () => {
    const { input } = open({
      name: 'Goal',
      onSave: () => 'This board is read-only.',
      onRemove: () => 'Somebody deleted it.',
    });
    press(input, 'Enter');
    expect(screen.getByRole('alert').textContent).toBe('This board is read-only.');
    fireEvent.click(screen.getByRole('button', { name: 'Remove name' }));
    expect(screen.getByRole('alert').textContent).toBe('Somebody deleted it.');
  });

  it('keeps Tab inside, and every key away from the board', () => {
    const board = vi.fn();
    document.addEventListener('keydown', board);
    const { input } = open();
    press(input, 'n');
    press(document.body, 'Delete');
    const last = screen.getByRole('button', { name: 'Save' });
    last.focus();
    press(last, 'Tab');
    expect(document.activeElement).toBe(input);
    expect(board).not.toHaveBeenCalled();
    document.removeEventListener('keydown', board);
  });

  it('speaks German', () => {
    open({ name: 'Ziel' }, 'de');
    expect(screen.getByRole('dialog', { name: 'Feldname' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Namen entfernen' })).toBeTruthy();
  });
});
