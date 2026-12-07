export const mockEvents = [
  {
    id: 'lagos-jazz-weekend',
    title: 'Lagos Jazz Weekend',
    city: 'Lagos',
    venue: 'Freedom Park',
    date: '2027-01-16T17:00:00Z',
    published: true,
    tiers: [
      {
        id: 'jazz-general',
        name: 'General admission',
        capacity: 120,
        sold: 65,
        seatsLeft: 55,
        priceCents: 250000
      },
      {
        id: 'jazz-vip',
        name: 'Front row & lounge',
        capacity: 24,
        sold: 24,
        seatsLeft: 0,
        priceCents: 650000
      }
    ]
  },
  {
    id: 'abuja-design-market',
    title: 'Abuja Design Market',
    city: 'Abuja',
    venue: 'Thought Pyramid Art Centre',
    date: '2027-02-06T10:00:00Z',
    published: true,
    tiers: [
      {
        id: 'design-entry',
        name: 'Market entry',
        capacity: 200,
        sold: 72,
        seatsLeft: 128,
        priceCents: 150000
      },
      {
        id: 'design-workshop',
        name: 'Workshop pass',
        capacity: 40,
        sold: 31,
        seatsLeft: 9,
        priceCents: 425000
      }
    ]
  },
  {
    id: 'lagos-food-stories',
    title: 'Food Stories: A Lagos Table',
    city: 'Lagos',
    venue: 'The Good Beach',
    date: '2027-02-20T15:00:00Z',
    published: true,
    tiers: [
      {
        id: 'food-tasting',
        name: 'Tasting ticket',
        capacity: 80,
        sold: 18,
        seatsLeft: 62,
        priceCents: 380000
      }
    ]
  },
  {
    id: 'port-harcourt-comedy',
    title: 'Laugh Lines Live',
    city: 'Port Harcourt',
    venue: 'Aztech Arcum',
    date: '2027-03-13T19:00:00Z',
    published: true,
    tiers: [
      {
        id: 'comedy-entry',
        name: 'Standard seat',
        capacity: 160,
        sold: 160,
        seatsLeft: 0,
        priceCents: 200000
      }
    ]
  }
];

export const mockBookings = new Map();
