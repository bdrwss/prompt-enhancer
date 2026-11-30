# PromptCraft

Adds a sparkle button to the right side of the composer, shown only while the draft contains text worth enhancing. The default profile uses the current session model and rewrites the draft to be clearer and more complete while preserving the original intent, language, paths, code, and explicit constraints; custom profiles can use independent model parameters.

Plain prompts, slash-command arguments, and drafts with structured references can all be enhanced. Commands and references remain interactive chips and never degrade into plain text.

## Usage

1. Type a prompt, or type arguments after a slash command; structured references (files, folders, sessions) can be included.
2. Click "Enhance prompt". While running, the button shows a spinner and its tooltip says "Cancel enhancement"; clicking it aborts the request, and continuing to edit also cancels the request while keeping your new content.
3. On success a green toast confirms the enhancement was applied and reminds you that the ✦ button can undo it. The sparkle becomes an undo icon; click it to restore the original draft. Once you edit again, the button returns to the sparkle and the inline undo entry expires; the editor's native undo still works.

The plugin never auto-sends messages, never starts session tasks, and never sends attachment contents or full conversation history to the model.

## Profiles and settings

- Open "PromptCraft settings" under Settings → General, or the "PromptCraft" section in the settings navigation. The default profile preserves the original behavior: it follows the current session model, uses the adapter's default temperature and the least supported reasoning effort, and its built-in prompt is read-only.
- Switch the active profile directly from the selector in "Enhancement profiles" (takes effect immediately). The current profile is collapsed by default into a four-row summary card; click the pencil icon at the card's top-right corner to expand the editor, and click the same icon again to collapse it (saving or discarding also collapses it). The `+` button opens a new custom-profile draft immediately; it is written and activated only when you click "Save profile". Each custom profile saves its name, model, temperature, reasoning effort, and prompt independently; the Save button appears only for an unsaved new profile or unsaved edits.
- Right-click the composer's enhance button and choose "Configure prompt" to jump straight to the "PromptCraft" settings page (the current profile stays collapsed as a summary card; click the pencil icon to edit).
- For custom profiles the plugin automatically appends the input-format and command/reference marker preservation protocol, so custom prompts only describe your rewriting style and rules. If the first model output violates the marker constraints, the plugin attempts one automatic repair; the structural write-back check is never relaxed for custom profiles.
- **Export profiles** writes every custom profile to a JSON file (name, model, temperature, reasoning effort and prompt only — no credentials and no runtime ids) for backup or sharing. **Import profiles** reads that format and validates the file size (≤256 KB), profile count (≤100), format version and every field range. Import only adds profiles: duplicate names get a number suffix and ids are regenerated, so existing profiles and the active profile are never changed.
- **Try the profile**: the ▶ button in the settings header opens a preview panel. It runs one enhancement of the sample text with the saved profile; the result stays in the panel, is never written to the composer and nothing is sent. A run can be cancelled; closing the panel, switching profiles or opening an unsaved new profile stops or disables it. The default profile has no Session context here, so it previews through the Agent's configured default route.

## Command and reference protection

- **Slash commands**: only the command arguments are sent to the model; the command chip stays in the composer and the returned arguments are written back after it.
- **Structured references**: before sending, each reference is replaced with a numbered marker and its readable label is provided for semantics. The model may move markers, for example turning "analyze this `@file`" into "analyze the provided `@file`, identifying its type, structure, and purpose".
- Before writing back, every original marker is validated: each must appear exactly once, in the original order. Missing, duplicated, reordered, rewritten, or invented markers — or references replaced by plain text — reject the result with a clear notice that the draft is unchanged.
- Write-back replaces only the plain-text spans around the references; the original command and reference nodes are never deleted or rebuilt, so source, ref identity, label, validity, and interactivity are all preserved. The order of multiple references is kept while their surrounding prose can be rewritten freely.

## Draft protection

- The button is hidden for empty drafts and for drafts whose only content is a command or reference; sending, submitting, and other read-only phases never start an enhancement.
- Editing, sending, or switching sessions while a request is running cancels the old request; a stale result never overwrites the new draft.
- Slow reasoning models may take over a minute; requests wait up to 180 seconds. Clicking the spinner or continuing to edit cancels at any time.
- Empty results, truncation, tool calls, timeouts, and model errors never write back partial text.
- Image and file attachments are left untouched.

## Model and privacy

The default profile uses the current session route and the least supported reasoning effort; custom profiles use their own saved route, temperature, reasoning effort, and prompt. The plugin reuses the models and credentials already configured in DSH and stores no credentials itself. Requests contain only the command name, the enhanced arguments, and the references' readable labels and clipboard text — never editor-internal node identities, attachment contents, or full conversation history.

## Known limitations

When another plugin hosts the settings panel (for example DS Bot's settings dialog), DSH no longer exposes programmatic section navigation to third-party plugins. The composer's "Configure prompt" action then cannot locate this plugin automatically and asks you to open Settings and choose "PromptCraft" instead. The settings entry in the sidebar and the "PromptCraft settings" row under Settings → General always work.

## Interface

Every surface uses DSH theme tokens (`--dsw-alias-*`) and adapts to light and dark themes automatically. Buttons, tooltips, toasts, and the settings page animate their transitions and disable animation when the system prefers reduced motion.
