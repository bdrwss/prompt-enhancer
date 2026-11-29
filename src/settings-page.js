/**
 * Public surface for the prompt-enhancement settings feature. Kept as a thin
 * re-export so existing consumers (and the test-suite) can import every
 * settings symbol from one stable path while the implementation lives in
 * src/client/settings/*.
 */
export { createSettingsNavigation, openPromptConfiguration, openSettingsSection } from './settings-navigation.js'
export { createProfileDraftStore } from './client/settings/draft-store.js'
export { SettingsSectionIcon, Notice, Field } from './client/settings/components.js'
export { PromptSettingsRow } from './client/settings/row.js'
export { ProfileSettingsPage } from './client/settings/page.js'
export { registerPromptSettings } from './client/settings/register.js'
export { settingsZh, settingsEn } from './client/locale.js'
