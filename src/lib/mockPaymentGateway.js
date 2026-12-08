import { DomainError } from '../domain/errors.js';

export async function charge({ decline = false } = {}) {
  if (typeof decline !== 'boolean') {
    throw new DomainError('VALIDATION', 'decline must be a boolean');
  }

  return { status: decline ? 'declined' : 'succeeded' };
}

export async function refund({ amountCents, reference } = {}) {
  if (
    !Number.isSafeInteger(amountCents)
    || amountCents < 0
    || typeof reference !== 'string'
    || reference.trim().length === 0
  ) {
    throw new DomainError('VALIDATION', 'A whole-cent amount and booking reference are required for refunds');
  }

  return { status: 'succeeded', amountCents, reference };
}

export const mockPaymentGateway = Object.freeze({ charge, refund });
