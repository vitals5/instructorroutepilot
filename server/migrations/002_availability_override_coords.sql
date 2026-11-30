-- GPS-Koordinaten für abweichende Abholorte in Schüler-Zeitfenstern
ALTER TABLE student_availabilities
  ADD COLUMN IF NOT EXISTS pickup_override_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS pickup_override_lng DOUBLE PRECISION;
