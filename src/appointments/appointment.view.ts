import { AppointmentRecord } from './appointments.repository';

export interface AppointmentView {
  id: string;
  status: string;
  dealershipId: string;
  customerId: string;
  vehicleId: string;
  serviceId: string;
  technicianId: string;
  serviceBayId: string;
  startAt: string;
  endAt: string;
  timezone: string;
  checkedInAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  noShowAt: string | null;
  createdAt: string;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toAppointmentView(r: AppointmentRecord): AppointmentView {
  return {
    id: r.id,
    status: r.status,
    dealershipId: r.dealershipId,
    customerId: r.customerId,
    vehicleId: r.vehicleId,
    serviceId: r.serviceId,
    technicianId: r.technicianId,
    serviceBayId: r.serviceBayId,
    startAt: r.startAt.toISOString(),
    endAt: r.endAt.toISOString(),
    timezone: r.timezone,
    checkedInAt: iso(r.checkedInAt),
    completedAt: iso(r.completedAt),
    cancelledAt: iso(r.cancelledAt),
    noShowAt: iso(r.noShowAt),
    createdAt: r.createdAt.toISOString(),
  };
}
