import { describe, expect, it, vi } from 'vitest';
import type { BusinessBackendClient, TemplateSummary } from '../boards/business-backend.client.js';
import {
  PublicTemplatesController,
  toPublicTemplateWithScene,
} from './public-templates.controller.js';

const TOKEN = `elp_${'t'.repeat(43)}`;
const ID = '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b06';

const summary = (id: string, name: string, isBuiltIn = false): TemplateSummary => ({
  id,
  name,
  description: `About ${name}`,
  isBuiltIn,
  createdAt: '2026-10-06T00:00:00Z',
});

const withScene = (scene: unknown) => ({
  ...summary(ID, 'Retro', true),
  scene: typeof scene === 'string' ? scene : JSON.stringify(scene),
});

const controllerOf = (calls: Partial<Record<keyof BusinessBackendClient, unknown>>) =>
  new PublicTemplatesController(calls as unknown as BusinessBackendClient);

describe('PublicTemplatesController', () => {
  it('lists built-in templates first, then by name whatever the case, a page at a time', async () => {
    const controller = controllerOf({
      listTemplates: vi
        .fn()
        .mockResolvedValue([
          summary('o2', 'Zebra'),
          summary('o1', 'apple'),
          summary('b2', 'Retro', true),
          summary('o3', 'apple'),
          summary('b1', 'Postmortem', true),
        ]),
    });

    const first = await controller.list(TOKEN, undefined, undefined, '3');
    const second = await controller.list(TOKEN, undefined, first.next, '3');

    expect(first.items.map((template) => template.id)).toEqual(['b1', 'b2', 'o1']);
    expect(first.items[0]).toEqual({
      id: 'b1',
      name: 'Postmortem',
      description: 'About Postmortem',
      builtIn: true,
      createdAt: '2026-10-06T00:00:00Z',
    });
    expect(second.items.map((template) => template.id)).toEqual(['o3', 'o2']);
    expect(second.next).toBeNull();
  });

  it.each(['一'.repeat(120), `${'\u0001'.repeat(118)}x`])(
    'takes back the cursor after a template with the longest name',
    async (name) => {
      const controller = controllerOf({
        listTemplates: vi.fn().mockResolvedValue([summary(ID, name), summary('last', '\u{1F601}')]),
      });

      const first = await controller.list(TOKEN, undefined, undefined, '1');
      const second = await controller.list(TOKEN, undefined, first.next, '1');

      expect(second.items.map((template) => template.id)).toEqual(['last']);
    },
  );

  it.each([
    [undefined, 'en'],
    ['en', 'en'],
    ['de', 'de'],
  ])("asks the backend as the caller for language %s in '%s'", async (language, asked) => {
    const listTemplates = vi.fn().mockResolvedValue([]);
    const getTemplate = vi.fn().mockResolvedValue(withScene({ elements: [] }));
    const controller = controllerOf({ listTemplates, getTemplate });

    await controller.list(TOKEN, language);
    await controller.get(TOKEN, ID, language);

    expect(listTemplates).toHaveBeenCalledWith(TOKEN, asked);
    expect(getTemplate).toHaveBeenCalledWith(TOKEN, ID, asked);
  });

  it.each(['fr', 'DE', '', ['de', 'de']])(
    'refuses language %j (400) without asking the backend',
    async (language) => {
      const controller = controllerOf({});

      await expect(controller.list(TOKEN, language)).rejects.toMatchObject({ status: 400 });
      await expect(controller.get(TOKEN, ID, language)).rejects.toMatchObject({ status: 400 });
    },
  );
});

describe('toPublicTemplateWithScene', () => {
  it('has the scene as an object with its images and its agenda, and nothing else of the file', () => {
    const image = { id: 'f1', mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' };

    const template = toPublicTemplateWithScene(
      withScene({
        type: 'excalidraw',
        version: 2,
        source: 'https://board.example.com',
        elements: [
          { id: 'f', type: 'frame' },
          { id: 'gone', isDeleted: true },
        ],
        appState: { viewBackgroundColor: '#fff' },
        files: { f1: image },
        elysionAgenda: [
          { id: 'i1', title: 'Collect', durationMin: 5, frameId: 'f', state: 'done' },
          { id: 'i2', title: 'Close', durationMin: 2 },
          { id: 'i3', title: 7 },
        ],
        somethingElse: true,
      }),
    );

    expect(template).toEqual({
      id: ID,
      name: 'Retro',
      description: 'About Retro',
      builtIn: true,
      createdAt: '2026-10-06T00:00:00Z',
      scene: {
        type: 'excalidraw',
        version: 2,
        source: 'elysion',
        elements: [{ id: 'f', type: 'frame' }],
        appState: { viewBackgroundColor: '#fff' },
        files: { f1: image },
        elysionAgenda: [
          { id: 'i1', title: 'Collect', durationMin: 5, frameId: 'f' },
          { id: 'i2', title: 'Close', durationMin: 2, frameId: null },
        ],
      },
    });
  });

  it.each([{ elements: [] }, { elements: [], elysionAgenda: [] }])(
    'has no elysionAgenda for a template without one',
    (file) => {
      const { scene } = toPublicTemplateWithScene(withScene(file));

      expect(scene).toEqual({
        type: 'excalidraw',
        version: 2,
        source: 'elysion',
        elements: [],
        appState: {},
        files: {},
      });
    },
  );

  it.each(['not json', 'null', '{"elements":1}'])('answers 502 for the stored text %s', (text) => {
    expect(() => toPublicTemplateWithScene(withScene(text))).toThrow(
      expect.objectContaining({ status: 502 }),
    );
  });
});
