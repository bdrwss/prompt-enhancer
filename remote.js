import { z } from 'zod'
import { createTypertRemoteInfo } from './src/vendor/typert-remote-info.js'

const PACKAGE = '@local/prompt-enhancer'
let requestSchemaValue
let strictRequestSchemaValue
let resultSchemaValue
let emptyRequestSchemaValue
let strictEmptyRequestSchemaValue
let modelListResultSchemaValue

const referenceFields = () => ({
  marker: z.string().min(1),
  label: z.string(),
  clipboardText: z.string().min(1),
  appearance: z.enum(['session', 'file', 'folder']).optional(),
})

const commandFields = () => ({ name: z.string().min(1) })

const requestFields = () => ({
  sessionId: z.string().min(1),
  prompt: z.string().min(1),
  command: z.object(commandFields()).optional(),
  references: z.array(z.object(referenceFields())).optional(),
})

const strictRequestFields = () => ({
  sessionId: z.string().min(1),
  prompt: z.string().min(1),
  command: z.strictObject(commandFields()).optional(),
  references: z.array(z.strictObject(referenceFields())).optional(),
})

const requestSchema = () => (requestSchemaValue ??= z.object(requestFields()))
const strictRequestSchema = () => (strictRequestSchemaValue ??= z.strictObject(strictRequestFields()))

const resultSchema = () => (resultSchemaValue ??= z.object({
  text: z.string().min(1),
}))

const emptyRequestSchema = () => (emptyRequestSchemaValue ??= z.object({}))
const strictEmptyRequestSchema = () => (strictEmptyRequestSchemaValue ??= z.strictObject({}))

const reasoningEffortFields = () => ({ id: z.string().min(1), name: z.string().min(1) })
const routeFields = () => ({
  provider: z.string().min(1),
  providerName: z.string().min(1),
  model: z.string().min(1),
  name: z.string().min(1),
  reasoningEfforts: z.array(z.object(reasoningEffortFields())),
})
const modelListResultSchema = () => (modelListResultSchemaValue ??= z.object({
  routes: z.array(z.object(routeFields())),
}))

const emptyRequestJsonSchema = additionalProperties => ({
  type: 'object', properties: {}, additionalProperties,
})

const modelListResultJsonSchema = {
  type: 'object',
  properties: {
    routes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          provider: { type: 'string', minLength: 1 },
          providerName: { type: 'string', minLength: 1 },
          model: { type: 'string', minLength: 1 },
          name: { type: 'string', minLength: 1 },
          reasoningEfforts: {
            type: 'array',
            items: {
              type: 'object',
              properties: { id: { type: 'string', minLength: 1 }, name: { type: 'string', minLength: 1 } },
              required: ['id', 'name'],
              additionalProperties: true,
            },
          },
        },
        required: ['provider', 'providerName', 'model', 'name', 'reasoningEfforts'],
        additionalProperties: true,
      },
    },
  },
  required: ['routes'],
  additionalProperties: true,
}

const referenceJsonSchema = (additionalProperties) => ({
  type: 'object',
  properties: {
    marker: { type: 'string', minLength: 1 },
    label: { type: 'string' },
    clipboardText: { type: 'string', minLength: 1 },
    appearance: { type: 'string', enum: ['session', 'file', 'folder'] },
  },
  required: ['marker', 'label', 'clipboardText'],
  additionalProperties,
})

const requestJsonSchema = (additionalProperties) => ({
  type: 'object',
  properties: {
    sessionId: { type: 'string', minLength: 1 },
    prompt: { type: 'string', minLength: 1 },
    command: {
      type: 'object',
      properties: { name: { type: 'string', minLength: 1 } },
      required: ['name'],
      additionalProperties,
    },
    references: { type: 'array', items: referenceJsonSchema(additionalProperties) },
  },
  required: ['sessionId', 'prompt'],
  additionalProperties,
})

/** Client-callable enhancement and model-catalog endpoints. Host and browser tests compare this contract. */
export const TYPERT_REMOTE = createTypertRemoteInfo({
  package: PACKAGE,
  methods: {
    'promptEnhancer/enhance': {
      service: 'promptEnhancer',
      description: 'Rewrite composer arguments while protecting command and reference chips.',
      invocation: { kind: 'direct' },
      parameters: [
        {
          name: 'request',
          wire: 'request',
          description: 'Session identity, masked command arguments, and readable reference marker metadata.',
          source: 'json',
          codec: {
            mode: 'strict',
            typeSymbol: `${PACKAGE}#EnhanceRequest`,
            create: requestSchema,
            jsonSchema: requestJsonSchema(true),
          },
          strictCodec: {
            mode: 'strict',
            typeSymbol: `${PACKAGE}#EnhanceRequest`,
            create: strictRequestSchema,
            jsonSchema: requestJsonSchema(false),
          },
        },
      ],
      cancellation: { parameter: 'signal' },
      result: {
        mode: 'strict',
        typeSymbol: `${PACKAGE}#EnhanceResult`,
        create: resultSchema,
        description: 'A complete, non-empty enhanced prompt with every supplied reference marker preserved.',
        jsonSchema: {
          type: 'object',
          properties: { text: { type: 'string', minLength: 1 } },
          required: ['text'],
          additionalProperties: true,
        },
      },
      sourceLocation: { file: 'index.js', line: 174, column: 3 },
    },
    'promptEnhancer/listModels': {
      service: 'promptEnhancer',
      description: 'List available enhancement models and exact reasoning effort identifiers.',
      invocation: { kind: 'direct' },
      parameters: [{
        name: 'request',
        wire: 'request',
        description: 'Empty model-catalog request.',
        source: 'json',
        codec: {
          mode: 'strict',
          typeSymbol: `${PACKAGE}#ModelListRequest`,
          create: emptyRequestSchema,
          jsonSchema: emptyRequestJsonSchema(true),
        },
        strictCodec: {
          mode: 'strict',
          typeSymbol: `${PACKAGE}#ModelListRequest`,
          create: strictEmptyRequestSchema,
          jsonSchema: emptyRequestJsonSchema(false),
        },
      }],
      cancellation: { parameter: 'signal' },
      result: {
        mode: 'strict',
        typeSymbol: `${PACKAGE}#ModelListResult`,
        create: modelListResultSchema,
        description: 'Available provider/model routes and their model-specific reasoning efforts.',
        jsonSchema: modelListResultJsonSchema,
      },
      sourceLocation: { file: 'index.js', line: 182, column: 3 },
    },
  },
}, z)

export default TYPERT_REMOTE
