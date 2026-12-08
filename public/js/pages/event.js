import { createBooking, getEvent, joinWaitlist, pay } from '../api.js';
import { el, formatEventDate, formatPrice } from '../ui.js';

const eventContent = document.querySelector('#event-content');
const HOLD_DURATION_MS = 5 * 60 * 1000;
let countdownTimer;

function setMessage(target, message, isError = false) {
  target.textContent = message;
  target.classList.toggle('error-message', isError);
  target.classList.toggle('success-message', !isError);
  target.setAttribute('role', isError ? 'alert' : 'status');
}

function createTierCard(event, tier) {
  const seatsLeft = Math.max(0, tier.capacity - tier.sold);
  const maximumQuantity = Math.min(10, seatsLeft);
  const soldOut = seatsLeft === 0;
  const maximumSelection = soldOut ? 10 : maximumQuantity;
  const quantityId = `quantity-${tier.id}`;
  const form = el('form', { className: 'tier-form' });
  const status = el('p', { className: 'form-message', 'aria-live': 'polite' });
  const quantityInput = el('input', {
    id: quantityId,
    name: 'quantity',
    type: 'number',
    min: '1',
    max: String(maximumSelection),
    step: '1',
    value: '1',
    required: true,
    inputmode: 'numeric'
  });
  const submitButton = el('button', {
    className: 'button button-primary',
    type: 'submit'
  }, soldOut ? 'Join waitlist' : 'Reserve tickets');

  quantityInput.addEventListener('input', () => {
    if (quantityInput.value === '') {
      return;
    }

    const quantity = Number(quantityInput.value);

    if (quantity > maximumSelection) {
      quantityInput.value = String(maximumSelection);
    } else if (quantity < 1) {
      quantityInput.value = '1';
    }
  });

  form.append(
    el('div', { className: 'tier-quantity' }, [
      el('label', { htmlFor: quantityId }, `Tickets · ${tier.name}`),
      quantityInput,
      el('span', { className: 'quantity-hint' }, soldOut
        ? 'Sold out · choose up to 10 tickets for the waitlist'
        : `${seatsLeft} left · up to ${maximumSelection} per booking`)
    ]),
    submitButton,
    status
  );

  if (soldOut) {
    status.textContent = 'This ticket tier is sold out.';
    status.classList.add('tier-sold-out-message');
    status.setAttribute('role', 'status');
  }

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();

    if (!form.reportValidity()) {
      return;
    }

    submitButton.disabled = true;
    status.textContent = '';
    status.classList.remove('error-message');

    try {
      if (soldOut) {
        await joinWaitlist({
          tierId: tier.id,
          quantity: Number(quantityInput.value)
        });
        setMessage(status, 'You joined the waitlist for this ticket tier.');
        submitButton.textContent = 'On the waitlist';
        return;
      }

      const booking = await createBooking({
        tierId: tier.id,
        quantity: Number(quantityInput.value)
      });
      renderCheckout(event, tier, booking);
      setMessage(status, 'Your seats are held. Complete checkout before the timer ends.');
    } catch (error) {
      setMessage(status, error.message, true);
      submitButton.disabled = false;
    }
  });

  return el('article', {
    className: `tier-card${soldOut ? ' tier-card-sold-out' : ''}`
  }, [
    el('div', { className: 'tier-heading' }, [
      el('div', {}, [
        el('h3', {}, tier.name),
        el('p', { className: 'tier-availability' }, soldOut ? 'Sold out' : `${seatsLeft} tickets available`)
      ]),
      el('strong', { className: 'tier-price' }, formatPrice(tier.priceCents))
    ]),
    form
  ]);
}

