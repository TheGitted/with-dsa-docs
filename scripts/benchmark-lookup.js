import { performance } from 'node:perf_hooks';

const BOOKINGS = 100_000;
const LOOKUPS = 500;
const bookings = Array.from({ length: BOOKINGS }, (_, index) => ({
  reference: `BOOK-${index}`,
  attendeeName: `Attendee ${index}`
}));
const bookingsByReference = new Map(
  bookings.map((booking) => [booking.reference, booking])
);
const targetReference = bookings[BOOKINGS - 1].reference;
let result;

const mapStart = performance.now();
for (let index = 0; index < LOOKUPS; index += 1) {
  result = bookingsByReference.get(targetReference);
}
const mapDuration = performance.now() - mapStart;

const arrayStart = performance.now();
for (let index = 0; index < LOOKUPS; index += 1) {
  result = bookings.find((booking) => booking.reference === targetReference);
}
const arrayDuration = performance.now() - arrayStart;

if (result !== bookings[BOOKINGS - 1]) {
  throw new Error('Lookup benchmark did not find the expected booking');
}

console.log(`${LOOKUPS} lookups among ${BOOKINGS} bookings:`);
console.log(`Map.get:    ${mapDuration.toFixed(3)} ms`);
console.log(`Array.find: ${arrayDuration.toFixed(3)} ms`);
