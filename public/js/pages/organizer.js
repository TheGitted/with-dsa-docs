import {
  addTier,
  createEvent,
  listOrganizerEvents,
  publishEvent
} from '../api.js';
import { clearSession, getToken } from '../session.js';
import { el } from '../ui.js';

const status = document.querySelector('#organizer-status');
const eventList = document.querySelector('#organizer-event-list');
const eventForm = document.querySelector('#event-form');

function showStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle('error-message', isError);
  status.setAttribute('role', isError ? 'alert' : 'status');
}

function createTierForm(event) {
  const form = el('form', { className: 'stack-form tier-editor' });
  const nameId = `tier-name-${event.id}`;
  const capacityId = `tier-capacity-${event.id}`;
  const priceId = `tier-price-${event.id}`;
  const message = el('p', { className: 'form-message', role: 'status', 'aria-live': 'polite' });

  form.append(
    el('div', { className: 'filter-field' }, [
      el('label', { htmlFor: nameId }, 'Tier name'),
      el('input', { id: nameId, name: 'name', required: true })
    ]),
    el('div', { className: 'filter-field' }, [
      el('label', { htmlFor: capacityId }, 'Capacity'),
      el('input', { id: capacityId, name: 'capacity', type: 'number', min: '1', step: '1', required: true })
    ]),
    el('div', { className: 'filter-field' }, [
      el('label', { htmlFor: priceId }, 'Price (whole cents)'),
      el('input', { id: priceId, name: 'priceCents', type: 'number', min: '0', step: '1', required: true })
    ]),
    el('button', { className: 'button button-primary', type: 'submit' }, 'Add ticket tier'),
    message
  );

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();

    if (!form.reportValidity()) {
      return;
    }

    const values = new FormData(form);
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    message.textContent = 'Adding ticket tier…';

    try {
      await addTier(event.id, {
        name: values.get('name'),
        capacity: Number(values.get('capacity')),
        priceCents: Number(values.get('priceCents'))
      });
      form.reset();
      message.textContent = 'Ticket tier added.';
      await renderEvents();
    } catch (error) {
      message.textContent = error.message;
      message.classList.add('error-message');
      button.disabled = false;
    }
  });

  return form;
}

function eventCard(event) {
  const card = el('article', { className: 'account-card organizer-event' }, [
    el('h3', {}, event.title),
    el('p', {}, `${event.city} · ${event.venue} · ${event.date}`),
    el('p', {}, event.published ? 'Published' : 'Draft'),
    el('p', {}, event.tiers.length === 0
      ? 'No ticket tiers yet.'
      : `${event.tiers.length} ticket tier(s)`)
  ]);

  if (!event.published) {
    const publish = el('button', {
      className: 'button button-primary',
      type: 'button',
      disabled: event.tiers.length === 0
    }, event.tiers.length === 0 ? 'Add a tier to publish' : 'Publish event');

    publish.addEventListener('click', async () => {
      publish.disabled = true;
      showStatus('Publishing event…');

      try {
        await publishEvent(event.id);
        showStatus('Event published.');
        await renderEvents();
      } catch (error) {
        showStatus(error.message, true);
        publish.disabled = false;
      }
    });
    card.append(publish);
  }

  if (!event.published) {
    card.append(createTierForm(event));
  }

  return card;
}

async function renderEvents() {
  eventList.replaceChildren(el('p', { className: 'empty-state' }, 'Loading your events…'));

  try {
    const events = await listOrganizerEvents();
    eventList.replaceChildren(...events.map(eventCard));

    if (events.length === 0) {
      eventList.append(el('p', { className: 'empty-state' }, 'You have not created any events yet.'));
    }

    showStatus(`${events.length} event(s)`);
  } catch (error) {
    eventList.replaceChildren();
    showStatus(error.message, true);
  }
}

eventForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (!eventForm.reportValidity()) {
    return;
  }

  const button = eventForm.querySelector('button[type="submit"]');
  const values = new FormData(eventForm);
  button.disabled = true;
  showStatus('Creating event…');

  try {
    await createEvent({
      title: values.get('title'),
      city: values.get('city'),
      venue: values.get('venue'),
      date: values.get('date')
    });
    eventForm.reset();
    showStatus('Draft created. Add a ticket tier below, then publish.');
    await renderEvents();
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    button.disabled = false;
  }
});

document.querySelector('#logout').addEventListener('click', () => {
  clearSession();
  window.location.assign('/login.html');
});

if (!getToken()) {
  showStatus('Sign in with an organizer account to continue.', true);
  eventList.replaceChildren(el('a', { className: 'button button-primary', href: '/login.html' }, 'Sign in'));
  eventForm.querySelector('button[type="submit"]').disabled = true;
} else {
  renderEvents();
}
