import type { DemoServices } from './backend/http';

/**
 * The scenes of the built-in templates in each language: the files of the business backend themselves, each in a chunk of its own. Not assets
 * of `angular.json`, because Angular takes none from outside this app.
 */
const SCENES = {
  en: {
    welcome: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/welcome.excalidraw',
        { with: { loader: 'text' } }
      ),
    'big-retro': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/en/big-retro.excalidraw',
        { with: { loader: 'text' } }
      ),
    'sailboat-retro': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/en/sailboat-retro.excalidraw',
        { with: { loader: 'text' } }
      ),
    'backlog-refinement': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/en/backlog-refinement.excalidraw',
        { with: { loader: 'text' } }
      ),
    'sprint-planning': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/en/sprint-planning.excalidraw',
        { with: { loader: 'text' } }
      ),
    'story-mapping': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/en/story-mapping.excalidraw',
        { with: { loader: 'text' } }
      ),
    'project-kickoff': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/en/project-kickoff.excalidraw',
        { with: { loader: 'text' } }
      ),
    postmortem: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/en/postmortem.excalidraw',
        { with: { loader: 'text' } }
      ),
    'architecture-workshop': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/en/architecture-workshop.excalidraw',
        { with: { loader: 'text' } }
      ),
  },
  de: {
    welcome: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/de/welcome.excalidraw',
        { with: { loader: 'text' } }
      ),
    'big-retro': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/de/big-retro.excalidraw',
        { with: { loader: 'text' } }
      ),
    'sailboat-retro': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/de/sailboat-retro.excalidraw',
        { with: { loader: 'text' } }
      ),
    'backlog-refinement': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/de/backlog-refinement.excalidraw',
        { with: { loader: 'text' } }
      ),
    'sprint-planning': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/de/sprint-planning.excalidraw',
        { with: { loader: 'text' } }
      ),
    'story-mapping': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/de/story-mapping.excalidraw',
        { with: { loader: 'text' } }
      ),
    'project-kickoff': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/de/project-kickoff.excalidraw',
        { with: { loader: 'text' } }
      ),
    postmortem: () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/de/postmortem.excalidraw',
        { with: { loader: 'text' } }
      ),
    'architecture-workshop': () =>
      import(
        '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/de/architecture-workshop.excalidraw',
        { with: { loader: 'text' } }
      ),
  },
};

export const loadScene: DemoServices['scenes'] = async (name, language) =>
  (await SCENES[language][name]()).default;
