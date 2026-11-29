import { Service } from '@deepseek-ai/cordis'
import { RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
// Keep the Typert base on the Context.root-compatible release used by the running DSH.
import { buildSystemPrompt, buildUserInstruction, DEFAULT_PROFILE_ID, resolveEnhancementProfile, SYSTEM_PROMPT } from './src/profiles.js'
import { readProfileConfig } from './src/compat.js'
import { validateEnhancedStructure } from './src/workflow.js'
import { failure, UNAVAILABLE_CODES } from './src/host/errors.js'
import { ConfigSchema } from './src/host/schema.js'
import { collectEnhancedText, normalizeEnhancedText } from './src/host/stream.js'
import { buildRepairPayload } from './src/host/repair.js'
import { enhancementPayload, markRemote } from './src/host/payload.js'
import { createHostManifest } from './src/host/manifest.js'

// Compatibility surface used by the Host test-suite and external consumers.
export { collectEnhancedText, normalizeEnhancedText }
export { markRemote, enhancementPayload }
export { createHostManifest }
export { SYSTEM_PROMPT }

export default class PromptEnhancerService extends TypertRemoteService {
  static inject = ['typert', 'llm', 'agents', 'agentDefaultModel']
  static Config = ConfigSchema

  constructor(ctx, config) {
    super(ctx, 'promptEnhancer')
    // The Loader already resolves Config (volatile fields become live handles); only parse raw input.
    let resolved = false
    try {
      resolved = config !== null && typeof config === 'object'
        && typeof config.activeProfile === 'object' && config.activeProfile !== null
    } catch { /* Treat an unreadable shape as raw input. */ }
    try {
      this.config = resolved ? config : ConfigSchema(config)
    } catch (error) {
      // A config shape this release cannot parse degrades to defaults instead of refusing to load.
      ctx.logger?.warn?.('prompt-enhancer: config could not be parsed, using defaults: %s', error?.message ?? error)
      this.config = ConfigSchema({})
    }
    this.lifetime = new AbortController()
    this.pending = new Set()
    markRemote(this, 'enhance')
    markRemote(this, 'listModels')
  }

  [Service.init]() {
    this.ctx.effect(() => this.ctx.typert.register(createHostManifest()), 'prompt-enhancer: strict Remote metadata')
    this.ctx.effect(() => async () => {
      this.lifetime.abort(new Error('Prompt enhancer is being unloaded'))
      await Promise.allSettled([...this.pending])
    }, 'prompt-enhancer: cancel and drain requests')
  }

  enhance(request, signal) {
    const work = this.runEnhancement(request, signal)
    const settled = work.then(() => undefined, () => undefined)
    this.pending.add(settled)
    void settled.then(() => { this.pending.delete(settled) })
    return work
  }

  async listModels(_request, signal) {
    const providers = await this.ctx.llm.listProviders()
    const groups = await Promise.all(providers.map(async provider => {
      try {
        const models = await this.ctx.llm.listModels(provider.id)
        return await Promise.all(models.map(async info => {
          signal?.throwIfAborted()
          let resolved
          try {
            resolved = await this.ctx.llm.resolveModelInfo(provider.id, info.id, signal)
          } catch { /* Keep a selectable route even when optional reasoning metadata is unavailable. */ }
          return {
            provider: provider.id,
            providerName: provider.name,
            model: info.id,
            name: info.name,
            reasoningEfforts: resolved?.reasoning?.efforts?.map(effort => ({ id: effort.id, name: effort.name })) ?? [],
          }
        }))
      } catch (error) {
        if (signal?.aborted) throw error
        return []
      }
    }))
    signal?.throwIfAborted()
    return { routes: groups.flat() }
  }

  routeFor(sessionId) {
    const agent = this.ctx.agents.get(sessionId)
    if (agent === undefined) throw failure('unavailable', 'The Session model is unavailable')
    const selection = agent.model.current() ?? this.ctx.agentDefaultModel.currentSelection()
    if (selection?.provider && selection?.model) return selection
    throw failure('unavailable', 'No model is selected for this Session')
  }

  async runEnhancement(request, callerSignal) {
    if (typeof request.prompt !== 'string' || request.prompt.trim() === '') {
      throw failure('empty-input', 'Enter a prompt before enhancing it')
    }
    const payload = enhancementPayload(request)
    if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > this.config.maxInputBytes) {
      throw failure('input-too-large', 'The draft exceeds the enhancement input limit')
    }
    // One immutable profile snapshot owns every control and prompt in this call.
    const selection = readProfileConfig(this.config)
    if (selection.issues.length > 0) this.ctx.logger?.warn?.('prompt-enhancer: %s', selection.issues.join('; '))
    const snapshot = { ...this.config, activeProfile: selection.activeProfile, profiles: selection.profiles }
    const profile = resolveEnhancementProfile(snapshot, request.sessionId, id => this.routeFor(id))
    if (profile.kind === 'invalid') throw failure('unavailable', 'The selected enhancement profile no longer exists')
    const route = profile.route
    let timedOut = false
    const timeout = new AbortController()
    const timer = setTimeout(() => {
      timedOut = true
      timeout.abort(new Error('Prompt enhancement timed out'))
    }, this.config.timeoutMs)
    timer.unref?.()
    const signal = AbortSignal.any([callerSignal, this.lifetime.signal, timeout.signal])
    const system = buildSystemPrompt(profile, payload)
    // Some subscription channels (measured: our-free-model's zcode lane) rewrite
    // system-role messages into user turns, so a system-only instruction arrives
    // below the channel's own identity and the model may execute the draft
    // instead of rewriting it. Sending the instruction inside the user turn
    // keeps it adjacent to the payload on every wire.
    const instruction = buildUserInstruction(profile, payload)
    const invoke = async userText => {
      signal.throwIfAborted()
      const call = await this.ctx.llm.prepareCall({
        provider: route.provider,
        model: route.model,
        maxTokens: this.config.maxOutputTokens,
        ...(profile.temperature === undefined ? {} : { temperature: profile.temperature }),
      }, signal, (controls, model) => {
        if (!profile.useLeastReasoning) {
          return profile.reasoningEffort === undefined ? controls : { ...controls, reasoningEffort: profile.reasoningEffort }
        }
        // Preserve the legacy default: the adapter lists efforts from least to greatest.
        const reasoningEffort = model.reasoning?.efforts?.[0]?.id
        return reasoningEffort === undefined ? controls : { ...controls, reasoningEffort }
      })
      return await collectEnhancedText(call.stream({
        ...call.config,
        messages: [{
          role: 'user',
          content: [{ type: 'text', text: `${instruction}\n\n${userText}` }],
        }],
        sessionId: request.sessionId,
        purpose: 'prompt-enhancer',
        signal,
      }), { maxOutputBytes: this.config.maxOutputBytes, signal, originalPrompt: payload.prompt })
    }
    try {
      let text = await invoke(JSON.stringify(payload))
      const validation = validateEnhancedStructure(payload, text)
      if (!validation.ok) {
        this.ctx.logger?.warn?.('prompt-enhancer: output failed structure check (%s); attempting one repair pass', validation.reason)
        text = await invoke(buildRepairPayload(payload, text, validation))
        const retryValidation = validateEnhancedStructure(payload, text)
        if (!retryValidation.ok) {
          this.ctx.logger?.warn?.('prompt-enhancer: output failed structure check after retry (%s)', retryValidation.reason)
          throw failure('structure-mismatch', 'The model did not preserve every command or reference')
        }
      }
      signal.throwIfAborted()
      return { text }
    } catch (error) {
      if (callerSignal.aborted || this.lifetime.signal.aborted) throw error
      if (timedOut) throw failure('timeout', 'Prompt enhancement timed out')
      if (error instanceof RemoteError) {
        if (error.code === 'promptEnhancer/truncated' || error.code === 'promptEnhancer/invalid-output') {
          this.ctx.logger?.warn?.('prompt-enhancer: %s (%s)', error.message, error.code)
        }
        throw error
      }
      const code = typeof error?.code === 'string' ? error.code : ''
      if (UNAVAILABLE_CODES.has(code)) throw failure('unavailable', 'The Session model is unavailable')
      this.ctx.logger.warn(`prompt-enhancer: model request failed${code ? ` (${code})` : ''}`)
      throw failure('failed', 'The model request failed')
    } finally {
      clearTimeout(timer)
    }
  }
}
