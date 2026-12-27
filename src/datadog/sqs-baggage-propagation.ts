import tracer from 'dd-trace'
import { Message } from '@aws-sdk/client-sqs'
import SpanContext from 'opentracing/lib/span_context'

type DataDogWrapper = <T>(message: Message, fn: () => T) => T

export function createDatadogTracerSqsMessageProcessorWrapper(
  name: string,
): DataDogWrapper {
  return (message, fn) =>
    consumeSqsMessageWithDatadogTracingActivated(name, message, fn)
}

export function consumeSqsMessageWithDatadogTracingActivated<T>(
  name: string,
  message: Message,
  fn: () => T,
): T {
  const parent = extractParentContextFromSqsMessage(message)
  // Without a parent, leave childOf out so dd-trace uses the active span
  return tracer.trace(name, parent ? { childOf: parent } : {}, fn)
}

export function extractParentContextFromSqsMessage(
  message: Pick<Message, 'MessageAttributes' | 'Body'>,
): SpanContext | undefined {
  return (
    extractParentContextFromMessageAttributes(message) ??
    extractParentContextFromMessageSentBySNSWithRawMessageDeliveryDisabled(
      message,
    )
  )
}

function extractParentContextFromMessageAttributes(
  message: Pick<Message, 'MessageAttributes'>,
): SpanContext | undefined {
  const attribute = message.MessageAttributes?.['_datadog']

  if (attribute?.DataType === 'String' && attribute.StringValue) {
    const headers: unknown = JSON.parse(attribute.StringValue)
    const parentSpanContext = tracer.extract('http_headers', headers)
    if (parentSpanContext) {
      return parentSpanContext
    }
  }

  if (attribute?.DataType === 'Binary' && attribute.BinaryValue) {
    const baggage: unknown = JSON.parse(attribute.BinaryValue.toString())
    console.log({ baggage })
    const parentSpanContext = tracer.extract('text_map', baggage)
    if (parentSpanContext) {
      return parentSpanContext
    }
  }

  return undefined
}

function extractParentContextFromMessageSentBySNSWithRawMessageDeliveryDisabled(
  message: Pick<Message, 'Body'>,
): SpanContext | undefined {
  if (!message.Body) {
    return undefined
  }

  // Parsed from the wire, so nothing is guaranteed
  const messageBody = JSON.parse(
    message.Body,
  ) as Partial<SNSMessageWithRawContentDeliveryDisabled>

  if (
    messageBody.Type !== 'Notification' ||
    !messageBody.TopicArn ||
    !messageBody.MessageAttributes
  ) {
    return undefined
  }

  const attribute = messageBody.MessageAttributes['_datadog']

  if (attribute?.Type === 'String' && attribute.Value) {
    const headers: unknown = JSON.parse(attribute.Value)
    const parentSpanContext = tracer.extract('http_headers', headers)
    if (parentSpanContext) {
      return parentSpanContext
    }
  }

  if (attribute?.Type === 'Binary' && attribute.Value) {
    const baggage: unknown = JSON.parse(
      Buffer.from(attribute.Value, 'base64').toString(),
    )
    console.log({ baggage })
    const parentSpanContext = tracer.extract('text_map', baggage)
    if (parentSpanContext) {
      return parentSpanContext
    }
  }

  return undefined
}

type SNSMessageWithRawContentDeliveryDisabled = {
  Type: 'Notification'
  TopicArn: string
  Message: string
  MessageAttributes: SNSMessageAttributesWithRawContentDeliveryDisabled
}

type SNSMessageAttributesWithRawContentDeliveryDisabled = Record<
  string,
  | {
      Type: 'String'
      Value: string
    }
  | {
      Type: 'Binary'
      Value: string
    }
>
