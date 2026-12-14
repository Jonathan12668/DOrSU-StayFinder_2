// Groups a property's real facility records into logical sections.
// Classification is by keyword in the stored amenity_name only —
// unknown names land in "Other" and nothing is invented.

export const FACILITY_GROUPS = [
  { id: 'connectivity', label: 'Connectivity', keywords: ['wifi', 'wi-fi', 'internet', 'ethernet', 'broadband', 'fiber', 'fibre', 'data'] },
  { id: 'utilities', label: 'Water & Utilities', keywords: ['water', 'electric', 'power', 'utility', 'utilities', 'aircon', 'air conditioning', 'air-conditioning', 'hot shower', 'heater'] },
  { id: 'kitchen', label: 'Kitchen', keywords: ['kitchen', 'cooking', 'stove', 'refrigerator', 'fridge', 'microwave', 'sink', 'utensil'] },
  { id: 'laundry', label: 'Laundry', keywords: ['laundry', 'washing', 'dryer', 'washer'] },
  { id: 'security', label: 'Security', keywords: ['security', 'cctv', 'guard', 'gate', 'lock', 'fence', 'alarm', 'fire'] },
  { id: 'shared', label: 'Shared Spaces', keywords: ['lounge', 'study', 'common', 'shared', 'living', 'rooftop', 'balcony', 'terrace', 'garden', 'courtyard', 'dining'] },
  { id: 'parking', label: 'Parking', keywords: ['parking', 'garage', 'carport', 'motorcycle', 'bicycle', 'bike'] },
];

const OTHER = { id: 'other', label: 'Other Facilities', keywords: [] };

export function facilityGroupFor(name = '') {
  const text = String(name).toLowerCase();
  for (const group of FACILITY_GROUPS) {
    if (group.keywords.some(keyword => text.includes(keyword))) return group.id;
  }
  return OTHER.id;
}

/** Returns [{id,label,items:[amenity]}] in display order, empty groups omitted. */
export function groupFacilities(amenities = []) {
  const byId = new Map(FACILITY_GROUPS.map(g => [g.id, { ...g, items: [] }]));
  byId.set(OTHER.id, { ...OTHER, items: [] });
  for (const amenity of amenities) {
    if (!amenity?.amenity_name) continue;
    byId.get(facilityGroupFor(amenity.amenity_name)).items.push(amenity);
  }
  return [...byId.values()].filter(group => group.items.length > 0);
}
