import { DomainError } from './errors.js';
import { isDateOnly, parseIsoDate } from './dateUtils.js';
import { mergeSort } from './sorting.js';

const DATE_DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

function assertSummaries(summaries) {
  if (!Array.isArray(summaries)) {
    throw new DomainError('VALIDATION', 'Event summaries must be an array');
  }

  for (const summary of summaries) {
    if (summary === null || typeof summary !== 'object' || Array.isArray(summary)) {
      throw new DomainError('VALIDATION', 'Each event summary must be an object');
    }

    if (
      typeof summary.id !== 'string'
      || typeof summary.title !== 'string'
      || typeof summary.city !== 'string'
      || typeof summary.venue !== 'string'
      || !Array.isArray(summary.tiers)
    ) {
      throw new DomainError('VALIDATION', 'Event summaries must include id, title, city, venue and tiers');
    }

    parseIsoDate(summary.date, 'Event date');

    for (const tier of summary.tiers) {
      if (
        tier === null
        || typeof tier !== 'object'
        || !Number.isSafeInteger(tier.priceCents)
        || tier.priceCents < 0
        || !Number.isSafeInteger(tier.seatsLeft)
        || tier.seatsLeft < 0
      ) {
        throw new DomainError('VALIDATION', 'Each tier must have a valid price and seatsLeft value');
      }
    }
  }
}

function assertCriteria(criteria) {
  if (criteria === undefined) {
    return {};
  }

  if (criteria === null || typeof criteria !== 'object' || Array.isArray(criteria)) {
    throw new DomainError('VALIDATION', 'Search criteria must be an object');
  }

  const { q, city, from, to, maxPriceCents, onlyAvailable } = criteria;

  if (q !== undefined && typeof q !== 'string') {
    throw new DomainError('VALIDATION', 'Search query must be a string');
  }

  if (city !== undefined && typeof city !== 'string') {
    throw new DomainError('VALIDATION', 'City filter must be a string');
  }

  if (from !== undefined) {
    parseIsoDate(from, 'From date');
  }

  if (to !== undefined) {
    parseIsoDate(to, 'To date');
  }

  if (maxPriceCents !== undefined && (!Number.isSafeInteger(maxPriceCents) || maxPriceCents < 0)) {
    throw new DomainError('VALIDATION', 'Maximum price must be a non-negative whole number of cents');
  }

  if (onlyAvailable !== undefined && typeof onlyAvailable !== 'boolean') {
    throw new DomainError('VALIDATION', 'onlyAvailable must be a boolean');
  }

  return criteria;
}

function dateBound(value, side) {
  const timestamp = parseIsoDate(value, side === 'from' ? 'From date' : 'To date');

  if (side === 'to' && isDateOnly(value)) {
    return timestamp + DATE_DAY_MILLISECONDS - 1;
  }

  return timestamp;
}

function cheapestPrice(summary) {
  if (summary.tiers.length === 0) {
    return null;
  }

  let cheapest = summary.tiers[0].priceCents;

  for (let index = 1; index < summary.tiers.length; index += 1) {
    cheapest = Math.min(cheapest, summary.tiers[index].priceCents);
  }

  return cheapest;
}

function compareStrings(left, right) {
  if (left < right) {
    return -1;
  }

  if (left > right) {
    return 1;
  }

  return 0;
}

function compareTitleAndId(left, right) {
  return compareStrings(left.title, right.title) || compareStrings(left.id, right.id);
}

function seatsLeft(summary) {
  return summary.tiers.reduce((total, tier) => total + tier.seatsLeft, 0);
}

export function filterEvents(summaries, criteria = {}) {
  assertSummaries(summaries);
  const filters = assertCriteria(criteria);
  const query = filters.q === undefined ? '' : filters.q.toLowerCase();
  const city = filters.city === undefined ? '' : filters.city.toLowerCase();
  const from = filters.from === undefined ? null : dateBound(filters.from, 'from');
  const to = filters.to === undefined ? null : dateBound(filters.to, 'to');

  return summaries.filter((summary) => {
    if (
      query
      && !summary.title.toLowerCase().includes(query)
      && !summary.venue.toLowerCase().includes(query)
    ) {
      return false;
    }

    if (filters.city !== undefined && summary.city.toLowerCase() !== city) {
      return false;
    }

    const eventDate = parseIsoDate(summary.date, 'Event date');

    if (from !== null && eventDate < from) {
      return false;
    }

    if (to !== null && eventDate > to) {
      return false;
    }

    if (filters.maxPriceCents !== undefined) {
      const price = cheapestPrice(summary);

      if (price === null || price > filters.maxPriceCents) {
        return false;
      }
    }

    if (filters.onlyAvailable === true && seatsLeft(summary) === 0) {
      return false;
    }

    return true;
  });
}

export function sortEvents(summaries, sortBy) {
  assertSummaries(summaries);

  if (!['date', 'price', 'availability'].includes(sortBy)) {
    throw new DomainError('VALIDATION', `Unknown event sort option "${sortBy}"`);
  }

  return mergeSort(summaries, (left, right) => {
    let order = 0;

    if (sortBy === 'date') {
      order = parseIsoDate(left.date, 'Event date') - parseIsoDate(right.date, 'Event date');
    } else if (sortBy === 'price') {
      const leftPrice = cheapestPrice(left);
      const rightPrice = cheapestPrice(right);

      if (leftPrice === null && rightPrice !== null) {
        order = 1;
      } else if (leftPrice !== null && rightPrice === null) {
        order = -1;
      } else if (leftPrice !== null && rightPrice !== null) {
        order = leftPrice - rightPrice;
      }
    } else {
      order = seatsLeft(right) - seatsLeft(left);
    }

    return order || compareTitleAndId(left, right);
  });
}

export function searchEvents(summaries, criteria, sortBy) {
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}
