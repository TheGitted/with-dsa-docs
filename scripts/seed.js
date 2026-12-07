import { createSqliteRepository } from '../src/repositories/sqlite.js';
import {
  addTicketTier,
  createEvent,
  publishEvent
} from '../src/services/eventService.js';

const repository = createSqliteRepository();

try {
  const existingEvents = await repository.listEvents();

  if (existingEvents.length > 0) {
    console.log('Database already has events; seed skipped.');
  } else {
    const events = [
      {
        title: 'Lagos Summer Sounds',
        city: 'Lagos',
        venue: 'Freedom Park',
        date: '2027-06-12',
        tiers: [
          { name: 'General admission', capacity: 250, priceCents: 500000 },
          { name: 'VIP', capacity: 40, priceCents: 1500000 }
        ]
      },
      {
        title: 'Abuja Design Week',
        city: 'Abuja',
        venue: 'Eagle Square',
        date: '2027-08-21',
        tiers: [
          { name: 'Standard', capacity: 180, priceCents: 750000 },
          { name: 'Workshop pass', capacity: 60, priceCents: 1200000 }
        ]
      }
    ];

    for (const eventInput of events) {
      const event = await createEvent(repository, 'seed-organizer', eventInput);

      for (const tier of eventInput.tiers) {
        await addTicketTier(repository, 'seed-organizer', event.id, tier);
      }

      await publishEvent(repository, 'seed-organizer', event.id);
    }

    console.log(`Seeded ${events.length} published events.`);
  }
} finally {
  repository.close();
}
