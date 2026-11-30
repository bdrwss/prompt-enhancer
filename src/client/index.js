import TYPERT_REMOTE from '../../remote.js'
import { createSettingsNavigation } from '../settings-navigation.js'
import { registerPromptSettings } from './settings/register.js'
import { en, ja, ko, zh } from './locale.js'
import { EnhancePromptButton } from './composer/button.js'

export { EnhancePromptButton, en, ja, ko, zh }

export const inject = ['remote', 'slots', 'locale', 'configForms', 'contextMenus']

export async function apply(ctx) {
  const disposeRemote = await ctx.remote.$mount(TYPERT_REMOTE)
  const ui = ctx.inject(['remote.promptEnhancer', 'slots', 'locale', 'configForms', 'contextMenus'], child => {
    child.effect(() => child.locale.register('prompt-enhancer', {
      zh,
      en,
      ja,
      ko,
    }))
    const form = child.configForms.get('prompt-enhancer')
    const navigation = createSettingsNavigation()
    const actions = {
      enhance: (request, signal) => child.remote.promptEnhancer.enhance(request, signal),
      listModels: (request, signal) => child.remote.promptEnhancer.listModels(request, signal),
      preview: (request, signal) => child.remote.promptEnhancer.preview(request, signal),
      profileForm: form,
    }
    registerPromptSettings(child, { form, navigation, listModels: actions.listModels, preview: actions.preview })
    child.slots.inject('conversation.input.right', () => child.slots.register({
      name: 'conversation.input.right',
      id: 'prompt-enhancer',
      order: 30,
      locale: 'prompt-enhancer',
      inject: () => actions,
    }, EnhancePromptButton))
  })
  try {
    await ui
  } catch (error) {
    await ui.dispose()
    await disposeRemote()
    throw error
  }
  return async () => {
    await ui.dispose()
    await disposeRemote()
  }
}
