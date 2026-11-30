import TYPERT_REMOTE from '../../remote.js'

export const PACKAGE = '@local/prompt-enhancer'

export function createHostManifest() {
  return {
    package: PACKAGE,
    face: 'host',
    schemas: [],
    model: {
      services: [{
        key: 'promptEnhancer',
        exportName: 'default',
        tags: [],
        description: 'Single-call composer prompt enhancement through the default Session route or an independent custom profile.',
        members: [{
          kind: 'method',
          name: 'enhance',
          signature: '@Remote enhance(request: EnhanceRequest, signal: AbortSignal): Promise<EnhanceResult>',
          summary: 'Rewrite a draft without adding a Session message.',
        }, {
          kind: 'method',
          name: 'preview',
          signature: '@Remote preview(request: PreviewRequest, signal: AbortSignal): Promise<EnhanceResult>',
          summary: 'Rewrite a sample prompt with the saved profile; nothing is written back.',
        }, {
          kind: 'method',
          name: 'listModels',
          signature: '@Remote listModels(request: {}, signal: AbortSignal): Promise<ModelListResult>',
          summary: 'List selectable enhancement routes and their exact reasoning efforts.',
        }],
        types: [
          { name: 'EnhanceRequest', declaration: '{ sessionId: string; prompt: string; command?: { name: string }; references?: Array<{ marker: string; label: string; clipboardText: string; appearance?: "session" | "file" | "folder" }> }' },
          { name: 'PreviewRequest', declaration: '{ prompt: string }' },
          { name: 'EnhanceResult', declaration: '{ text: string }' },
          { name: 'ModelListResult', declaration: '{ routes: Array<{ provider: string; providerName: string; model: string; name: string; reasoningEfforts: Array<{ id: string; name: string }> }> }' },
        ],
      }],
      events: [],
      objects: [],
    },
    invocations: TYPERT_REMOTE.descriptors,
  }
}
