-- HireTrack schema (version 2). Safe to run repeatedly.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'ta_business'
    CONSTRAINT users_role_check CHECK (role IN ('admin','ta_business','ta_operational','supervisor')),
  created_at TIMESTAMPTZ DEFAULT now()
);
-- Bumped on password or role change; tokens carrying an older number stop working (v7).
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS divisions (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Man power plan: hiring target per division, period and position.
CREATE TABLE IF NOT EXISTS mpp_targets (
  id SERIAL PRIMARY KEY,
  division_id INT NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  period_type TEXT NOT NULL CHECK (period_type IN ('month','semester','year')),
  period_start DATE NOT NULL,            -- first day of the month / semester (Jan or Jul) / year
  position TEXT NOT NULL,                -- matched to job titles in the division (case-insensitive)
  target INT NOT NULL CHECK (target > 0),
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (division_id, period_type, period_start, position)
);

CREATE TABLE IF NOT EXISTS jobs (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  division_id INT NOT NULL REFERENCES divisions(id) ON DELETE RESTRICT,
  category TEXT NOT NULL CHECK (category IN ('business','operational')),
  location TEXT,
  min_education TEXT,
  headcount INT NOT NULL DEFAULT 1 CHECK (headcount > 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  closing_date DATE,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobs_division_idx ON jobs (division_id);

CREATE TABLE IF NOT EXISTS candidates (
  id SERIAL PRIMARY KEY,
  nik CHAR(16) UNIQUE NOT NULL CHECK (nik ~ '^[0-9]{16}$'),
  full_name TEXT NOT NULL,
  birth_date DATE NOT NULL,              -- derived from NIK
  gender CHAR(1) NOT NULL CHECK (gender IN ('M','F')),  -- derived from NIK
  province_code CHAR(2) NOT NULL,        -- derived from NIK
  phone TEXT,
  email TEXT,
  city TEXT,
  education TEXT,
  experience_years NUMERIC(4,1) CHECK (experience_years >= 0),
  skills TEXT,
  expected_salary BIGINT CHECK (expected_salary >= 0),
  source TEXT,
  notes TEXT,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by INT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS candidates_name_trgm ON candidates USING gin (full_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS candidates_skills_trgm ON candidates USING gin (skills gin_trgm_ops);
CREATE INDEX IF NOT EXISTS candidates_city_trgm ON candidates USING gin (city gin_trgm_ops);
CREATE INDEX IF NOT EXISTS candidates_nik_prefix ON candidates (nik bpchar_pattern_ops);
-- Phone digits only, with +62 / 62 written as 0, so "0812-3456-7890" and "+62 812 3456 7890" match (v7).
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS phone_norm TEXT
  GENERATED ALWAYS AS (NULLIF(regexp_replace(regexp_replace(phone, '[^0-9]', '', 'g'), '^62', '0'), '')) STORED;
CREATE INDEX IF NOT EXISTS candidates_phone_trgm ON candidates USING gin (phone_norm gin_trgm_ops);
CREATE INDEX IF NOT EXISTS candidates_email_trgm ON candidates USING gin (email gin_trgm_ops);
CREATE INDEX IF NOT EXISTS candidates_education_idx ON candidates (education);
CREATE INDEX IF NOT EXISTS candidates_created_idx ON candidates (created_by, created_at);

-- A candidate's place in one job's pipeline. A candidate can be in many pipelines.
CREATE TABLE IF NOT EXISTS applications (
  id SERIAL PRIMARY KEY,
  candidate_id INT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  job_id INT NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  stage TEXT NOT NULL DEFAULT 'applied'
    CHECK (stage IN ('applied','screening','interview','offer','hired','rejected')),
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  stage_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (candidate_id, job_id)
);
CREATE INDEX IF NOT EXISTS applications_job_idx ON applications (job_id, stage);
CREATE INDEX IF NOT EXISTS applications_created_idx ON applications (created_at);

-- Every stage change, written automatically by the server.
CREATE TABLE IF NOT EXISTS stage_history (
  id SERIAL PRIMARY KEY,
  application_id INT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  from_stage TEXT,
  to_stage TEXT NOT NULL,
  changed_by INT REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stage_history_app_idx ON stage_history (application_id, changed_at);
CREATE INDEX IF NOT EXISTS stage_history_time_idx ON stage_history (changed_at, to_stage);

-- Planned dates for a pipeline step (e.g. an interview on 15 Dec at 10:00), shown on the Schedule calendar.
CREATE TABLE IF NOT EXISTS schedules (
  id SERIAL PRIMARY KEY,
  application_id INT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('screening','interview','offer')),
  starts_at TIMESTAMPTZ NOT NULL,
  location TEXT,                         -- room, address or meeting link
  note TEXT,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by INT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Rescheduling: the time it was moved from, how often, and why (latest reschedule).
ALTER TABLE schedules ADD COLUMN IF NOT EXISTS previous_starts_at TIMESTAMPTZ;
ALTER TABLE schedules ADD COLUMN IF NOT EXISTS reschedule_count INT NOT NULL DEFAULT 0;
ALTER TABLE schedules ADD COLUMN IF NOT EXISTS reschedule_reason TEXT;
-- Planned dates are never deleted by users: they are cancelled and stay visible.
ALTER TABLE schedules ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','cancelled'));
ALTER TABLE schedules ADD COLUMN IF NOT EXISTS cancelled_by INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE schedules ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE schedules ADD COLUMN IF NOT EXISTS cancel_reason TEXT;          -- optional note
ALTER TABLE schedules ADD COLUMN IF NOT EXISTS cancel_reason_code TEXT;     -- CANCEL_REASONS in shared/hr.mjs (v7)

-- Log of everything that happened to a planned date, written automatically by the server.
CREATE TABLE IF NOT EXISTS schedule_events (
  id SERIAL PRIMARY KEY,
  schedule_id INT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('planned','rescheduled','cancelled')),
  stage TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,        -- the (new) time at that moment
  previous_starts_at TIMESTAMPTZ,        -- for 'rescheduled'
  reason TEXT,
  changed_by INT REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS schedule_events_schedule_idx ON schedule_events (schedule_id, changed_at);
CREATE INDEX IF NOT EXISTS schedules_time_idx ON schedules (starts_at);
CREATE INDEX IF NOT EXISTS schedules_app_idx ON schedules (application_id, starts_at);
CREATE INDEX IF NOT EXISTS jobs_closing_idx ON jobs (closing_date);
