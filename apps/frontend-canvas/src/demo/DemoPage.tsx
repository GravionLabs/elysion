/** The header with what the page keeps: theme and language, both also given to the canvas. */
import { useLayoutEffect, useState } from 'react';
import type { Locale } from '../i18n';
import type { CanvasTheme } from '../useResolvedTheme';
import type { DemoCanvas } from './canvas';
import { DemoHeader } from './DemoHeader';
import { DemoNotice } from './DemoNotice';
import { STRINGS } from './strings';
import type { DemoStorage } from './voting-api';

export const THEME_STORAGE_KEY = 'elysion-demo:theme';
export const LOCALE_STORAGE_KEY = 'elysion-demo:locale';

export interface DemoPageProps {
  canvas: DemoCanvas & Element;
  initialTheme: CanvasTheme;
  initialLocale: Locale;
  storage: DemoStorage | null;
  store: (key: string, value: string) => void;
  onReset: () => void;
}

export function DemoPage({
  canvas,
  initialTheme,
  initialLocale,
  storage,
  store,
  onReset,
}: DemoPageProps) {
  const [theme, setTheme] = useState(initialTheme);
  const [locale, setLocale] = useState(initialLocale);

  useLayoutEffect(() => {
    canvas.setAttribute('theme', theme);
    document.documentElement.dataset['theme'] = theme;
  }, [canvas, theme]);
  useLayoutEffect(() => {
    canvas.setAttribute('locale', locale);
    document.documentElement.lang = locale;
    document.title = STRINGS[locale].title;
  }, [canvas, locale]);

  return (
    <>
      <DemoHeader
        canvas={canvas}
        theme={theme}
        locale={locale}
        onTheme={(next) => {
          store(THEME_STORAGE_KEY, next);
          setTheme(next);
        }}
        onLocale={(next) => {
          store(LOCALE_STORAGE_KEY, next);
          setLocale(next);
        }}
        onReset={onReset}
      />
      <DemoNotice locale={locale} storage={storage} store={store} />
    </>
  );
}
