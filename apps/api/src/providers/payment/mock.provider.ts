import { randomUUID } from 'node:crypto';
import type { ChargeInput, ChargeResult, PaymentProvider } from './types.js';

// Results by idempotency key, like a real gateway keeps them.
const seen = new Map<string, Promise<ChargeResult>>();

/**
 * Sandbox provider. Mirrors how real gateways expose test cards:
 * a specific token always fails, everything else succeeds. A repeated
 * idempotency key returns the first result without charging again.
 */
export const mockPaymentProvider: PaymentProvider = {
  name: 'mock',

  charge(input: ChargeInput): Promise<ChargeResult> {
    const earlier = seen.get(input.idempotencyKey);
    if (earlier) return earlier;

    const result = chargeOnce(input);
    seen.set(input.idempotencyKey, result);
    return result;
  },
};

async function chargeOnce(input: ChargeInput): Promise<ChargeResult> {
  // Simulate network latency so the UI's loading state is real.
  await new Promise((resolve) => setTimeout(resolve, 600));

  const reference = `mock_${randomUUID()}`;

  if (input.cardToken === 'tok_decline') {
    return {
      status: 'failed',
      reference,
      failureReason: 'Card was declined',
    };
  }

  return { status: 'succeeded', reference };
}
