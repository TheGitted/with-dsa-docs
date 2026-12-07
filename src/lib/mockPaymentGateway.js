import { DomainError } from '../domain/errors.js';

export async function charge({ decline = false } = {}) {
  if (typeof decline !== 'boolean') {
    throw new DomainError('VALIDATION', 'decline must be a boolean');
  }

  return { status: decline ? 'declined' : 'succeeded' };
}

export const mockPaymentGateway = Object.freeze({ charge });
