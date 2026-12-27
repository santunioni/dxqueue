import { Config, Fn } from './initialization/config'
import { createConsumer, createProducer } from './initialization/factories'
import { Consumer } from './interfaces'
import { ConfigurationError } from './initialization/exception'

/**
 * A WeakMap that returns a default value when the key is not found.
 */
class DefaultWeakMap<K extends object, V> extends WeakMap<K, V> {
  constructor(private readonly defaultFactory: () => V) {
    super()
  }

  override get(key: K): V {
    if (!this.has(key)) {
      this.set(key, this.defaultFactory())
    }
    return super.get(key)!
  }
}

/**
 * Wrap a single-argument function in a memoization layer.
 * @param func
 */
function memoizeeSingleArgument<I, R>(
  func: (instance: I) => R,
): (intance: I) => R {
  const cache = new Map<I, R>()
  return function (i: I) {
    let result = cache.get(i)
    if (!result) {
      result = func(i)
      cache.set(i, result)
    }
    return result
  }
}

type ConfigFactory<T, P extends unknown[]> = (instance: T) => Config<P>

type DecoratedClassMethod<T extends object, K extends keyof T & string> =
  T[K] extends Fn<any[]> ? T[K] : never

type QueueDecoratorParams<
  T extends object,
  K extends keyof T & string,
> = Parameters<DecoratedClassMethod<T, K>>

type Method<This, P extends unknown[]> = (
  this: This,
  ...params: P
) => void | Promise<void>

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
) => any

const ORIGINAL_CLASS_DESCRIPTORS = new DefaultWeakMap<
  object,
  Map<
    string,
    {
      value: any
      configFactory: ConfigFactory<any, any>
    }
  >
>(() => new Map())

const PUBLISHERS_BY_INSTANCE = new DefaultWeakMap<
  object,
  Map<string, (...args: any[]) => Promise<void>>
>(() => new Map())

function isStandardDecoratorContext(
  value: unknown,
): value is ClassMethodDecoratorContext {
  return typeof value === 'object' && value !== null && 'kind' in value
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
  configFactory: ConfigFactory<T, QueueDecoratorParams<T, K>>,
): QueueDecorator<T, QueueDecoratorParams<T, K>>
export function Queue(
  configFactory: ConfigFactory<any, any>,
): QueueDecorator<any, any> {
  const cachedConfigFactory = memoizeeSingleArgument(configFactory)

  return function (valueOrPrototype: any, contextOrName: any): any {
    if (isStandardDecoratorContext(contextOrName)) {
      return decorateStandard(valueOrPrototype, contextOrName)
    }
    return decorateLegacy(valueOrPrototype, contextOrName)
  }

  function register(prototype: object, methodName: string, original: any) {
    ORIGINAL_CLASS_DESCRIPTORS.get(prototype).set(methodName, {
      value: original,
      configFactory: cachedConfigFactory,
    })
  }

  function createPublisher(instance: any, original: any) {
    const config = cachedConfigFactory(instance)
    const producer = createProducer(original?.bind(instance), config)
    return (...args: any) => producer.publish(...args)
  }

  function decorateStandard(
    original: (...args: any[]) => any,
    context: ClassMethodDecoratorContext,
  ) {
    if (context.kind !== 'method' || context.static) {
      throw new ConfigurationError('@Queue can only decorate instance methods')
    }
    const methodName = String(context.name)

    context.addInitializer(function (this: any) {
      register(this.constructor.prototype, methodName, original)
    })

    return function (this: any, ...args: any[]) {
      const publishers = PUBLISHERS_BY_INSTANCE.get(this)
      let publisher = publishers.get(methodName)
      if (!publisher) {
        publisher = createPublisher(this, original)
        publishers.set(methodName, publisher)
      }
      return publisher(...args)
    }
  }

  function decorateLegacy(clsPrototype: object, methodName: string) {
    const descriptor = Object.getOwnPropertyDescriptor(clsPrototype, methodName)

    if (!descriptor) {
      throw new ConfigurationError(
        `No descriptor found for method ${methodName}`,
      )
    }

    register(clsPrototype, methodName, descriptor.value)

    return {
      get() {
        const publisher = createPublisher(this, descriptor.value)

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
}

const METHOD_CONSUMERS_BY_INSTANCE = new DefaultWeakMap<
  any,
  Map<string, Consumer>
>(() => new Map())

/**
 * Returns a consumer for a method decorated with @Queue() on the given instance.
 * @param instance
 * @param method
 */
export function getConsumerFromInstanceMethod<
  T extends object,
  K extends keyof T & string = keyof T & string,
>(instance: T, method: K): Consumer {
  let consumer = METHOD_CONSUMERS_BY_INSTANCE.get(instance).get(method)

  if (!consumer) {
    const descriptor = ORIGINAL_CLASS_DESCRIPTORS.get(
      instance.constructor.prototype,
    ).get(method)

    if (!descriptor) {
      throw new ConfigurationError(`No subscriber found for method ${method}`)
    }

    consumer = createConsumer(
      descriptor.value.bind(instance),
      descriptor.configFactory(instance),
    )

    METHOD_CONSUMERS_BY_INSTANCE.get(instance).set(method, consumer)
  }

  return consumer
}

/**
 * Returns an array of consumers for all methods decorated with @Queue() on the given instance.
 * @param instance
 */
export function getConsumersFromInstance(instance: any): Consumer[] {
  return Array.from(
    ORIGINAL_CLASS_DESCRIPTORS.get(instance.constructor.prototype).keys(),
  ).map((method) => getConsumerFromInstanceMethod(instance, method))
}
