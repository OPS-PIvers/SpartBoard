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
