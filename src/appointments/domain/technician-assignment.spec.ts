import { orderTechniciansForAssignment } from './technician-assignment';

/** Deterministic "random" source returning the given values in turn. */
const sequence = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

describe('orderTechniciansForAssignment (BR-010a)', () => {
  it('puts the technician with the fewest booked minutes first', () => {
    const ordered = orderTechniciansForAssignment(
      [
        { id: 'busy', bookedMinutes: 240 },
        { id: 'idle', bookedMinutes: 0 },
        { id: 'some', bookedMinutes: 60 },
      ],
      sequence(0.5),
    );
    expect(ordered.map((t) => t.id)).toEqual(['idle', 'some', 'busy']);
  });

  it('breaks ties with the random source, never violating load order', () => {
    const candidates = [
      { id: 'a', bookedMinutes: 0 },
      { id: 'b', bookedMinutes: 0 },
      { id: 'c', bookedMinutes: 90 },
    ];
    expect(orderTechniciansForAssignment(candidates, sequence(0.1, 0.9, 0.5)).map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(orderTechniciansForAssignment(candidates, sequence(0.9, 0.1, 0.5)).map((t) => t.id)).toEqual(['b', 'a', 'c']);
  });

  it('does not mutate its input and handles an empty list', () => {
    const candidates = [
      { id: 'x', bookedMinutes: 30 },
      { id: 'y', bookedMinutes: 0 },
    ];
    orderTechniciansForAssignment(candidates, sequence(0.5));
    expect(candidates.map((t) => t.id)).toEqual(['x', 'y']);
    expect(orderTechniciansForAssignment([], Math.random)).toEqual([]);
  });
});
