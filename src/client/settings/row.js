import React, { useState } from 'react'
import { ChevronIcon } from '../icons.js'
import { Styles } from '../styles.js'
import { Notice } from './components.js'
import { activeProfileName } from './helpers.js'
import { useConfig } from './hooks.js'

const h = React.createElement

/** One General-settings row for the prompt-enhancement page. */
export function PromptSettingsRow({ form, openPage, t }) {
  const snapshot = useConfig(form)
  const [failed, setFailed] = useState(false)
  const current = snapshot.value === undefined ? t('loading') : activeProfileName(snapshot.value, t)
  return h('div', { className: 'dsh-pe-settings-row' },
    h(Styles),
    h('button', {
      type: 'button',
      className: 'dsh-pe-settings-link',
      onClick: () => {
        setFailed(false)
        try {
          const opened = openPage()
          if (opened && typeof opened.catch === 'function') opened.catch(() => setFailed(true))
        } catch { setFailed(true) }
      },
    },
    h('span', { className: 'dsh-pe-settings-text' },
      h('span', { className: 'dsh-pe-settings-title' }, t('settingsRow')),
      h('span', { className: 'dsh-pe-settings-desc' }, t('settingsRowDescription'))),
    h('span', { className: 'dsh-pe-settings-value' },
      h('span', null, `${t('currentProfile')}: `, h('span', { className: 'dsh-pe-settings-value-name' }, current)),
      h(ChevronIcon))),
    failed ? h(Notice, { kind: 'error' }, t('openFailed')) : null)
}
