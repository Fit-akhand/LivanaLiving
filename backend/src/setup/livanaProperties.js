// The three Livana Living properties in New Delhi.
//
// CONFIRMED on 29 November 2026: spellings, pincodes, floors, room numbers, twin sharing and type "PG".
// Anything can be changed later in the app. If you add a property here that has not been checked, set
// `confirmed` to false until it has been.

export const confirmed = true

// Floor number -> how many rooms on it. Rooms are numbered 101, 102 … on floor 1, 201 … on floor 2.
const numbered = (perFloor) =>
  Object.entries(perFloor).flatMap(([floor, count]) =>
    Array.from({ length: count }, (_, i) => ({ floor: Number(floor), roomNumber: `${floor}${String(i + 1).padStart(2, '0')}` }))
  )

export const SHARING = { type: 'DOUBLE', beds: ['A', 'B'] }

export const PROPERTIES = [
  {
    // `key` identifies the property to the setup script. Never change it.
    key: 'satya-niketan-226',
    name: '226 Satya Niketan',
    type: 'PG',
    address: '226, Satya Niketan',
    city: 'New Delhi',
    state: 'Delhi',
    pincode: '110021',
    rooms: numbered({ 1: 4, 2: 4, 3: 3 }), // 11 rooms
  },
  {
    key: 'vasant-enclave-200',
    name: '200 Vasant Enclave, Vasant Vihar',
    type: 'PG',
    address: '200, Vasant Enclave, Vasant Vihar',
    city: 'New Delhi',
    state: 'Delhi',
    pincode: '110057',
    rooms: numbered({ 1: 4, 2: 4, 3: 4 }), // 12 rooms
  },
  {
    key: 'vasant-enclave-b5',
    name: 'B-5 Vasant Enclave',
    type: 'PG',
    address: 'B-5, Vasant Enclave',
    city: 'New Delhi',
    state: 'Delhi',
    pincode: '110057',
    rooms: numbered({ 1: 5, 2: 5 }), // 10 rooms
  },
]
