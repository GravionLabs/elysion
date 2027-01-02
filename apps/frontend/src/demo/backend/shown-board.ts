import type { BoardInfo } from '../../app/board/board-api';
import type { Language } from '../../app/shared/language';
import type { DemoBoard } from '../store/demo-data';
import { withPicture } from './board-content';
import { builtInTemplate } from './templates';

/**
 * The names of the removed templates (#1422) that example boards of a demo stored before can still carry: such a board keeps
 * the name it is shown with.
 */
const REMOVED_NAMES: Record<string, Record<Language, string>> = {
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b01': { en: 'Retrospective', de: 'Retrospektive' },
};

/** The board as the API answers with it: with its picture, and an example board with the name of its template in `language`. */
export function shown({ exampleTemplateId, ...board }: DemoBoard, language: Language): BoardInfo {
  const template = builtInTemplate(exampleTemplateId);
  const name = template?.[language].name ?? REMOVED_NAMES[exampleTemplateId ?? '']?.[language];
  return withPicture(name ? { ...board, name } : board);
}
