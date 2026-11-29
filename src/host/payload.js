import { Remote } from '@deepseek-ai/dsh-typert-protocol'

/** Keep host-only reference identities out of the model payload. */
export function enhancementPayload(request) {
  return {
    prompt: request.prompt,
    ...(request.command === undefined ? {} : { command: { name: request.command.name } }),
    ...(request.references === undefined ? {} : {
      references: request.references.map(reference => ({
        marker: reference.marker,
        label: reference.label,
        clipboardText: reference.clipboardText,
        ...(reference.appearance === undefined ? {} : { appearance: reference.appearance }),
      })),
    }),
  }
}

/** Apply the standard decorator from plain JavaScript at service construction. */
export function markRemote(instance, name) {
  Remote(name)(instance[name], {
    private: false,
    static: false,
    name,
    addInitializer(initializer) { initializer.call(instance) },
  })
}