function renderCheckout(event, tier, booking) {
  if (countdownTimer) {
    window.clearInterval(countdownTimer);
  }

  const checkout = el('section', {
    className: 'checkout-card',
    'aria-labelledby': 'checkout-heading'
  });
  const countdown = el('p', {
    className: 'countdown',
    'aria-live': 'polite'
  });
  const message = el('p', {
    className: 'form-message',
    'aria-live': 'polite'
  });
  const paymentForm = el('form', { className: 'payment-form' });
  const outcomeId = 'mock-payment-outcome';
  const outcome = el('select', {
    id: outcomeId,
    name: 'outcome',
    required: true
  }, [
    el('option', { value: 'success' }, 'Approved mock card'),
    el('option', { value: 'decline' }, 'Declined mock card')
  ]);
  const payButton = el('button', {
    className: 'button button-primary',
    type: 'submit'
  }, `Pay ${formatPrice(booking.totalCents)}`);
  const deadline = Date.now() + HOLD_DURATION_MS;

  function updateCountdown() {
    const secondsLeft = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const minutes = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
    const seconds = String(secondsLeft % 60).padStart(2, '0');
    countdown.textContent = secondsLeft > 0
      ? `Seats held for ${minutes}:${seconds}`
      : 'Your seat hold has expired.';

    if (secondsLeft === 0) {
      window.clearInterval(countdownTimer);
      payButton.disabled = true;
      setMessage(message, 'The hold expired. Return to the event to choose tickets again.', true);
    }
  }

  paymentForm.append(
    el('div', { className: 'checkout-summary' }, [
      el('p', { className: 'eyebrow' }, 'Your reservation'),
      el('h3', {}, `${booking.quantity} × ${tier.name}`),
      el('p', {}, `${event.title} · ${event.city}`),
      el('strong', {}, formatPrice(booking.totalCents))
    ]),
    countdown,
    el('div', { className: 'filter-field' }, [
      el('label', { htmlFor: outcomeId }, 'Mock card result'),
      outcome,
      el('span', { className: 'field-hint' }, 'Demo only. No card details or real payment are used.')
    ]),
    payButton,
    message
  );

  paymentForm.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();

    if (payButton.disabled || !paymentForm.reportValidity()) {
      return;
    }

    payButton.disabled = true;
    message.textContent = '';

    try {
      const paidBooking = await pay(booking.reference, {
        decline: outcome.value === 'decline'
      });
      window.clearInterval(countdownTimer);
      countdown.textContent = 'Payment confirmed.';
      setMessage(
        message,
        `You're all set. Booking ${paidBooking.reference} is confirmed.`
      );
      payButton.textContent = 'Payment complete';
    } catch (error) {
      setMessage(message, `${error.message} Your booking is still pending; choose an approved mock card to retry.`, true);
      payButton.disabled = false;
    }
  });

  checkout.append(
    el('h2', { id: 'checkout-heading' }, 'Checkout'),
    paymentForm
  );
  eventContent.querySelector('#checkout')?.remove();
  checkout.id = 'checkout';
  eventContent.append(checkout);
  updateCountdown();
  countdownTimer = window.setInterval(updateCountdown, 1000);
  checkout.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderEvent(event) {
  document.title = `${event.title} · Venma`;
  const eventHeader = el('section', { className: 'event-hero' }, [
    el('p', { className: 'eyebrow' }, `${event.city} · ${formatEventDate(event.date)}`),
    el('h1', {}, event.title),
    el('p', { className: 'event-venue' }, event.venue)
  ]);
  const ticketSection = el('section', {
    className: 'ticket-section',
    'aria-labelledby': 'tickets-heading'
  }, [
    el('div', { className: 'section-heading' }, [
      el('div', {}, [
        el('p', { className: 'eyebrow' }, 'Make it yours'),
        el('h2', { id: 'tickets-heading' }, 'Choose your tickets')
      ])
    ]),
    el('div', { className: 'tier-list' }, event.tiers.map((tier) => createTierCard(event, tier)))
  ]);

  eventContent.replaceChildren(eventHeader, ticketSection);
}

async function loadEvent() {
  const eventId = new URLSearchParams(window.location.search).get('id');

  try {
    const event = await getEvent(eventId);
    renderEvent(event);
  } catch (error) {
    eventContent.replaceChildren(
      el('section', { className: 'error-panel' }, [
        el('p', { className: 'eyebrow' }, 'Event unavailable'),
        el('h1', {}, 'We couldn’t find that event.'),
        el('p', {}, error.message),
        el('a', { className: 'button button-primary', href: '/' }, 'Browse all events')
      ])
    );
  }
}

loadEvent();
