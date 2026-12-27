import { Config, Fn, parseMessageConfig } from './config'
import { Consumer, Publisher } from '../interfaces'
import { MockedConsumer, MockedPublisher } from '../backends/mock'
import { ArrayPollerConsumer, ArrayPusherProducer } from '../backends/array'
import { ConfigurationError } from './exception'

function shouldBypassQueueBackendBecauseConfiguredEnvironmentVariable() {
  const value = process.env['DXQUEUE_BYPASS_QUEUE_BACKEND']
  return !!value && value !== 'false' && value !== '0'
}

/**
 * Loaded lazily: @aws-sdk/client-sqs is only needed for this backend.
 */
function loadSqsBackend(): typeof import('../backends/sqs') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../backends/sqs') as typeof import('../backends/sqs')
}

export function createConsumer<P extends unknown[]>(
  func: Fn<P>,
  config: Config<P>,
): Consumer {
  if (shouldBypassQueueBackendBecauseConfiguredEnvironmentVariable()) {
    return new MockedConsumer()
  }

  const messageConfig = parseMessageConfig(config.message ?? {})

  switch (config.backend.type) {
    case 'sqs':
      return new (loadSqsBackend().SqsConsumer)(
        func,
        messageConfig,
        config.backend,
      )
    case 'array':
      return new ArrayPollerConsumer(func, messageConfig, config.backend)
  }

  // Reachable from plain JavaScript with a wrong config
  throw new ConfigurationError('Invalid backend type')
}

export function createProducer<P extends unknown[]>(
  func: Fn<P>,
  config: Config<P>,
): Publisher<P> {
  const messageConfig = parseMessageConfig(config.message ?? {})

  if (shouldBypassQueueBackendBecauseConfiguredEnvironmentVariable()) {
    return new MockedPublisher(func, messageConfig)
  }

  switch (config.backend.type) {
    case 'sqs':
      return new (loadSqsBackend().SqsProducer)(messageConfig, config.backend)
    case 'array':
      return new ArrayPusherProducer(messageConfig, config.backend)
  }

  // Reachable from plain JavaScript with a wrong config
  throw new ConfigurationError('Invalid backend type')
}
