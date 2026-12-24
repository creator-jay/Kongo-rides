// Fare in whole Kenyan shillings. The settings come from the fare_settings table.
export function estimateFare(distanceKm, durationMin, settings) {
  const { base_fare, per_km, per_min, min_fare } = settings;
  const fare = Number(base_fare) + Number(per_km) * distanceKm + Number(per_min) * durationMin;
  return Math.round(Math.max(fare, Number(min_fare)));
}
