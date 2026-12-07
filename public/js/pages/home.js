import { listEvents } from '../api.js';
import { el, formatEventDate, formatPrice } from '../ui.js';

const filterForm = document.querySelector('#event-filters');
const eventList = document.querySelector('#event-list');
const resultSummary = document.querySelector('#results-summary');

function parseMaximumPrice(value) {
  const trimmed = value.trim();

  if (!trimmed) {
    return undefined;
  }

  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);

  if (!match) {
    throw new Error('Enter a maximum price with no more than two decimal places.');
  }

  const wholeNaira = Number(match[1]);
  const kobo = Number((match[2] ?? '').padEnd(2, '0'));
  const cents = wholeNaira * 100 + kobo;

  if (!Number.isSafeInteger(cents)) {
    throw new Error('Maximum price is too large.');
  }

  return cents;
}

function lowestPrice(event) {
  if (event.tiers.length === 0) {
    return null;
  }

  return Math.min(...event.tiers.map((tier) => tier.priceCents));
}

function createEventCard(event) {
  const availableSeats = event.tiers.reduce((sum, tier) => sum + tier.seatsLeft, 0);
  const minimumPrice = lowestPrice(event);
  const card = el('article', { className: 'event-card' });
  const link = el('a', {
    className: 'event-card-link',
    href: `/event.html?id=${encodeURIComponent(event.id)}`
  });
  const artwork = el('div', { className: 'event-card-art' }, [
    el('span', { className: 'art-date' }, formatEventDate(event.date)),
    el('span', { className: 'art-mark', 'aria-hidden': 'true' }, '✳')
  ]);
  const details = el('div', { className: 'event-card-details' }, [
    el('p', { className: 'event-location' }, `${event.city} · ${event.venue}`),
    el('h3', {}, event.title),
    el('div', { className: 'event-card-bottom' }, [
      el('span', { className: 'event-price' }, minimumPrice === null
        ? 'Price to be announced'
        : `From ${formatPrice(minimumPrice)}`),
      el('span', { className: 'seat-count' }, availableSeats === 0
        ? 'Sold out'
        : `${availableSeats} seats left`)
    ])
  ]);

  link.append(artwork, details);
  card.append(link);
  return card;
}

async function renderEvents() {
  eventList.replaceChildren(el('p', { className: 'empty-state' }, 'Finding events…'));
  resultSummary.textContent = '';

  try {
    const maxPriceCents = parseMaximumPrice(filterForm.elements.maxPrice.value);
    const events = await listEvents({
      q: filterForm.elements.q.value,
      city: filterForm.elements.city.value,
      maxPriceCents,
      sortBy: filterForm.elements.sortBy.value
    });

    eventList.replaceChildren();
    resultSummary.textContent = `${events.length} ${events.length === 1 ? 'event' : 'events'} found`;

    if (events.length === 0) {
      eventList.append(el('p', { className: 'empty-state' }, 'No events match those filters. Try another search.'));
      return;
    }

    eventList.append(...events.map(createEventCard));
  } catch (error) {
    eventList.replaceChildren(
      el('p', { className: 'error-message', role: 'alert' }, error.message)
    );
  }
}

filterForm.addEventListener('submit', (event) => {
  event.preventDefault();
  renderEvents();
});

filterForm.addEventListener('reset', () => {
  window.setTimeout(renderEvents, 0);
});

renderEvents();
