import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { FieldDialog, type FieldEntry } from './FieldDialog';

afterEach(cleanup);

function open(props: Partial<Parameters<typeof FieldDialog>[0]> = {}, locale: 'en' | 'de' = 'en') {
  const calls = {
    onSave: vi.fn<(entry: FieldEntry) => string | null>(() => null),
    onRemove: vi.fn<() => string | null>(() => null),
    onCancel: vi.fn(),
  };
  render(
    <I18nProvider locale={locale}>
      <FieldDialog
        name={null}
        taken={() => false}
        meaning={null}
        meaningTaken={() => false}
        proposedNumber={() => 1}
        {...calls}
        {...props}
      />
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
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onRemove).toHaveBeenCalledOnce();
    cleanup();

    open();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('saves the trimmed name on Enter and cancels on Escape', () => {
    const { input, onSave, onCancel } = open();
    type(input, '  Next steps ');
    press(input, 'Enter');
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ name: 'Next steps', meaning: null });
    press(input, 'Escape');
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('refuses an empty and a too long name with a message', () => {
    const { input, onSave } = open();
    press(input, 'Enter');
    expect(screen.getByRole('alert').textContent).toBe('Enter a name or choose a meaning.');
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
    expect(onSave).toHaveBeenCalledWith({ name: 'Goal', meaning: null });
  });

  it('says why nothing was written', () => {
    const { input } = open({
      name: 'Goal',
      onSave: () => 'This board is read-only.',
      onRemove: () => 'Somebody deleted it.',
    });
    press(input, 'Enter');
    expect(screen.getByRole('alert').textContent).toBe('This board is read-only.');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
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
    expect(screen.getByRole('button', { name: 'Entfernen' })).toBeTruthy();
  });

  const choose = (label: string, value: string) =>
    fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });
  const options = (label: string) =>
    [...screen.getByRole<HTMLSelectElement>('combobox', { name: label }).options].map(
      (option) => option.text,
    );
  const number = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Number' });

  it('asks for part and number only with a meaning, the parts depending on the kind', () => {
    open();
    expect(options('Meaning')).toEqual(['None', 'Action', 'Past action']);
    expect(screen.queryByRole('combobox', { name: 'Part' })).toBeNull();
    expect(screen.queryByRole('spinbutton')).toBeNull();

    choose('Meaning', 'action');
    expect(options('Part')).toEqual(['What', 'Who', 'By when', 'Success']);
    choose('Part', 'success');
    choose('Meaning', 'past-action');
    expect(options('Part')).toEqual(['What', 'Who', 'Status', 'Effect']);
    // The part the other kind does not have is not kept.
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Part' }).value).toBe('what');
  });

  it('proposes a number for the part until one is typed', () => {
    const { onSave } = open({ proposedNumber: (_kind, part) => (part === 'who' ? 4 : 2) });
    choose('Meaning', 'action');
    expect(number().value).toBe('2');
    choose('Part', 'who');
    expect(number().value).toBe('4');
    type(number(), '7');
    choose('Part', 'what');
    expect(number().value).toBe('7');

    press(number(), 'Enter');
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      name: null,
      meaning: { kind: 'action', part: 'what', number: 7 },
    });
  });

  it('saves name and meaning in one call, and refuses a broken number', () => {
    const { input, onSave } = open({ meaning: { kind: 'action', part: 'who', number: 3 } });
    expect(number().value).toBe('3');
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
    type(input, 'Owner');
    for (const broken of ['', '0', '101', '1.5']) {
      type(number(), broken);
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(screen.getByRole('alert').textContent).toBe('Enter a whole number from 1 to 100.');
    }
    expect(onSave).not.toHaveBeenCalled();

    type(number(), '100');
    press(input, 'Enter');
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      name: 'Owner',
      meaning: { kind: 'action', part: 'who', number: 100 },
    });
  });

  it('says that a meaning is taken and still saves it', () => {
    const { onSave } = open({ meaningTaken: (meant) => meant.number === 1 });
    choose('Meaning', 'action');
    expect(screen.getByRole('status').textContent).toContain('this meaning, part and number');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledOnce();
  });
});
