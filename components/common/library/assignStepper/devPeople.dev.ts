export const person = (id: string, first: string, last: string) => ({
  id,
  firstName: first,
  lastName: last,
  pin: id,
  classLinkSourcedId: `SID-${id}`,
});

export const pinPerson = (id: string, first: string, last: string) => ({
  id,
  firstName: first,
  lastName: last,
  pin: id,
});

export const classlinkRef = (id: string) => ({
  kind: 'classlink' as const,
  sourcedId: `SID-${id}`,
});

export const DEV_STUDENT_NAMES: [string, string][] = [
  ['Hamza', 'Abdi'],
  ['Margaret', 'Anderson-Whitfield'],
  ['Linh', 'Bui'],
  ['Owen', 'Carlson'],
  ['Sofia', 'Diaz'],
  ['J', 'Erickson'],
  ['Ava', 'Fischer'],
  ['Mateo', 'Garcia'],
  ['Noah', 'Halvorson'],
  ['Isabella', 'Johnson'],
  ['Liam', 'Kowalczyk'],
  ['Emma', 'Larson'],
  ['Ethan', 'Mohamud'],
  ['Olivia', 'Nguyen'],
  ['Lucas', 'Olson'],
  ['Mia', 'Peterson'],
  ['Henry', 'Quist'],
  ['Harper', 'Rasmussen'],
  ['Elijah', 'Schmidt'],
  ['Amelia', 'Thao'],
  ['James', 'Vang'],
  ['Evelyn', 'Warsame'],
  ['Benjamin', 'Xiong'],
  ['Charlotte', 'Yang'],
];
