import { DomainError } from '../src/domain/errors.js';
import {
  addTier,
  bookTickets,
  cancelBooking,
  createEvent,
  createStore,
  findBookingByReference,
  joinWaitlist,
  publishEvent
} from '../src/domain/inventory.js';

const store = createStore();
const event = createEvent(store, {
  title: 'Summer Sounds',
  city: 'Lagos',
  venue: 'Freedom Park',
  date: '2027-06-12'
});
const tier = addTier(store, event.id, {
  name: 'General admission',
  capacity: 3,
  priceCents: 2500
});
publishEvent(store, event.id);

const adaBooking = bookTickets(store, {
  tierId: tier.id,
  attendeeName: 'Ada',
  quantity: 2
});
console.log(`Ada books ${adaBooking.quantity} of ${tier.capacity} seats.`);

try {
  bookTickets(store, {
    tierId: tier.id,
    attendeeName: 'Bayo',
    quantity: 2
  });
} catch (error) {
  if (!(error instanceof DomainError) || error.code !== 'SOLD_OUT') {
    throw error;
  }

  console.log(`Bayo's booking is refused (${error.code}): ${error.message}.`);
}

const coraBooking = bookTickets(store, {
  tierId: tier.id,
  attendeeName: 'Cora',
  quantity: 1
});
console.log(`Cora books the last seat. Remaining: ${tier.capacity - tier.sold}.`);

joinWaitlist(store, { tierId: tier.id, attendeeName: 'Dara', quantity: 1 });
joinWaitlist(store, { tierId: tier.id, attendeeName: 'Efe', quantity: 1 });
console.log('Dara and Efe join the waitlist.');

const foundBooking = findBookingByReference(store, adaBooking.reference);
console.log(`Found Ada's booking by reference ${adaBooking.reference}: ${foundBooking.attendeeName}.`);

cancelBooking(store, adaBooking.reference);
const nextInLine = store.waitlists.get(tier.id).peek();
console.log(`Ada cancels. ${tier.capacity - tier.sold} seats are now available.`);
console.log(`The next person in line is ${nextInLine.attendeeName}.`);
