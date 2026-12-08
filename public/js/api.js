import { getToken } from './session.js';

export class ApiError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

async function request(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  const token = getToken();

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const options = { method, headers };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  const response = await fetch(path, options);
  let payload;

  try {
    payload = await response.json();
  } catch {
    throw new ApiError('INVALID_RESPONSE', 'The server returned an invalid response', response.status);
  }

  if (!response.ok) {
    const error = payload?.error;
    throw new ApiError(
      typeof error?.code === 'string' ? error.code : 'REQUEST_FAILED',
      typeof error?.message === 'string' ? error.message : 'The request could not be completed',
      response.status
    );
  }

  return payload;
}

export async function listEvents(options = {}) {
  const query = new URLSearchParams();

  for (const key of ['q', 'city', 'from', 'to', 'maxPriceCents', 'onlyAvailable', 'sortBy']) {
    if (options[key] !== undefined && options[key] !== '') {
      query.set(key, String(options[key]));
    }
  }

  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  return request(`/api/events${suffix}`);
}

export async function getEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}`);
}

export async function createBooking({ tierId, quantity } = {}) {
  return request('/api/bookings', {
    method: 'POST',
    body: { tierId, quantity }
  });
}

export async function pay(reference, { decline = false } = {}) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { decline }
  });
}

export async function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST'
  });
}

export async function listBookings() {
  return request('/api/bookings');
}

export async function joinWaitlist({ tierId, quantity } = {}) {
  return request('/api/waitlist', {
    method: 'POST',
    body: { tierId, quantity }
  });
}

export async function listWaitlistOffers() {
  return request('/api/waitlist');
}

export async function acceptWaitlistOffer(entryId) {
  return request(`/api/waitlist/${encodeURIComponent(entryId)}/accept`, {
    method: 'POST'
  });
}

export async function checkInTicket({ code, eventId } = {}) {
  return request('/api/checkin', {
    method: 'POST',
    body: { code, eventId }
  });
}

export async function signup({ email, password, role = 'attendee' }) {
  return request('/api/auth/signup', {
    method: 'POST',
    body: { email, password, role }
  });
}

export async function login({ email, password }) {
  return request('/api/auth/login', {
    method: 'POST',
    body: { email, password }
  });
}

export async function getCurrentUser() {
  return request('/api/auth/me');
}

export async function createEvent(input) {
  return request('/api/events', { method: 'POST', body: input });
}

export async function addTier(eventId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: input
  });
}

export async function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: 'POST'
  });
}

export async function listOrganizerEvents() {
  return request('/api/organizer/events');
}
