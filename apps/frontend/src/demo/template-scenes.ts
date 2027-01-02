import type { DemoServices } from './backend/http';

/**
 * The scenes of the built-in templates: the files of the business backend themselves, each in a chunk of its own. Not assets
 * of `angular.json`, because Angular takes none from outside this app.
 */
const SCENES = {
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
};

export const loadScene: DemoServices['scenes'] = async (name) => (await SCENES[name]()).default;
