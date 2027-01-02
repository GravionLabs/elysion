import type { BoardInfo } from '../../app/board/board-api';
import type { Language } from '../../app/shared/language';
import type { DemoBoard } from '../store/demo-data';
import { withPicture } from './board-content';
import { builtInTemplate } from './templates';

/** The board as the API answers with it: with its picture, and an example board with the name of its template in `language`. */
export function shown({ exampleTemplateId, ...board }: DemoBoard, language: Language): BoardInfo {
  const template = builtInTemplate(exampleTemplateId);
  return withPicture(template ? { ...board, name: template[language].name } : board);
}
