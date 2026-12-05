import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { localizeTemplate, localizeTemplateInfo } from './built-in-templates';
import type { TemplateContent } from './template-api';
import { TemplateApi } from './template-api';

const RETRO_ID = '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b01';
const scene = JSON.stringify({
  elements: [
    { type: 'text', text: 'Went well', originalText: 'Went well' },
    { type: 'text', text: 'Add a note', originalText: 'Add a note' },
    { type: 'text', text: 'Something else', originalText: 'Something else' },
    { type: 'rectangle' },
  ],
});
const retro: TemplateContent = {
  id: RETRO_ID,
  name: 'Retrospective',
  description: 'Three columns for what went well.',
  isBuiltIn: true,
  createdAt: '',
  scene,
};
const own: TemplateContent = { ...retro, id: 'u1', isBuiltIn: false, name: 'Retrospective' };
const texts = (t: TemplateContent) =>
  (JSON.parse(t.scene) as { elements: { text?: string; originalText?: string }[] }).elements.map(
    (e) => [e.text, e.originalText],
  );

describe('built-in templates', () => {
  it('leaves everything in English', () => {
    expect(localizeTemplateInfo(retro, 'en')).toBe(retro);
    expect(localizeTemplate(retro, 'en')).toBe(retro);
  });

  it('translates name, description and the texts on the board into German', () => {
    const t = localizeTemplate(retro, 'de');
    expect(t.name).toBe('Retrospektive');
    expect(t.description).toContain('Drei Spalten');
    expect(texts(t)).toEqual([
      ['Lief gut', 'Lief gut'],
      ['Notiz hinzufügen', 'Notiz hinzufügen'],
      ['Something else', 'Something else'],
      [undefined, undefined],
    ]);
  });

  it('translates the welcome template of the sample board, line breaks and all (#960)', () => {
    const note = 'Drag notes to\ngroup them';
    const welcome: TemplateContent = {
      ...retro,
      id: '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b04',
      name: 'Welcome to Elysion',
      scene: JSON.stringify({ elements: [{ type: 'text', text: note, originalText: note }] }),
    };

    const t = localizeTemplate(welcome, 'de');

    expect(t.name).toBe('Willkommen bei Elysion');
    expect(texts(t)).toEqual([
      ['Notizen ziehen,\num sie zu gruppieren', 'Notizen ziehen,\num sie zu gruppieren'],
    ]);
  });

  it('does not touch a user template or an unknown id', () => {
    expect(localizeTemplate(own, 'de')).toBe(own);
    const unknown = { ...retro, id: 'later' };
    expect(localizeTemplate(unknown, 'de')).toBe(unknown);
  });

  it('keeps a scene that is not JSON', () => {
    const broken = { ...retro, scene: 'nope' };
    expect(localizeTemplate(broken, 'de').scene).toBe('nope');
  });

  for (const [locale, name, firstText] of [
    ['en-US', 'Retrospective', 'Went well'],
    ['de', 'Retrospektive', 'Lief gut'],
  ] as const) {
    it(`TemplateApi gives the catalog and a created board's scene in ${locale}`, () => {
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: LOCALE_ID, useValue: locale },
        ],
      });
      const api = TestBed.inject(TemplateApi);
      const http = TestBed.inject(HttpTestingController);
      let listed: string[] = [];
      let got: TemplateContent | undefined;
      api.list().subscribe((all) => (listed = all.map((t) => t.name)));
      http.expectOne('/api/templates').flush([retro, own]);
      api.get(RETRO_ID).subscribe((t) => (got = t));
      http.expectOne(`/api/templates/${RETRO_ID}`).flush(retro);
      expect(listed).toEqual([name, 'Retrospective']);
      expect(texts(got!)[0]).toEqual([firstText, firstText]);
      http.verify();
    });
  }
});
