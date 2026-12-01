-- Keyloop Unified Service Scheduler - initial schema
-- See docs/system-design.md §3 for the rationale of every constraint.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- Dealership resources
-- ---------------------------------------------------------------------------

CREATE TABLE dealerships (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        varchar(150) NOT NULL,
  address     text         NOT NULL,
  phone       varchar(32),
  email       varchar(255),
  timezone    varchar(64)  NOT NULL,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);

-- 30-minute boundary helper for TIME columns (BR-006)
CREATE FUNCTION is_on_slot_boundary(t time) RETURNS boolean
  LANGUAGE sql IMMUTABLE AS $$
    SELECT EXTRACT(MINUTE FROM t)::int % 30 = 0 AND EXTRACT(SECOND FROM t) = 0
  $$;

CREATE TABLE dealership_operating_hours (
  dealership_id uuid     NOT NULL REFERENCES dealerships (id) ON DELETE CASCADE,
  day_of_week   smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7), -- ISO: 1 = Monday
  open_time     time     NOT NULL,
  close_time    time     NOT NULL,
  PRIMARY KEY (dealership_id, day_of_week),
  CHECK (close_time > open_time),
  CHECK (is_on_slot_boundary(open_time) AND is_on_slot_boundary(close_time))
);

CREATE TABLE skills (
  id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code  varchar(50)  NOT NULL UNIQUE,
  name  varchar(120) NOT NULL
);

CREATE TABLE services (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dealership_id     uuid         NOT NULL REFERENCES dealerships (id),
  skill_id          uuid         NOT NULL REFERENCES skills (id),
  name              varchar(150) NOT NULL,
  description       text,
  duration_minutes  integer      NOT NULL CHECK (duration_minutes > 0 AND duration_minutes % 30 = 0),
  is_active         boolean      NOT NULL DEFAULT true,
  created_at        timestamptz  NOT NULL DEFAULT now(),
  updated_at        timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (id, dealership_id)
);

CREATE TABLE technicians (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dealership_id  uuid         NOT NULL REFERENCES dealerships (id),
  full_name      varchar(150) NOT NULL,
  is_active      boolean      NOT NULL DEFAULT true,
  created_at     timestamptz  NOT NULL DEFAULT now(),
  updated_at     timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (id, dealership_id)
);

CREATE TABLE technician_skills (
  technician_id uuid NOT NULL REFERENCES technicians (id) ON DELETE CASCADE,
  skill_id      uuid NOT NULL REFERENCES skills (id),
  PRIMARY KEY (technician_id, skill_id)
);

CREATE TABLE technician_working_hours (
  technician_id uuid     NOT NULL REFERENCES technicians (id) ON DELETE CASCADE,
  day_of_week   smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  start_time    time     NOT NULL,
  end_time      time     NOT NULL,
  PRIMARY KEY (technician_id, day_of_week),
  CHECK (end_time > start_time),
  CHECK (is_on_slot_boundary(start_time) AND is_on_slot_boundary(end_time))
);

CREATE TABLE service_bays (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dealership_id  uuid        NOT NULL REFERENCES dealerships (id),
  code           varchar(32) NOT NULL,
  is_active      boolean     NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dealership_id, code),
  UNIQUE (id, dealership_id)
);

-- ---------------------------------------------------------------------------
-- Customers and vehicles (DEC-001: vehicle is independent, many-to-many)
-- ---------------------------------------------------------------------------

CREATE TABLE customers (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_type  varchar(16)  NOT NULL CHECK (customer_type IN ('individual', 'organization')),
  name           varchar(150) NOT NULL,
  email          varchar(255) NOT NULL UNIQUE,
  phone          varchar(32),
  created_at     timestamptz  NOT NULL DEFAULT now(),
  updated_at     timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE vehicles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vin         varchar(17),
  make        varchar(80)  NOT NULL,
  model       varchar(80)  NOT NULL,
  model_year  smallint     NOT NULL,
  variant     varchar(80),
  engine      varchar(80),
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX vehicles_vin_unique ON vehicles (vin) WHERE vin IS NOT NULL;

CREATE TABLE customer_vehicles (
  customer_id uuid        NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  vehicle_id  uuid        NOT NULL REFERENCES vehicles (id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, vehicle_id)
);

CREATE INDEX customer_vehicles_vehicle_idx ON customer_vehicles (vehicle_id);

-- ---------------------------------------------------------------------------
-- Appointments
-- ---------------------------------------------------------------------------

CREATE TABLE appointments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dealership_id   uuid        NOT NULL REFERENCES dealerships (id),
  customer_id     uuid        NOT NULL REFERENCES customers (id),
  vehicle_id      uuid        NOT NULL REFERENCES vehicles (id),
  service_id      uuid        NOT NULL,
  technician_id   uuid        NOT NULL,
  service_bay_id  uuid        NOT NULL,
  start_at        timestamptz NOT NULL,
  end_at          timestamptz NOT NULL,
  status          varchar(16) NOT NULL DEFAULT 'Scheduled',
  checked_in_at   timestamptz,
  completed_at    timestamptz,
  cancelled_at    timestamptz,
  no_show_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  -- BR-002: Service, Technician and Service Bay belong to the appointment's dealership
  CONSTRAINT appointments_service_same_dealership
    FOREIGN KEY (service_id, dealership_id) REFERENCES services (id, dealership_id),
  CONSTRAINT appointments_technician_same_dealership
    FOREIGN KEY (technician_id, dealership_id) REFERENCES technicians (id, dealership_id),
  CONSTRAINT appointments_service_bay_same_dealership
    FOREIGN KEY (service_bay_id, dealership_id) REFERENCES service_bays (id, dealership_id),

  CONSTRAINT appointments_valid_interval CHECK (end_at > start_at),
  CONSTRAINT appointments_valid_status
    CHECK (status IN ('Scheduled', 'Checked-in', 'Completed', 'Cancelled', 'No-show')),

  -- BR-012 / BR-012a: no overlapping active appointments, half-open [start, end)
  CONSTRAINT appointments_no_technician_overlap EXCLUDE USING gist (
    technician_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  ) WHERE (status IN ('Scheduled', 'Checked-in')),

  CONSTRAINT appointments_no_service_bay_overlap EXCLUDE USING gist (
    service_bay_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  ) WHERE (status IN ('Scheduled', 'Checked-in')),

  CONSTRAINT appointments_no_vehicle_overlap EXCLUDE USING gist (
    vehicle_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  ) WHERE (status IN ('Scheduled', 'Checked-in'))
);

CREATE INDEX appointments_dealership_start_idx ON appointments (dealership_id, start_at);
CREATE INDEX appointments_vehicle_start_idx ON appointments (vehicle_id, start_at DESC);
CREATE INDEX appointments_scheduled_start_idx ON appointments (start_at) WHERE status = 'Scheduled';
