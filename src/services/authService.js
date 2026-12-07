import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { getTokenSecret, signToken } from '../lib/token.js';

const ROLES = new Set(['attendee', 'organizer', 'staff']);
const INVALID_CREDENTIALS = 'Email or password is incorrect';

function credentials(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('VALIDATION', 'Credentials must be an object');
  }

  if (typeof input.email !== 'string') {
    throw new DomainError('VALIDATION', 'A valid email is required');
  }

  const email = input.email.trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new DomainError('VALIDATION', 'A valid email is required');
  }

  if (typeof input.password !== 'string') {
    throw new DomainError('VALIDATION', 'Password must be a string');
  }

  return { email, password: input.password };
}

function authResponse(user) {
  return {
    token: signToken({
      sub: user.id,
      email: user.email,
      role: user.role
    }),
    user: {
      id: user.id,
      email: user.email,
      role: user.role
    }
  };
}

export async function signup(repository, input) {
  const { email, password } = credentials(input);
  const role = input.role ?? 'attendee';

  if (Array.from(password).length < 8) {
    throw new DomainError('VALIDATION', 'Password must be at least 8 characters long');
  }

  if (!ROLES.has(role)) {
    throw new DomainError('VALIDATION', 'Role must be attendee, organizer or staff');
  }

  getTokenSecret();
  const passwordHash = await hashPassword(password);
  const user = await repository.createUser({
    id: newId(),
    email,
    passwordHash,
    role
  });

  return authResponse(user);
}

export async function login(repository, input) {
  const { email, password } = credentials(input);
  getTokenSecret();
  const user = await repository.findUserByEmail(email);

  if (!user) {
    await hashPassword(password);
    throw new DomainError('INVALID_CREDENTIALS', INVALID_CREDENTIALS);
  }

  if (!await verifyPassword(password, user.passwordHash)) {
    throw new DomainError('INVALID_CREDENTIALS', INVALID_CREDENTIALS);
  }

  return authResponse(user);
}

export async function currentUser(repository, userId) {
  const user = await repository.findUserById(userId);

  if (!user) {
    throw new DomainError('UNAUTHENTICATED', 'The user for this token no longer exists');
  }

  return user;
}
