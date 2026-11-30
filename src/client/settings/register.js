import { openPromptConfiguration, openSettingsSection, SETTINGS_SECTION_ID } from '../../settings-navigation.js'
import { missingClientCapabilities } from '../../compat.js'
import { createProfileDraftStore } from './draft-store.js'
import { extractProfileId, readActiveProfileId } from './helpers.js'
import { ProfileSettingsPage } from './page.js'
import { PromptSettingsRow } from './row.js'
import { SettingsSectionIcon } from './components.js'

const NS = 'prompt-enhancer'
const SECTION_ID = SETTINGS_SECTION_ID

/** Register all Client surfaces owned by the profile settings feature. */
export function registerPromptSettings(ctx, { form, navigation, listModels, preview }) {
  const t = ctx.locale.bind(NS)
  const openPage = () => openSettingsSection(ctx, SECTION_ID)
  const draftStore = createProfileDraftStore()
  const missing = missingClientCapabilities(ctx)
  if (missing.length > 0) {
    console.warn(`prompt-enhancer: DSH capabilities changed or missing: ${missing.join(', ')}; affected settings surfaces are disabled`)
  }
  // Each surface registers independently: a renamed slot or menu API in a
  // future DSH disables only that surface, never the enhance button.
  const guarded = (label, register) => {
    try { register() } catch (error) {
      console.warn(`prompt-enhancer: ${label} unavailable in this DSH version: ${error?.message ?? error}`)
    }
  }
  guarded('settings.general.item', () => ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'prompt-enhancer',
    order: 25,
    locale: NS,
    inject: () => ({ form, openPage }),
  }, PromptSettingsRow)))
  guarded('settings.section', () => ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: SECTION_ID,
    order: 25,
    label: () => t('settingsNav'),
    locale: NS,
    inject: () => ({ form, navigation, listModels, draftStore, preview }),
  }, ProfileSettingsPage)))
  guarded('settings.section.icon', () => ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
    name: 'settings.section.icon',
    id: SECTION_ID,
    order: 25,
    locale: NS,
  }, SettingsSectionIcon)))
  if (typeof ctx.contextMenus?.register !== 'function') return
  guarded('contextMenus', () => ctx.effect(() => ctx.contextMenus.register({
    id: 'prompt-enhancer',
    target: 'prompt-enhancer.button',
    order: 20,
    resolve(target) {
      const explicitId = extractProfileId(target)
      return [{
        id: 'configure-prompt',
        label: t('configurePrompt'),
        failureLabel: t('openFailed'),
        run: async () => {
          const opened = await openPromptConfiguration(ctx, navigation, explicitId ?? readActiveProfileId(form))
          return opened
        },
      }]
    },
  }), 'prompt-enhancer: configure prompt menu'))
}
