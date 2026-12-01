/**
 * Batangas legislative districts (RA 10673) grouped by municipality/city.
 * Used to label barangays with a district number and to filter COA views.
 */
export const BATANGAS_DISTRICT_NUMBERS = [1, 2, 3, 4, 5, 6] as const;

export const BATANGAS_MUNICIPALITY_DISTRICTS: Record<string, number> = {
  // First District
  Balayan: 1,
  "Calaca City": 1,
  Calatagan: 1,
  Lemery: 1,
  Lian: 1,
  Nasugbu: 1,
  Taal: 1,
  Tuy: 1,
  // Second District
  Bauan: 2,
  Lobo: 2,
  Mabini: 2,
  "San Luis": 2,
  "San Pascual": 2,
  Tingloy: 2,
  // Third District
  "Tanauan City": 3,
  Agoncillo: 3,
  Alitagtag: 3,
  Balete: 3,
  Cuenca: 3,
  Laurel: 3,
  Malvar: 3,
  Mataasnakahoy: 3,
  "San Nicolas": 3,
  "Santa Teresita": 3,
  "Santo Tomas City": 3,
  Talisay: 3,
  // Fourth District
  Ibaan: 4,
  "Padre Garcia": 4,
  Rosario: 4,
  "San Jose": 4,
  "San Juan": 4,
  Taysan: 4,
  // Fifth District
  "Batangas City": 5,
  // Sixth District
  "Lipa City": 6,
};

export function districtForMunicipality(
  municipality: string | null | undefined,
): number | null {
  if (!municipality) return null;
  return BATANGAS_MUNICIPALITY_DISTRICTS[municipality.trim()] ?? null;
}

export function splitCanonicalBarangay(canonical: string): {
  barangay: string;
  municipality: string;
} {
  const trimmed = canonical.trim();
  const separator = trimmed.lastIndexOf(", ");
  if (separator === -1) {
    return { barangay: trimmed, municipality: "" };
  }

  return {
    barangay: trimmed.slice(0, separator),
    municipality: trimmed.slice(separator + 2),
  };
}

export function districtForBarangay(canonical: string): number | null {
  return districtForMunicipality(splitCanonicalBarangay(canonical).municipality);
}
