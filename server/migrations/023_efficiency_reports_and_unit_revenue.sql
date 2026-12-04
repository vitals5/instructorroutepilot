-- 023: Wirtschaftlichkeits-, Leerfahrten- & Fuhrparkauslastungs-Report + Stundensatz-Multiplikator

-- 1. Optionaler durchschnittlicher Brutto-/Netto-Ertrag pro 45-Minuten-Einheit (für ROI-Auswertung)
ALTER TABLE driving_schools
  ADD COLUMN IF NOT EXISTS avg_unit_revenue_eur NUMERIC(8,2);

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_avg_unit_revenue_eur,
  ADD CONSTRAINT chk_driving_schools_avg_unit_revenue_eur
    CHECK (
      avg_unit_revenue_eur IS NULL
      OR (avg_unit_revenue_eur >= 0 AND avg_unit_revenue_eur <= 1000)
    );

-- 2. Performante Aggregations-Indizes auf planned_rides (lesson_date + status / vehicle_id / secondary_vehicle_id)
CREATE INDEX IF NOT EXISTS idx_planned_rides_school_date_status
  ON planned_rides (school_id, lesson_date, status);

CREATE INDEX IF NOT EXISTS idx_planned_rides_vehicle_date
  ON planned_rides (vehicle_id, lesson_date);

CREATE INDEX IF NOT EXISTS idx_planned_rides_secondary_vehicle_date
  ON planned_rides (secondary_vehicle_id, lesson_date)
  WHERE secondary_vehicle_id IS NOT NULL;
