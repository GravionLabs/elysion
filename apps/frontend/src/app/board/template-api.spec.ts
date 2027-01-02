import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TemplateApi } from './template-api';

describe('TemplateApi', () => {
  it.each([
    ['en-US', 'en'],
    ['de', 'de'],
  ])('asks in %s for the templates in "%s" and keeps what comes back', (locale, language) => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOCALE_ID, useValue: locale },
      ],
    });
    const api = TestBed.inject(TemplateApi);
    const http = TestBed.inject(HttpTestingController);
    const template = { id: 't/1', name: 'Kanban', isBuiltIn: true, scene: '{}' };
    const answers: unknown[] = [];

    api.list().subscribe((all) => answers.push(all));
    http.expectOne(`/api/templates?language=${language}`).flush([template]);
    api.get('t/1').subscribe((one) => answers.push(one));
    http.expectOne(`/api/templates/t%2F1?language=${language}`).flush(template);

    expect(answers).toEqual([[template], template]);
    http.verify();
  });
});
