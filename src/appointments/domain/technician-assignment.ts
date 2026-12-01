export interface LoadedTechnician {
  id: string;
  /** Minutes of active appointments on the appointment's local date. */
  bookedMinutes: number;
}

/**
 * BR-010a: order in which automatic assignment tries technicians. Least booked minutes first, so work is spread;
 * ties are shuffled, which also spreads simultaneous requests across technicians instead of all racing for one.
 */
export function orderTechniciansForAssignment<T extends LoadedTechnician>(candidates: T[], random: () => number): T[] {
  return candidates
    .map((technician) => ({ technician, tieBreak: random() }))
    .sort((a, b) => a.technician.bookedMinutes - b.technician.bookedMinutes || a.tieBreak - b.tieBreak)
    .map(({ technician }) => technician);
}
