-- Mehrfahrlehrer-Fahrschul-Mandantenfähigkeit, Fahrzeug-Sharing, Schüler-Favoriten & Zuteiler-Rolle (v2.0.0)

-- 1. Übergeordnete Mandanten-Ebene: Fahrschulen
CREATE TABLE IF NOT EXISTS driving_schools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  dpa_accepted_at TIMESTAMPTZ,
  dpa_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Persönliche Schüler-Favoriten je Fahrlehrer (N:M)
CREATE TABLE IF NOT EXISTS instructor_student_favorites (
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (instructor_id, student_id)
);

-- 3. Einladungen für weitere Fahrlehrer, Zuteiler (dispatcher) & Fahrschulleitung
CREATE TABLE IF NOT EXISTS staff_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  invited_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('school_admin', 'instructor', 'dispatcher')),
  token_hash TEXT NOT NULL UNIQUE,
  token_encrypted TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  accepted_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Alte Rollen-, Sperrgrund- und Cascade-Constraints sauber bereinigen
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'users'
      AND c.contype = 'c'
      AND (
        pg_get_constraintdef(c.oid) ILIKE '%role%'
        OR pg_get_constraintdef(c.oid) ILIKE '%school_id%'
      )
  LOOP
    EXECUTE format('ALTER TABLE users DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'blocked_periods'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%reason%'
  LOOP
    EXECUTE format('ALTER TABLE blocked_periods DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  -- Legacy ON DELETE CASCADE auf users.instructor_id, branches.instructor_id, vehicles.instructor_id entfernen,
  -- damit das Löschen eines Kollegen niemals gemeinsame Filialen, Fahrzeuge oder Schüler kaskadierend löscht.
  FOR r IN
    SELECT t.relname AS tbl, c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
    WHERE t.relname IN ('users', 'branches', 'vehicles')
      AND c.contype = 'f'
      AND a.attname = 'instructor_id'
  LOOP
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', r.tbl, r.conname);
  END LOOP;
END $$;

-- 5. Neue Spalten ergänzen & FK-Sicherheit herstellen
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES driving_schools(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS primary_instructor_id UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE users
  ADD CONSTRAINT chk_users_role
    CHECK (role IN ('admin', 'platform_admin', 'school_admin', 'instructor', 'dispatcher', 'student')),
  ADD CONSTRAINT fk_users_instructor_set_null
    FOREIGN KEY (instructor_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE branches
  ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES driving_schools(id) ON DELETE CASCADE;

ALTER TABLE branches
  ALTER COLUMN instructor_id DROP NOT NULL,
  ADD CONSTRAINT fk_branches_instructor_set_null
    FOREIGN KEY (instructor_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES driving_schools(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS default_instructor_id UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE vehicles
  ALTER COLUMN instructor_id DROP NOT NULL,
  ADD CONSTRAINT fk_vehicles_instructor_set_null
    FOREIGN KEY (instructor_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES driving_schools(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE blocked_periods
  ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES driving_schools(id) ON DELETE CASCADE;

ALTER TABLE blocked_periods
  ADD CONSTRAINT chk_blocked_periods_reason
    CHECK (reason IN ('vacation', 'sick', 'holiday', 'other'));

-- 6. Bestehende Einzel-Fahrlehrer-Daten abwärtskompatibel in Fahrschulen überführen
DO $$
DECLARE
  inst RECORD;
  stu RECORD;
  new_school_id UUID;
  fallback_school_id UUID;
  dpa_accepted_val TIMESTAMPTZ;
  dpa_version_val TEXT;
BEGIN
  -- 6a. Für jeden vorhandenen Einzel-Fahrlehrer eine Fahrschule anlegen & zum school_admin aufwerten
  FOR inst IN
    SELECT id, full_name
    FROM users
    WHERE role IN ('instructor', 'school_admin')
      AND school_id IS NULL
    ORDER BY created_at ASC
  LOOP
    dpa_accepted_val := NULL;
    dpa_version_val := NULL;

    SELECT accepted_at, document_version
    INTO dpa_accepted_val, dpa_version_val
    FROM user_consents
    WHERE user_id = inst.id
      AND consent_type = 'dpa_avv'
    ORDER BY accepted_at DESC
    LIMIT 1;

    INSERT INTO driving_schools (name, dpa_accepted_at, dpa_version)
    VALUES (
      CASE
        WHEN COALESCE(BTRIM(inst.full_name), '') <> '' THEN 'Fahrschule ' || BTRIM(inst.full_name)
        ELSE 'Fahrschule'
      END,
      dpa_accepted_val,
      dpa_version_val
    )
    RETURNING id INTO new_school_id;

    UPDATE users
       SET school_id = new_school_id,
           role = 'school_admin'
     WHERE id = inst.id;
  END LOOP;

  -- Falls ausnahmsweise verwaiste Mitarbeiter/Schüler existieren, Fallback-Fahrschule anlegen
  SELECT id INTO fallback_school_id FROM driving_schools ORDER BY created_at ASC LIMIT 1;

  -- 6b. Bestehende Fahrschüler auf school_id & primary_instructor_id migrieren + als Favorit markieren
  FOR stu IN
    SELECT s.id, s.instructor_id, u_inst.school_id AS inst_school_id
    FROM users s
    LEFT JOIN users u_inst ON u_inst.id = s.instructor_id
    WHERE s.role = 'student'
  LOOP
    new_school_id := stu.inst_school_id;
    IF new_school_id IS NULL THEN
      IF fallback_school_id IS NULL THEN
        INSERT INTO driving_schools (name) VALUES ('Fahrschule Bestand') RETURNING id INTO fallback_school_id;
      END IF;
      new_school_id := fallback_school_id;
    END IF;

    UPDATE users
       SET school_id = COALESCE(school_id, new_school_id),
           primary_instructor_id = COALESCE(primary_instructor_id, stu.instructor_id)
     WHERE id = stu.id;
  END LOOP;

  INSERT INTO instructor_student_favorites (instructor_id, student_id)
  SELECT primary_instructor_id, id
  FROM users
  WHERE role = 'student'
    AND primary_instructor_id IS NOT NULL
  ON CONFLICT DO NOTHING;

  -- 6c. Filialen, Fahrzeuge, Sperrzeiten und Fahrten mit school_id verknüpfen
  UPDATE branches b
     SET school_id = u.school_id
    FROM users u
   WHERE b.instructor_id = u.id
     AND b.school_id IS NULL;

  UPDATE vehicles v
     SET school_id = u.school_id
    FROM users u
   WHERE v.instructor_id = u.id
     AND v.school_id IS NULL;

  UPDATE blocked_periods bp
     SET school_id = u.school_id
    FROM users u
   WHERE bp.instructor_id = u.id
     AND bp.school_id IS NULL;

  UPDATE planned_rides pr
     SET school_id = u.school_id,
         created_by_user_id = COALESCE(pr.created_by_user_id, pr.instructor_id)
    FROM users u
   WHERE pr.instructor_id = u.id
     AND pr.school_id IS NULL;

  UPDATE planned_rides pr
     SET school_id = s.school_id
    FROM users s
   WHERE pr.student_id = s.id
     AND pr.school_id IS NULL;

  UPDATE planned_rides pr
     SET created_by_user_id = COALESCE(created_by_user_id, instructor_id)
   WHERE created_by_user_id IS NULL;

  -- Sicherheitsnetz für hypothetische verwaiste Datensätze
  IF EXISTS (
    SELECT 1 FROM users WHERE role NOT IN ('admin', 'platform_admin') AND school_id IS NULL
  ) OR EXISTS (
    SELECT 1 FROM branches WHERE school_id IS NULL
  ) OR EXISTS (
    SELECT 1 FROM vehicles WHERE school_id IS NULL
  ) OR EXISTS (
    SELECT 1 FROM blocked_periods WHERE school_id IS NULL
  ) OR EXISTS (
    SELECT 1 FROM planned_rides WHERE school_id IS NULL
  ) THEN
    IF fallback_school_id IS NULL THEN
      INSERT INTO driving_schools (name) VALUES ('Fahrschule Bestand') RETURNING id INTO fallback_school_id;
    END IF;
    UPDATE users SET school_id = fallback_school_id WHERE role NOT IN ('admin', 'platform_admin') AND school_id IS NULL;
    UPDATE branches SET school_id = fallback_school_id WHERE school_id IS NULL;
    UPDATE vehicles SET school_id = fallback_school_id WHERE school_id IS NULL;
    UPDATE blocked_periods SET school_id = fallback_school_id WHERE school_id IS NULL;
    UPDATE planned_rides SET school_id = fallback_school_id WHERE school_id IS NULL;
  END IF;
END $$;

-- 7. NOT NULL & Mandanten-Constraint durchsetzen
ALTER TABLE users
  ADD CONSTRAINT chk_users_tenant_school_id
    CHECK (role IN ('admin', 'platform_admin') OR school_id IS NOT NULL);

ALTER TABLE branches ALTER COLUMN school_id SET NOT NULL;
ALTER TABLE vehicles ALTER COLUMN school_id SET NOT NULL;
ALTER TABLE blocked_periods ALTER COLUMN school_id SET NOT NULL;
ALTER TABLE planned_rides ALTER COLUMN school_id SET NOT NULL;

-- 8. Performante Indizes für mandantenbezogene Abfragen & Belegungsprüfungen
CREATE INDEX IF NOT EXISTS idx_users_school_role ON users(school_id, role);
CREATE INDEX IF NOT EXISTS idx_users_primary_instructor ON users(primary_instructor_id);
CREATE INDEX IF NOT EXISTS idx_branches_school ON branches(school_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_school ON vehicles(school_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_default_instructor ON vehicles(default_instructor_id);
CREATE INDEX IF NOT EXISTS idx_blocked_periods_school_dates ON blocked_periods(school_id, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_rides_school_date ON planned_rides(school_id, lesson_date);
CREATE INDEX IF NOT EXISTS idx_rides_school_vehicle_date ON planned_rides(school_id, vehicle_id, lesson_date);
CREATE INDEX IF NOT EXISTS idx_rides_school_student_date ON planned_rides(school_id, student_id, lesson_date);
CREATE INDEX IF NOT EXISTS idx_fav_student ON instructor_student_favorites(student_id);
CREATE INDEX IF NOT EXISTS idx_staff_invites_school ON staff_invites(school_id, created_at DESC);

-- 9. Atomare Datenbank-Prüfung gegen Fahrzeug-, Schüler- und Fahrlehrer-Doppelbelegungen innerhalb derselben Fahrschule
CREATE OR REPLACE FUNCTION check_planned_ride_school_conflicts()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  new_start TEXT;
  new_end TEXT;
BEGIN
  IF NEW.status IN ('cancelled', 'cancelled_by_student', 'no_show') THEN
    RETURN NEW;
  END IF;

  new_start := LEFT(NEW.start_time, 5);
  new_end := LEFT(NEW.end_time, 5);

  -- Serialisiert konkurrierende Schreibvorgänge für denselben Mandanten und Kalendertag
  PERFORM pg_advisory_xact_lock(hashtext(NEW.school_id::text || ':' || NEW.lesson_date::text));

  IF EXISTS (
    SELECT 1
    FROM planned_rides r
    WHERE r.school_id = NEW.school_id
      AND r.lesson_date = NEW.lesson_date
      AND r.id <> NEW.id
      AND r.student_id = NEW.student_id
      AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'no_show')
      AND LEFT(r.start_time, 5) < new_end
      AND new_start < LEFT(r.end_time, 5)
  ) THEN
    RAISE EXCEPTION 'STUDENT_TIME_CONFLICT' USING ERRCODE = '23P01';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM planned_rides r
    WHERE r.school_id = NEW.school_id
      AND r.lesson_date = NEW.lesson_date
      AND r.id <> NEW.id
      AND r.instructor_id = NEW.instructor_id
      AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'no_show')
      AND LEFT(r.start_time, 5) < new_end
      AND new_start < LEFT(r.end_time, 5)
  ) THEN
    RAISE EXCEPTION 'INSTRUCTOR_TIME_CONFLICT' USING ERRCODE = '23P01';
  END IF;

  IF NEW.vehicle_id IS NOT NULL OR NEW.secondary_vehicle_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM planned_rides r
      WHERE r.school_id = NEW.school_id
        AND r.lesson_date = NEW.lesson_date
        AND r.id <> NEW.id
        AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'no_show')
        AND LEFT(r.start_time, 5) < new_end
        AND new_start < LEFT(r.end_time, 5)
        AND (
          (NEW.vehicle_id IS NOT NULL AND (r.vehicle_id = NEW.vehicle_id OR r.secondary_vehicle_id = NEW.vehicle_id))
          OR (NEW.secondary_vehicle_id IS NOT NULL AND (r.vehicle_id = NEW.secondary_vehicle_id OR r.secondary_vehicle_id = NEW.secondary_vehicle_id))
        )
    ) THEN
      RAISE EXCEPTION 'VEHICLE_TIME_CONFLICT' USING ERRCODE = '23P01';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_planned_rides_school_conflicts ON planned_rides;
CREATE TRIGGER trg_planned_rides_school_conflicts
  BEFORE INSERT OR UPDATE ON planned_rides
  FOR EACH ROW
  EXECUTE FUNCTION check_planned_ride_school_conflicts();
