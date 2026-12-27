import { Config, Fn } from './initialization/config'
import { createConsumer, createProducer } from './initialization/factories'
import { Consumer } from './interfaces'
import { ConfigurationError } from './initialization/exception'

type ConfigFactory<This, P extends unknown[]> = (instance: This) => Config<P>

type Method<This, P extends unknown[]> = (
  this: This,
  ...params: P
) => void | Promise<void>

type MethodParameters<T, K extends keyof T> = T[K] extends (
  ...params: infer P
) => unknown
  ? P
  : never

/**
 * A method decorator that works both with TypeScript's standard (TC39)
 * decorators and with legacy `experimentalDecorators`.
 * The types of `this` and of the method parameters are inferred from the
 * decorated method.
 */
export type QueueDecorator<This, P extends unknown[]> = (
  valueOrPrototype: Method<This, P> | This,
  contextOrName:
    ClassMethodDecoratorContext<This, Method<This, P>> | string | symbol,
  descriptor?: { value?: (...params: P) => unknown },
  // The two decorator modes expect different return types, so only `any` fits both.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
) => any

type ErasedMethod = Fn<unknown[]>
type ErasedConfigFactory = (instance: object) => Config<unknown[]>

type Registration = {
  method: ErasedMethod
  configFactory: ErasedConfigFactory
}

function getOrCreate<K extends object, V>(
  map: WeakMap<K, V>,
  key: K,
  create: () => V,
): V {
  let value = map.get(key)
  if (value === undefined) {
    value = create()
    map.set(key, value)
  }
  return value
}

/** Original methods and their configs, by class prototype and method name. */
const REGISTRATIONS = new WeakMap<object, Map<string, Registration>>()

function registrationsOf(prototype: object) {
  return getOrCreate(
    REGISTRATIONS,
    prototype,
    () => new Map<string, Registration>(),
  )
}

/**
 * Replaces the decorated method with a publisher. The original method is passed to consumers
 * instantiated with getConsumerFromInstanceMethod or getConsumersFromInstance.
 *
 * Types are inferred from the decorated method:
 *
 * ```ts
 * @Queue((self) => ({ backend: { type: 'sqs', queueUrl: self.queueUrl } }))
 * async doSomething(my: string, arg: number) {}
 * ```
 * @param configFactory
 */
export function Queue<This, P extends unknown[]>(
  configFactory: ConfigFactory<This, P>,
): QueueDecorator<This, P>
/**
 * @deprecated The explicit type arguments are no longer needed: write
 * `@Queue((self) => ...)` and the types are inferred from the decorated method.
 */
export function Queue<
  T extends object,
  K extends keyof T & string = keyof T & string,
>(
  configFactory: ConfigFactory<T, MethodParameters<T, K>>,
): QueueDecorator<T, MethodParameters<T, K>>
export function Queue(
  configFactory: ErasedConfigFactory,
): QueueDecorator<object, unknown[]> {
  const configs = new WeakMap<object, Config<unknown[]>>()
  const configOf = (instance: object) =>
    getOrCreate(configs, instance, () => configFactory(instance))

  const register = (
    prototype: object,
    methodName: string,
    method: ErasedMethod,
  ) => {
    registrationsOf(prototype).set(methodName, {
      method,
      configFactory: configOf,
    })
  }

  const createPublisher = (instance: object, method: ErasedMethod) => {
    const producer = createProducer(method.bind(instance), configOf(instance))
    return (...params: unknown[]) => producer.publish(...params)
  }

  const decorateStandard = (
    method: ErasedMethod,
    context: ClassMethodDecoratorContext<object, Method<object, unknown[]>>,
  ) => {
    // Checked at runtime too: plain JavaScript callers have no types
    const kind: string = context.kind
    if (kind !== 'method' || context.static) {
      throw new ConfigurationError('@Queue can only decorate instance methods')
    }
    const methodName = String(context.name)
    const publishers = new WeakMap<
      object,
      (...params: unknown[]) => Promise<void>
    >()

    context.addInitializer(function (this: unknown) {
      register(Object.getPrototypeOf(this) as object, methodName, method)
    })

    return function (this: object, ...params: unknown[]) {
      const publisher = getOrCreate(publishers, this, () =>
        createPublisher(this, method),
      )
      return publisher(...params)
    }
  }

  const decorateLegacy = (prototype: object, methodName: string) => {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, methodName)
    const method: unknown = descriptor?.value

    if (typeof method !== 'function') {
      throw new ConfigurationError(
        `No descriptor found for method ${methodName}`,
      )
    }

    register(prototype, methodName, method as ErasedMethod)

    return {
      get(this: object) {
        const publisher = createPublisher(this, method as ErasedMethod)

        Object.defineProperty(this, methodName, {
          value: publisher,
          enumerable: false,
          configurable: false,
          writable: false,
        })

        return publisher
      },
    }
  }

  return (valueOrPrototype, contextOrName) =>
    typeof contextOrName === 'object'
      ? decorateStandard(valueOrPrototype as ErasedMethod, contextOrName)
      : decorateLegacy(valueOrPrototype, String(contextOrName))
}

const CONSUMERS = new WeakMap<object, Map<string, Consumer>>()

function consumerFor(instance: object, method: string): Consumer {
  const consumers = getOrCreate(
    CONSUMERS,
    instance,
    () => new Map<string, Consumer>(),
  )
  let consumer = consumers.get(method)

  if (!consumer) {
    const registration = registrationsOf(
      Object.getPrototypeOf(instance) as object,
    ).get(method)

    if (!registration) {
      throw new ConfigurationError(`No subscriber found for method ${method}`)
    }

    consumer = createConsumer(
      registration.method.bind(instance),
      registration.configFactory(instance),
    )
    consumers.set(method, consumer)
  }

  return consumer
}

/**
 * Returns a consumer for a method decorated with @Queue() on the given instance.
 * @param instance
 * @param method
 */
export function getConsumerFromInstanceMethod<
  T extends object,
  // Kept so that explicit type arguments from older versions still compile
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  K extends keyof T & string = keyof T & string,
>(instance: T, method: K): Consumer {
  return consumerFor(instance, method)
}

/**
 * Returns an array of consumers for all methods decorated with @Queue() on the given instance.
 * @param instance
 */
export function getConsumersFromInstance(instance: object): Consumer[] {
  const prototype = Object.getPrototypeOf(instance) as object
  return Array.from(registrationsOf(prototype).keys(), (method) =>
    consumerFor(instance, method),
  )
}
