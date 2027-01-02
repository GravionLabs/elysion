import {
  BadGatewayException,
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
} from '@nestjs/common';
import { ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AccessToken } from '../auth/access-token.decorator.js';
import { PublicApi } from '../auth/public-api.js';
import {
  BusinessBackendClient,
  type Template,
  type TemplateSummary,
} from '../boards/business-backend.client.js';
import { uuidPipe as uuid } from '../boards/request-parsing.js';
import {
  type AgendaItem,
  EXAMPLE_IDS,
  PublicTemplate,
  PublicTemplateWithScene,
  TemplatePage,
  type TemplateScene,
} from './dto.js';
import { type Page, paginate } from './pagination.js';
import { PublicRoute } from './public-route.js';

const LANGUAGES = ['en', 'de'] as const;
type Language = (typeof LANGUAGES)[number];

const TEMPLATE_EXAMPLE = {
  id: EXAMPLE_IDS.TEMPLATE_ID,
  name: 'Retrospective',
  description: 'Three columns for what went well, what to improve and the actions that follow.',
  builtIn: true,
  createdAt: '2026-10-06T00:00:00Z',
};

const SCENE_EXAMPLE = {
  type: 'excalidraw',
  version: 2,
  source: 'elysion',
  elements: [{ id: 'k3Jd9', type: 'frame', x: 0, y: 0, width: 800, height: 600, index: 'a0' }],
  appState: { viewBackgroundColor: '#ffffff' },
  files: {},
  elysionAgenda: [{ id: 'a1', title: 'Collect', durationMin: 10, frameId: 'k3Jd9' }],
};

const toPublicTemplate = (template: TemplateSummary) => ({
  id: template.id,
  name: template.name,
  description: template.description,
  builtIn: template.isBuiltIn,
  createdAt: template.createdAt,
});

/**
 * A template of the backend in its public form. The stored scene is the text of a file a person may have made, so only the
 * fields the contract names are handed out, and an agenda item that is not one is left out, as the app does.
 */
export function toPublicTemplateWithScene(template: Template): PublicTemplateWithScene {
  return { ...toPublicTemplate(template), scene: sceneOfFile(template.scene) };
}

function sceneOfFile(text: string): TemplateScene {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    file = null;
  }
  if (!isRecord(file) || !Array.isArray(file.elements)) {
    throw new BadGatewayException('The stored template could not be read.');
  }
  const agenda = agendaOf(file.elysionAgenda);
  return {
    type: 'excalidraw',
    version: 2,
    source: 'elysion',
    elements: file.elements.filter(isRecord).filter((element) => element.isDeleted !== true),
    appState: isRecord(file.appState) ? file.appState : {},
    files: isRecord(file.files) ? file.files : {},
    ...(agenda.length === 0 ? {} : { elysionAgenda: agenda }),
  };
}

function agendaOf(value: unknown): AgendaItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .flatMap(({ id, title, durationMin, frameId }) =>
      typeof id === 'string' && typeof title === 'string' && typeof durationMin === 'number'
        ? [{ id, title, durationMin, frameId: typeof frameId === 'string' ? frameId : null }]
        : [],
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Built-in ones first, then by name without regard to case; the id makes the key unique. */
const templatesOrder = {
  key: (template: PublicTemplate) => [
    template.builtIn ? 0 : 1,
    template.name.toLowerCase(),
    template.id,
  ],
  directions: ['asc', 'asc', 'asc'] as Array<'asc' | 'desc'>,
};

function languageOf(value: unknown): Language {
  if (value === undefined) return 'en';
  const language = LANGUAGES.find((known) => known === value);
  if (language === undefined) {
    throw new BadRequestException(`language must be one of: ${LANGUAGES.join(', ')}.`);
  }
  return language;
}

const LanguageQuery = () =>
  ApiQuery({
    name: 'language',
    required: false,
    description: 'The language of the built-in templates; it changes no other template.',
    schema: { type: 'string', enum: [...LANGUAGES], default: 'en' },
  });

/**
 * Templates on the public API (ADR 0033, #1385), read-only in v1: the built-in ones and the caller's own. Which those are is the
 * business backend's decision; a template it does not show the caller is `404`, also when it exists.
 */
@PublicApi()
@ApiTags('Templates')
@Controller('public/v1/templates')
export class PublicTemplatesController {
  constructor(private readonly backend: BusinessBackendClient) {}

  @Get()
  @PublicRoute({
    scope: 'boards:read',
    summary: 'List templates',
    description:
      "The built-in templates and the caller's own, without their scenes: built-in ones first, then by name.",
    status: 200,
    type: TemplatePage,
    example: { items: [TEMPLATE_EXAMPLE], next: null },
    errors: [400],
  })
  @LanguageQuery()
  @ApiQuery({
    name: 'cursor',
    required: false,
    description: 'The `next` of the page before.',
    schema: { type: 'string' },
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Templates per page, 1 to 200.',
    schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
  })
  async list(
    @AccessToken() token: string,
    @Query('language') language?: unknown,
    @Query('cursor') cursor?: unknown,
    @Query('limit') limit?: unknown,
  ): Promise<Page<PublicTemplate>> {
    const templates = await this.backend.listTemplates(token, languageOf(language));
    return paginate(templates.map(toPublicTemplate), templatesOrder, { cursor, limit });
  }

  @Get(':id')
  @PublicRoute({
    scope: 'boards:read',
    summary: 'Read a template',
    description:
      'With its scene, which can have several megabytes: its images are inline (`files.<id>.dataURL`).',
    status: 200,
    type: PublicTemplateWithScene,
    example: { ...TEMPLATE_EXAMPLE, scene: SCENE_EXAMPLE },
    errors: [400, 404],
  })
  @ApiParam({ name: 'id', format: 'uuid', example: EXAMPLE_IDS.TEMPLATE_ID })
  @LanguageQuery()
  async get(
    @AccessToken() token: string,
    @Param('id', uuid) id: string,
    @Query('language') language?: unknown,
  ): Promise<PublicTemplateWithScene> {
    return toPublicTemplateWithScene(
      await this.backend.getTemplate(token, id, languageOf(language)),
    );
  }
}
