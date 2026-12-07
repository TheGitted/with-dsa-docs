const TOKEN_KEY = 'ticketing.token';
const USER_KEY = 'ticketing.user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getSessionUser() {
  const savedUser = localStorage.getItem(USER_KEY);

  if (!savedUser) {
    return null;
  }

  try {
    return JSON.parse(savedUser);
  } catch {
    clearSession();
    return null;
  }
}

export function saveSession(session) {
  if (
    !session
    || typeof session.token !== 'string'
    || !session.user
    || typeof session.user.id !== 'string'
    || typeof session.user.role !== 'string'
  ) {
    throw new TypeError('A valid authenticated session is required');
  }

  localStorage.setItem(TOKEN_KEY, session.token);
  localStorage.setItem(USER_KEY, JSON.stringify({
    id: session.user.id,
    email: session.user.email,
    role: session.user.role
  }));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}
