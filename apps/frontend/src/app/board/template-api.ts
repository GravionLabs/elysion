import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import type { Observable } from 'rxjs';
import { LanguageService } from '../shared/language';
import { localizeTemplate, localizeTemplateInfo } from './built-in-templates';

/** The key of the history state with which the board list hands a new board's template to the board page. */
export const TEMPLATE_STATE_KEY = 'templateId';

/** A template in the BFF's catalog list: no scene. */
export interface TemplateInfo {
  id: string;
  name: string;
  description: string;
  isBuiltIn: boolean;
  createdAt: string;
}

/** One template with its scene, the text of an `.excalidraw` file. */
export interface TemplateContent extends TemplateInfo {
  scene: string;
}

@Injectable({ providedIn: 'root' })
export class TemplateApi {
  readonly #http = inject(HttpClient);
  readonly #language = inject(LanguageService).current;

  /** The catalog, built-in templates first; their name and description are in the interface language. */
  list(): Observable<TemplateInfo[]> {
    return this.#http
      .get<TemplateInfo[]>('/api/templates')
      .pipe(map((all) => all.map((t) => localizeTemplateInfo(t, this.#language))));
  }

  /** Saves a scene (the text of an .excalidraw file) as the user's own template. */
  create(template: {
    name: string;
    description: string;
    scene: string;
  }): Observable<TemplateContent> {
    return this.#http.post<TemplateContent>('/api/templates', template);
  }

  /** Deletes one of the user's own templates; built-in ones are refused (403). */
  delete(id: string): Observable<void> {
    return this.#http.delete<void>(`/api/templates/${encodeURIComponent(id)}`);
  }

  /** One template with its scene; a built-in one has its texts in the interface language. */
  get(id: string): Observable<TemplateContent> {
    return this.#http
      .get<TemplateContent>(`/api/templates/${encodeURIComponent(id)}`)
      .pipe(map((t) => localizeTemplate(t, this.#language)));
  }
}
