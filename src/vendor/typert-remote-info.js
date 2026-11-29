// Vendored from @deepseek-ai/dsh-typert-protocol 0.2.2-rc.5 (MIT).
// Keeps the browser bundle independent of ASAR-only module resolution.
/** Lazy assembly of generated Remote definitions using caller-supplied Zod; no runtime imports. */
export function createTypertRemoteInfo(spec, zod) {
  return new RemoteInfo(spec, zod)
}
class RemoteInfo {
  constructor(spec, zod) {
    this.spec = spec
    this.zod = zod
  }
  get package() { return this.spec.package }
  get descriptors() { return this.resolve().descriptors }
  get methods() { return this.resolve().methods }
  resolve() {
    if (this.index !== undefined) return this.index
    const zod = this.zod
    const descriptors = []
    const methods = Object.create(null)
    for (const [endpoint, definition] of Object.entries(this.spec.methods)) {
      const separator = endpoint.indexOf('/')
      const namespace = endpoint.slice(0, separator)
      const method = endpoint.slice(separator + 1)
      const parameters = definition.parameters.map(parameter => ({ ...parameter, wire: parameter.wire ?? parameter.name }))
      const descriptor = {
        ...definition,
        id: `${this.spec.package}#${endpoint}`,
        namespace,
        method,
        parameters,
        result: definition.result.description === undefined ? definition.result : new ResultValue(definition.result),
      }
      if (definition.invocation.kind === 'direct') {
        const inputs = []
        const direct = Object.assign(descriptor, {
          input(options) {
            const strict = options?.strict === true
            return inputs[strict ? 1 : 0] ??= new NamedInput(parameters, strict, zod)
          },
          invoke(remote, input, signal) {
            const values = parameters.map(parameter => input[parameter.wire])
            if (definition.cancellation !== undefined) values.push(signal)
            const receiver = Reflect.get(remote, namespace)
            const call = Reflect.get(receiver, method)
            return call.apply(receiver, values)
          },
        })
        methods[endpoint] = direct
      }
      descriptors.push(descriptor)
    }
    return this.index = { descriptors, methods }
  }
}
export function isTypertRemoteMethod(descriptor) {
  return descriptor.invocation.kind === 'direct' && descriptor.result.mode === 'strict'
    && 'input' in descriptor && typeof descriptor.input === 'function'
    && 'invoke' in descriptor && typeof descriptor.invoke === 'function'
}
function optional(parameter) {
  return parameter.source === 'json' && parameter.acceptsUndefined === true
}
class NamedInput {
  constructor(parameters, strict, zod) {
    this.parameters = parameters
    this.strict = strict
    this.zod = zod
  }
  codec(parameter) {
    return this.strict ? parameter.strictCodec : parameter.codec
  }
  create = () => this.schema ??= this.zod.strictObject(Object.fromEntries(this.parameters.map(parameter => {
    const value = this.codec(parameter).create()
    return [parameter.wire, optional(parameter) ? value.optional() : value.nonoptional()]
  })))
  get jsonSchema() { return this.project().jsonSchema }
  get jsonSchemaError() { return this.project().jsonSchemaError }
  project() {
    if (this.projection !== undefined) return this.projection
    const unavailable = this.parameters.find(parameter => this.codec(parameter).jsonSchema === undefined)
    if (unavailable !== undefined) {
      return this.projection = { jsonSchemaError: this.codec(unavailable).jsonSchemaError ?? `No JSON Schema for parameter ${unavailable.wire}` }
    }
    return this.projection = {
      jsonSchema: {
        type: 'object',
        properties: Object.fromEntries(this.parameters.map(parameter => [parameter.wire, {
          ...this.codec(parameter).jsonSchema,
          ...(parameter.description === undefined ? {} : { description: parameter.description }),
        }])),
        required: this.parameters.filter(parameter => !optional(parameter)).map(parameter => parameter.wire),
        additionalProperties: false,
      },
    }
  }
}
class ResultValue {
  constructor(spec) {
    this.spec = spec
  }
  get mode() { return this.spec.mode }
  get typeSymbol() { return this.spec.typeSymbol }
  get create() { return this.spec.create }
  get decode() { return this.spec.decode }
  get encode() { return this.spec.encode }
  get description() { return this.spec.description }
  get jsonSchemaError() { return this.spec.jsonSchemaError }
  get jsonSchema() {
    if (this.projection === undefined) {
      this.projection = { value: this.spec.jsonSchema === undefined ? undefined : { ...this.spec.jsonSchema, description: this.spec.description } }
    }
    return this.projection.value
  }
}
