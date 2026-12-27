import {
  getConsumerFromInstanceMethod,
  getConsumersFromInstance,
  Queue,
} from './decorator'

// Standard (TC39) decorators: no type arguments, types are inferred.
class Domain {
  constructor(
    private readonly something: (message: string, userId: number) => void,
  ) {}

  @Queue(() => ({
    backend: {
      type: 'array',
      queue: [],
    },
  }))
  public async doSomething(userId: number, message: string) {
    this.something(message, userId)
  }

  @Queue(() => ({
    backend: {
      type: 'array',
      queue: [],
    },
  }))
  public async doNothing() {}
}

// Compile-time checks: `self` and the method parameters are inferred.
export class InferenceCheck {
  constructor(private readonly queueUrl: string) {}

  @Queue((self) => ({
    backend: {
      type: 'sqs',
      queueUrl: self.queueUrl,
      createGroupId: (my, arg) => `${my.toUpperCase()}-${arg.toFixed()}`,
    },
  }))
  async doSomething(my: string, arg: number) {
    void my
    void arg
  }

  @Queue((self) => ({
    backend: {
      type: 'sqs',
      // @ts-expect-error `self` is InferenceCheck, which has no `nope`
      queueUrl: self.nope,
      // @ts-expect-error `arg` is a number
      createGroupId: (my, arg) => arg.toUpperCase(),
    },
  }))
  async wrong(my: string, arg: number) {
    void my
    void arg
  }
}

describe('decorator', () => {
  it('should not call performExpensiveWork directly', async () => {
    // Given a method is decorated with @Queue
    const performExpensiveWork = jest.fn()
    const domain = new Domain(performExpensiveWork)

    // When the method is called
    await domain.doSomething(1, 'test')

    // Then method code should not be executed
    expect(performExpensiveWork).toHaveBeenCalledTimes(0)
  })

  it('should call performExpensiveWork when consume', async () => {
    // Given a method decorated with @Queue is called
    const performExpensiveWork = jest.fn()
    const domain = new Domain(performExpensiveWork)
    await domain.doSomething(1, 'test')

    // When the consumer is executed
    const consumer = getConsumerFromInstanceMethod(domain, 'doSomething')
    await consumer.consume()

    // Then method code should be executed
    expect(performExpensiveWork).toHaveBeenCalledTimes(1)
    expect(performExpensiveWork).toHaveBeenCalledWith('test', 1)
  })

  it('should keep separate queues per instance', async () => {
    // Given two instances
    const first = jest.fn()
    const second = jest.fn()
    const a = new Domain(first)
    const b = new Domain(second)

    // When only the first one is called and both consume
    await a.doSomething(1, 'a')
    await getConsumerFromInstanceMethod(a, 'doSomething').consume()
    await getConsumerFromInstanceMethod(b, 'doSomething').consume()

    // Then only the first instance ran its method
    expect(first).toHaveBeenCalledWith('a', 1)
    expect(second).not.toHaveBeenCalled()
  })

  it('should find 2 subscribers on the class with 2 decorated methods', () => {
    expect(getConsumersFromInstance(new Domain(jest.fn()))).toHaveLength(2)
  })

  it('should not find any subscribers on a class with no decorated methods', () => {
    expect(getConsumersFromInstance(new Set())).toHaveLength(0)
  })
})
