import { describe, expect, it } from 'vitest';
import { facilityGroupFor, groupFacilities } from './facilities';

describe('facilityGroupFor', () => {
  it('classifies by keyword', () => {
    expect(facilityGroupFor('Free WiFi')).toBe('connectivity');
    expect(facilityGroupFor('Water refilling station')).toBe('utilities');
    expect(facilityGroupFor('Shared kitchen')).toBe('kitchen');
    expect(facilityGroupFor('Laundry area')).toBe('laundry');
    expect(facilityGroupFor('24/7 CCTV')).toBe('security');
    expect(facilityGroupFor('Study lounge')).toBe('shared');
    expect(facilityGroupFor('Elevator')).toBe('other');
  });
});

describe('groupFacilities', () => {
  it('groups real records, omits empty groups, keeps unknown in Other', () => {
    const groups = groupFacilities([
      { id: 1, amenity_name: 'Free WiFi' },
      { id: 2, amenity_name: 'Parking space' },
      { id: 3, amenity_name: 'Elevator' },
      { id: 4, amenity_name: 'Study area' },
    ]);
    expect(groups.map(g => g.id)).toEqual(['connectivity', 'shared', 'parking', 'other']);
    expect(groups[3].items[0].amenity_name).toBe('Elevator');
    expect(groupFacilities([])).toEqual([]);
  });
});
