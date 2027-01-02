import type { BoardInfo } from '../../app/board/board-api';
import { localizeTemplateInfo } from '../../app/board/built-in-templates';
import type { Language } from '../../app/shared/language';
import type { DemoBoard } from '../store/demo-data';
import { withPicture } from './board-content';
import { BUILT_IN_TEMPLATES } from './templates';

/** The board as the API answers with it: with its picture, and an example board with the name of its template in `language`. */
export function shown({ exampleTemplateId, ...board }: DemoBoard, language: Language): BoardInfo {
  const template = BUILT_IN_TEMPLATES.find(({ id }) => id === exampleTemplateId);
  return withPicture(
    template ? { ...board, name: localizeTemplateInfo(template, language).name } : board,
  );
}
