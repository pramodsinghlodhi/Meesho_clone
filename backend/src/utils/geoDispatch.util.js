const EARTH_RADIUS_KM = 6371;

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Computes the Haversine distance in kilometers between two coordinates, rounded to 2 decimals.
 * Returns `null` if any coordinate is not a finite number.
 */
export function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lon2)
  ) {
    return null;
  }

  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const d = EARTH_RADIUS_KM * c;

  return Math.round(d * 100) / 100;
}

/**
 * Filters online, KYC-approved riders and ranks them by radius match, pincode match, distance, and active stops.
 */
export function rankNearbyDrivers({
  originLat,
  originLon,
  destinationPincode,
  riders = [],
  maxRadiusKm = 5,
}) {
  const pincode = String(destinationPincode || '').trim();
  const radiusLimit = Number(maxRadiusKm);

  return (Array.isArray(riders) ? riders : [])
    .filter((r) => r && r.isOnline === true && r.kycStatus === 'APPROVED')
    .map((r) => {
      const distanceKm = haversineDistanceKm(
        originLat,
        originLon,
        r.currentLatitude,
        r.currentLongitude
      );
      const withinRadius = distanceKm !== null && distanceKm <= radiusLimit;
      const servicePincodes = Array.isArray(r.servicePincodes)
        ? r.servicePincodes.map((p) => String(p).trim())
        : [];
      const warehousePincode = r.assignedWarehouse?.pincode
        ? String(r.assignedWarehouse.pincode).trim()
        : '';
      const pincodeMatch = Boolean(
        pincode && (servicePincodes.includes(pincode) || warehousePincode === pincode)
      );
      const activeStopsCount =
        typeof r._count?.runsheets === 'number'
          ? r._count.runsheets
          : r.activeStopsCount || 0;

      const matchScore =
        (withinRadius ? 1000 : 0) +
        (pincodeMatch ? 500 : 0) -
        (distanceKm ?? 999) -
        activeStopsCount * 2;

      return {
        id: r.id,
        name: r.name,
        phone: r.phone,
        vehicleType: r.vehicleType,
        vehicleNumber: r.vehicleNumber,
        isOnline: r.isOnline,
        kycStatus: r.kycStatus,
        currentLatitude: r.currentLatitude,
        currentLongitude: r.currentLongitude,
        servicePincodes,
        distanceKm,
        withinRadius,
        pincodeMatch,
        activeStopsCount,
        matchScore,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore);
}
