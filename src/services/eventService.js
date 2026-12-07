import { DomainError } from '../domain/errors.js';
import {
  addTier as addTierRule,
  createEvent as createEventRule,
  createStore,
  listEventSummaries,
  publishEvent as publishEventRule
} from '../domain/inventory.js';
import { searchEvents } from '../domain/eventSearch.js';
import { loadDomainStore } from './domainStore.js';
import { requireUserId } from './identity.js';

function assertEventOwner(event, userId) {
  if (event.organizerId !== userId) {
    throw new DomainError('FORBIDDEN', 'Only the event organizer can change this event');
  }
}

function parseSearchCriteria(query) {
  const criteria = {};

  for (const key of ['q', 'city', 'from', 'to']) {
    if (query[key] !== undefined) {
      criteria[key] = query[key];
    }
  }

  if (query.maxPriceCents !== undefined) {
    if (!/^\d+$/.test(query.maxPriceCents)) {
      throw new DomainError('VALIDATION', 'maxPriceCents must be a whole number of cents');
    }

    const maxPriceCents = Number(query.maxPriceCents);

    if (!Number.isSafeInteger(maxPriceCents)) {
      throw new DomainError('VALIDATION', 'maxPriceCents must be a safe whole number of cents');
    }

    criteria.maxPriceCents = maxPriceCents;
  }

  if (query.onlyAvailable !== undefined) {
    if (query.onlyAvailable !== 'true' && query.onlyAvailable !== 'false') {
      throw new DomainError('VALIDATION', 'onlyAvailable must be true or false');
    }

    criteria.onlyAvailable = query.onlyAvailable === 'true';
  }

  return criteria;
}

export async function createEvent(repository, userId, input) {
  const organizerId = requireUserId(userId);
  const store = createStore();
  const event = createEventRule(store, input);
  event.organizerId = organizerId;
  return repository.saveEvent(event);
}

export async function addTicketTier(repository, userId, eventId, input) {
  const organizerId = requireUserId(userId);
  const event = await repository.findEventById(eventId);

  if (!event) {
    throw new DomainError('NOT_FOUND', `Event "${eventId}" was not found`);
  }

  assertEventOwner(event, organizerId);
  const store = await loadDomainStore(repository);
  const tier = addTierRule(store, eventId, input);
  await repository.saveEvent(store.events.get(eventId));
  await repository.saveTier(tier);
  return tier;
}

export async function publishEvent(repository, userId, eventId) {
  const organizerId = requireUserId(userId);
  const event = await repository.findEventById(eventId);

  if (!event) {
    throw new DomainError('NOT_FOUND', `Event "${eventId}" was not found`);
  }

  assertEventOwner(event, organizerId);
  const store = await loadDomainStore(repository);
  const publishedEvent = publishEventRule(store, eventId);
  await repository.saveEvent(publishedEvent);
  return publishedEvent;
}

export async function searchEventList(repository, query = {}) {
  const store = await loadDomainStore(repository);
  const summaries = listEventSummaries(store);
  const criteria = parseSearchCriteria(query);
  const sortBy = query.sortBy ?? 'date';
  return searchEvents(summaries, criteria, sortBy);
}

export async function getEvent(repository, eventId, { publishedOnly = true } = {}) {
  const event = await repository.findEventById(eventId);

  if (!event || (publishedOnly && !event.published)) {
    throw new DomainError('NOT_FOUND', `Event "${eventId}" was not found`);
  }

  const tiers = await repository.listTiers();
  return {
    ...event,
    tiers: tiers.filter((tier) => tier.eventId === event.id)
  };
}

export async function listOrganizerEvents(repository, userId) {
  const organizerId = requireUserId(userId);
  const events = await repository.listEventsByOrganizerId(organizerId);
  const tiers = await repository.listTiers();

  return events.map((event) => ({
    ...event,
    tiers: tiers.filter((tier) => tier.eventId === event.id)
  }));
}
