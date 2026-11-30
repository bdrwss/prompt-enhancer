import React from 'react'
import { DEFAULT_PROFILE_ID } from '../../profiles.js'
import { ChevronDownIcon, DownloadIcon, EditIcon, PlayIcon, PlusIcon, PromptLogoIcon, TrashIcon, UploadIcon } from '../icons.js'
import { Styles } from '../styles.js'
import { CustomEditor, DefaultEditor, Notice, ProfilePreviewPanel, ProfileSummaryCard } from './components.js'
import { profileName } from './helpers.js'
import { downloadTextFile } from './transfer.js'
import { usePreviewRunner } from './use-preview.js'
import { PENDING_PROFILE_VALUE, useProfileEditor } from './use-profile-editor.js'

const h = React.createElement

export { PENDING_PROFILE_VALUE }

/** The Prompt enhancement settings section. */
export function ProfileSettingsPage({ form, navigation, listModels, draftStore, t, preview }) {
  const {
    snapshot, value, active, profiles, activeProfile, activeExists,
    models, loadModels, busy, notice, error,
    detailsOpen, promptOpen, confirmDelete,
    draft, dirty, writable, validation, isCreating,
    addDisabled, addTitle, showModelStatus, showDetailsToggle,
    readOnlyNotice, hasNotices, pendingLabel,
    actions,
  } = useProfileEditor({ form, navigation, draftStore, listModels, t })
  const previewRunner = usePreviewRunner({ preview, t, resetKey: active })

  const importInput = React.useRef(null)
  const onExport = () => {
    const payload = actions.exportProfiles()
    if (payload !== undefined) downloadTextFile(payload.filename, payload.text)
  }
  const onImportFile = event => {
    const input = event.target
    const file = input.files?.[0]
    if (file === undefined) return
    void (async () => {
      try {
        await actions.importProfiles(await file.text())
      } catch {
        actions.reportError(t('importFailed'))
      } finally {
        input.value = ''
      }
    })()
  }

  const body = value === undefined
    ? h('div', { className: 'dsh-pe-loading' },
      snapshot.status === 'unavailable' ? t('unavailable') : t('loading'))
    : h(React.Fragment, null,
      h('div', { className: 'dsh-pe-header' },
        h('div', { className: 'dsh-pe-header-icon' }, h(PromptLogoIcon, { size: 26 })),
        h('div', { className: 'dsh-pe-head' },
          h('h2', null, t('settingsNav')),
          h('p', null, t('settingsDescription')))),
      h('div', { className: 'dsh-pe-panel' },
        h('div', { className: 'dsh-pe-panel-head' },
          h('div', { className: 'dsh-pe-head' },
            h('strong', null, t('profileList')),
            h('p', null, t('profileSummary'))),
          h('div', { className: 'dsh-pe-panel-controls' },
            h('div', { className: 'dsh-pe-select-wrap' },
              h('select', {
                id: 'dsh-pe-profile-select',
                className: 'dsh-pe-profile-select',
                'aria-label': t('profileList'),
                value: isCreating ? PENDING_PROFILE_VALUE : active,
                disabled: busy || !writable,
                onChange: event => { void actions.selectProfile(event.target.value) },
              },
              !activeExists ? h('option', { value: active, disabled: true }, t('invalidActiveOption')) : null,
              h('option', { value: DEFAULT_PROFILE_ID }, t('defaultProfile')),
              profiles.map(profile => h('option', { key: profile.id, value: profile.id }, profileName(profile))),
              isCreating ? h('option', { value: PENDING_PROFILE_VALUE }, pendingLabel) : null),
              h('span', { className: 'dsh-pe-select-chevron', 'aria-hidden': true }, h(ChevronDownIcon))),
            h('button', {
              id: 'dsh-pe-export-profiles',
              type: 'button',
              className: 'dsh-pe-icon-btn',
              disabled: busy || profiles.length === 0,
              'aria-label': t('exportProfiles'),
              title: profiles.length === 0 ? t('exportEmpty') : t('exportProfiles'),
              onClick: onExport,
            }, h(DownloadIcon)),
            h('button', {
              id: 'dsh-pe-import-profiles',
              type: 'button',
              className: 'dsh-pe-icon-btn',
              disabled: busy || !writable || isCreating,
              'aria-label': t('importProfiles'),
              title: isCreating ? t('importWhileEditing') : (writable ? t('importProfiles') : t('readOnly')),
              onClick: () => { importInput.current?.click?.() },
            }, h(UploadIcon)),
            h('input', {
              id: 'dsh-pe-import-file',
              type: 'file',
              accept: 'application/json,.json',
              style: { display: 'none' },
              onChange: onImportFile,
              tabIndex: -1,
              'aria-hidden': true,
            }),
            showDetailsToggle ? h('button', {
              type: 'button',
              id: 'dsh-pe-edit-profile',
              className: 'dsh-pe-icon-btn',
              'aria-expanded': detailsOpen,
              'aria-controls': 'dsh-pe-profile-editor',
              'aria-label': detailsOpen ? t('collapseDetails') : t('details'),
              title: detailsOpen ? t('collapseDetails') : t('details'),
              onClick: actions.toggleDetails,
            }, h(EditIcon)) : null,
            !isCreating && activeExists && active !== DEFAULT_PROFILE_ID ? h('button', {
              type: 'button',
              className: `dsh-pe-icon-btn dsh-pe-icon-btn-danger${confirmDelete === active ? ' dsh-pe-icon-btn-danger-confirm' : ''}`,
              disabled: busy || !writable || dirty,
              title: dirty ? t('deleteDirtyNote') : (confirmDelete === active ? t('confirmDelete') : t('deleteProfile')),
              'aria-label': confirmDelete === active ? t('confirmDelete') : t('deleteProfile'),
              onClick: () => { void actions.requestDelete() },
            }, h(TrashIcon)) : null,
            h('button', {
              id: 'dsh-pe-add-profile',
              type: 'button',
              className: 'dsh-pe-icon-btn',
              disabled: addDisabled,
              'aria-label': addDisabled ? addTitle : t('addProfile'),
              title: addTitle,
              onClick: () => { actions.addProfile() },
            }, h(PlusIcon)),
            h('button', {
              id: 'dsh-pe-preview-toggle',
              type: 'button',
              className: `dsh-pe-icon-btn${previewRunner.open ? ' dsh-pe-icon-btn-primary' : ''}`,
              disabled: busy || isCreating,
              'aria-expanded': previewRunner.open,
              'aria-controls': 'dsh-pe-preview',
              'aria-label': previewRunner.open ? t('previewClose') : t('previewOpen'),
              title: isCreating ? t('previewWhileEditing') : (previewRunner.open ? t('previewClose') : t('previewOpen')),
              onClick: previewRunner.toggle,
            }, h(PlayIcon)))),
        showModelStatus ? h('div', { className: 'dsh-pe-model-status' },
          models.status === 'loading' ? h('span', { className: 'dsh-pe-hint' }, t('modelsLoading')) : null,
          models.status === 'error' ? h(React.Fragment, null,
            h('span', { className: 'dsh-pe-hint dsh-pe-hint-warn' }, t('modelsFailed')),
            h('button', { type: 'button', className: 'dsh-pe-btn', onClick: () => { void loadModels() } }, t('retryModels'))) : null,
          models.status === 'ready' && models.routes.length === 0 ? h('span', { className: 'dsh-pe-hint' }, t('noModelsHint')) : null) : null,
        detailsOpen ? null : h(ProfileSummaryCard, {
          t, profile: activeProfile, active, activeExists, isCreating,
          routes: models.routes, modelsStatus: models.status,
        }),
        !isCreating && !activeExists
          ? h('div', { className: 'dsh-pe-editor' },
            h('p', { className: 'dsh-pe-hint dsh-pe-hint-warn' }, t('invalidActiveHint')))
          : !detailsOpen
            ? null
            : isCreating
              ? h(CustomEditor, {
                t, draft, writable, busy, dirty: true, isCreating: true,
                validation: draft === undefined ? null : validation,
                routes: models.routes, modelsStatus: models.status,
                promptOpen,
                onUpdate: actions.updateDraft,
                onSave: () => { void actions.save() },
                onDiscard: actions.discard,
                onCancelCreate: actions.cancelCreate,
                onTogglePrompt: actions.togglePrompt,
              })
              : active === DEFAULT_PROFILE_ID
                ? h(DefaultEditor, { t, promptOpen, setPromptOpen: actions.togglePrompt })
                : h(CustomEditor, {
                  t, draft, writable, busy, dirty, isCreating: false,
                  validation: draft === undefined ? null : validation,
                  routes: models.routes, modelsStatus: models.status,
                  promptOpen,
                  onUpdate: actions.updateDraft,
                  onSave: () => { void actions.save() },
                  onDiscard: actions.discard,
                  onCancelCreate: actions.cancelCreate,
                  onTogglePrompt: actions.togglePrompt,
                })),
        previewRunner.open ? h(ProfilePreviewPanel, {
          t,
          sample: previewRunner.sample,
          state: previewRunner.state,
          onChange: previewRunner.setSample,
          onRun: () => { void previewRunner.run() },
          onCancel: previewRunner.cancel,
        }) : null,
      hasNotices ? h('div', { className: 'dsh-pe-notices' },
        !activeExists ? h(Notice, { kind: 'warn' }, t('invalidActive')) : null,
        readOnlyNotice ? h(Notice, { kind: 'warn' }, t('readOnly')) : null,
        error !== undefined ? h(Notice, { kind: 'error' }, error) : null,
        notice !== undefined ? h(Notice, { kind: 'ok' }, notice.text) : null) : null)

  return h('div', { className: 'dsh-pe-settings-page', 'aria-busy': busy },
    h(Styles),
    body)
}
