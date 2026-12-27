import {
  DeleteMessageCommand,
  Message,
  ReceiveMessageCommand,
  SendMessageCommand,
  SendMessageCommandInput,
  SQSClient,
} from '@aws-sdk/client-sqs'
import { FifoBatchProcessor } from '../strategies/fifo'
import { StandardBatchProcessor } from '../strategies/standard'
import {
  Consumer,
  DXQueueMessage,
  BatchProcessor,
  Publisher,
} from '../interfaces'
import { SQSBackendConfig } from './sqs.config'
import { Fn, MessageConfig } from '../initialization/config'
import { ConfigurationError } from '../initialization/exception'

export class SqsConsumer<P extends unknown[]> implements Consumer {
  private readonly sqs: SQSClient

  private readonly isFifo: boolean
  private readonly batchProcessor: BatchProcessor

  constructor(
    private readonly processPayload: Fn<P>,
    private readonly messageConfig: MessageConfig<P>,
    private readonly backendConfig: SQSBackendConfig<P>,
  ) {
    this.sqs = backendConfig.sqsClient ?? new SQSClient({})
    this.isFifo = backendConfig.queueUrl.endsWith('.fifo')
    this.batchProcessor = this.isFifo
      ? new FifoBatchProcessor()
      : new StandardBatchProcessor()
  }

  /**
   * Consume messages from the queue
   * @returns the number of messages consumed
   */
  async consume(): Promise<void> {
    try {
      const { Messages } = await this.sqs.send(
        new ReceiveMessageCommand({
          QueueUrl: this.backendConfig.queueUrl,
          MaxNumberOfMessages: this.backendConfig.maxNumberOfMessages,
          WaitTimeSeconds: this.backendConfig.waitTimeSeconds,
          VisibilityTimeout: this.backendConfig.visibilityTimeoutSeconds,
          // Deprecated in newer SDKs, but older SDK versions (allowed by the
          // peer dependency range) only know this name.
          // eslint-disable-next-line @typescript-eslint/no-deprecated
          AttributeNames: ['All'],
          MessageAttributeNames: ['All'],
        }),
      )

      if (!Messages) {
        return
      }

      const messages = Messages.map(
        (message) =>
          new DXQueueMessageSQSWrapper<P>(
            this.processPayload,
            this.messageConfig,
            this.backendConfig,
            this.sqs,
            message,
          ),
      )

      await this.batchProcessor.processMessages(messages)
    } catch (error) {
      if (this.backendConfig.onReceiveMessageError) {
        await this.backendConfig.onReceiveMessageError(error)
      } else {
        console.error(error)
      }
      await new Promise((resolve) =>
        setTimeout(resolve, 1000 * (this.backendConfig.waitTimeSeconds ?? 5)),
      )
    }
  }
}

class DXQueueMessageSQSWrapper<P extends unknown[]> implements DXQueueMessage {
  readonly groupId: string | undefined

  constructor(
    private readonly processPayload: Fn<P>,
    private readonly messageConfig: MessageConfig<P>,
    private readonly backendConfig: SQSBackendConfig<P>,
    private readonly sqs: SQSClient,
    private readonly message: Message,
  ) {
    this.groupId = message.Attributes?.MessageGroupId
  }

  async process(): Promise<void> {
    if (this.backendConfig.consumerWrapper) {
      await this.backendConfig.consumerWrapper(this.message, () =>
        this._process(),
      )
    } else {
      await this._process()
    }
  }

  private async _process(): Promise<void> {
    await this.processPayload(
      ...this.messageConfig.decode(this.message.Body ?? ''),
    )
    await this.sqs.send(
      new DeleteMessageCommand({
        QueueUrl: this.backendConfig.queueUrl,
        ReceiptHandle: this.message.ReceiptHandle,
      }),
    )
  }

  async error(error: Error) {
    if (this.backendConfig.consumerWrapper) {
      await this.backendConfig.consumerWrapper(this.message, () =>
        this._error(error),
      )
    } else {
      await this._error(error)
    }
  }

  private async _error(error: Error) {
    await this.backendConfig.onProcessingError?.({
      message: this.message,
      error,
      params: this.messageConfig.decode(this.message.Body ?? ''),
    })
  }
}

export class SqsProducer<P extends unknown[]> implements Publisher<P> {
  private readonly sqs: SQSClient

  private readonly createSendMessageCommandInput: (
    params: P,
  ) => SendMessageCommandInput

  constructor(
    private readonly messageConfig: MessageConfig<P>,
    private readonly backendConfig: SQSBackendConfig<P>,
  ) {
    this.sqs = backendConfig.sqsClient ?? new SQSClient({})
    const isFifo = backendConfig.queueUrl.endsWith('.fifo')

    if (isFifo) {
      const createGroupId = backendConfig.createGroupId

      if (!createGroupId) {
        throw new ConfigurationError('SQS fifo queue requires createGroupId.')
      }

      if (this.backendConfig.delaySeconds) {
        throw new ConfigurationError(
          'SQS fifo queue does not support per-message delaySeconds.',
        )
      }

      this.createSendMessageCommandInput = (params: P) => ({
        MessageBody: this.messageConfig.encode(params),
        QueueUrl: this.backendConfig.queueUrl,
        MessageDeduplicationId: this.backendConfig.createDeduplicationId?.(
          ...params,
        ),
        MessageGroupId: createGroupId(...params),
        MessageAttributes: this.backendConfig.createMessageAttributes?.(
          ...params,
        ),
      })
    } else {
      this.createSendMessageCommandInput = (params: P) => ({
        MessageBody: this.messageConfig.encode(params),
        QueueUrl: this.backendConfig.queueUrl,
        DelaySeconds: this.backendConfig.delaySeconds,
        MessageAttributes: this.backendConfig.createMessageAttributes?.(
          ...params,
        ),
      })
    }
  }

  async publish(...params: P) {
    const sendMessageCommandInput = this.createSendMessageCommandInput(params)

    const output = await this.sqs.send(
      new SendMessageCommand(sendMessageCommandInput),
    )

    await this.backendConfig.onMessageSent?.({
      output,
      params,
      input: sendMessageCommandInput,
    })
  }
}
