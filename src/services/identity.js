import { DomainError } from '../domain/errors.js';

export function requireUserId(userId) {
  if (userId === undefined || userId === null) {
    throw new DomainError('UNAUTHENTICATED', 'An authenticated user is required');
  }

  if (typeof userId !== 'string' || userId.trim().length === 0) {
    throw new DomainError('VALIDATION', 'Authenticated user id must be a non-empty string');
  }

  return userId.trim();
}
