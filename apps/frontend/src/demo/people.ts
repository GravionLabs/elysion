/** A made-up person of the demo. Their addresses end in `example.com`, which nobody can register. */
export interface DemoPersonData {
  id: string;
  displayName: string;
  email: string;
}

/** The made-up people the visitor can share with. The demo person is not one of them (`backend/person.ts`). */
export const PEOPLE: readonly DemoPersonData[] = [
  {
    id: '7c1d4e2a-9b3f-4a6c-8d21-5e0f9a7b1c01',
    displayName: 'Bianca Berg',
    email: 'bianca.berg@example.com',
  },
  {
    id: '7c1d4e2a-9b3f-4a6c-8d21-5e0f9a7b1c02',
    displayName: 'Chen Novak',
    email: 'chen.novak@example.com',
  },
  {
    id: '7c1d4e2a-9b3f-4a6c-8d21-5e0f9a7b1c03',
    displayName: 'Dana Okafor',
    email: 'dana.okafor@example.com',
  },
  {
    id: '7c1d4e2a-9b3f-4a6c-8d21-5e0f9a7b1c04',
    displayName: 'Emil Larsen',
    email: 'emil.larsen@example.com',
  },
  {
    id: '7c1d4e2a-9b3f-4a6c-8d21-5e0f9a7b1c05',
    displayName: 'Farah Haddad',
    email: 'farah.haddad@example.com',
  },
];

/** The made-up group that can be given a role in a room. */
export const GROUPS: readonly { id: string; name: string }[] = [
  { id: '9e2a6b84-1c5d-4f37-9a02-3b8d7e4c6f01', name: 'Design Guild' },
];
