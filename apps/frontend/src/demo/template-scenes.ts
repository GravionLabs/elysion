import type { DemoServices } from './backend/http';

/**
 * The scenes of the built-in templates in each language: the files of the business backend themselves, each in a chunk of its own. Not assets
 * of `angular.json`, because Angular takes none from outside this app.
 */
const SCENES = {
  en: {
    brainstorming: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/brainstorming.excalidraw',
        { with: { loader: 'text' } }
      ),
    kanban: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/kanban.excalidraw',
        { with: { loader: 'text' } }
      ),
    retrospective: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/retrospective.excalidraw',
        { with: { loader: 'text' } }
      ),
    welcome: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/welcome.excalidraw',
        { with: { loader: 'text' } }
      ),
  },
  de: {
    brainstorming: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/de/brainstorming.excalidraw',
        { with: { loader: 'text' } }
      ),
    kanban: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/de/kanban.excalidraw',
        { with: { loader: 'text' } }
      ),
    retrospective: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/de/retrospective.excalidraw',
        { with: { loader: 'text' } }
      ),
    welcome: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/de/welcome.excalidraw',
        { with: { loader: 'text' } }
      ),
  },
};

export const loadScene: DemoServices['scenes'] = async (name, language) =>
  (await SCENES[language][name]()).default;
