/** An object as it arrives in a TP response, before the parser checks it. */
type RawJsonObject = Record<string, unknown>;

/** A minimal roster response with one Dwarf lineman. */
export function rosterBody(overrides: RawJsonObject = {}): RawJsonObject {
  return {
    id: 123,
    teamName: 'The Dwarf Team',
    teamRace: 'Dwarf_BB2025',
    player: { applicationUserId: 'guid-coach-1', userNameToShow: 'Coach One' },
    lineUps: [
      {
        id: 2412443,
        name: 'The Agitated Deviation',
        number: 1,
        lineUpMasterId: 952,
        rosterId: 123,
        position: 'Dwarf Lineman',
        isBigGuy: false,
        totalStarPlayerPoints: 23,
      },
    ],
    rosterMaster: {
      name: 'Dwarf',
      starPlayersMasters: [
        {
          id: 5001,
          position: 'Grim Ironjaw',
          ma: 5,
          st: 4,
          ag: 4,
          pa: 5,
          av: 10,
        },
        {
          id: 5002,
          position: "Morg 'n' Thorg",
          ma: 6,
          st: 6,
          ag: 3,
          pa: 4,
          av: 11,
        },
      ],
      lineUpMasters: [
        {
          id: 952,
          position: 'Dwarf Lineman',
          ma: 5,
          st: 3,
          ag: 4,
          pa: 6,
          av: 9,
        },
        {
          id: 953,
          position: 'Dwarf Runner',
          ma: 6,
          st: 3,
          ag: 3,
          pa: 4,
          av: 8,
        },
      ],
    },
    ...overrides,
  };
}

/** One lineUps entry, matching the one in rosterBody(). */
export function lineUp(overrides: RawJsonObject = {}): RawJsonObject {
  return {
    id: 2412443,
    name: 'The Agitated Deviation',
    number: 1,
    lineUpMasterId: 952,
    rosterId: 123,
    position: 'Dwarf Lineman',
    isBigGuy: false,
    totalStarPlayerPoints: 23,
    ...overrides,
  };
}
