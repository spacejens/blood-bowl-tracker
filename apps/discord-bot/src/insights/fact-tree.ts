import type { FactNode, FactTreeDeps } from './fact-tree.types';

/**
 * buildFactTree is a pure function invoked once by FactTreeFactoryService,
 * which injects the fact services below through DI and passes them straight
 * through as the FactTreeDeps bag.
 */
export function buildFactTree(deps: FactTreeDeps): FactNode {
  return {
    coach: {
      list: {
        supportsLeague: true,
        supportsEra: true,
        supportsCompetition: false,
        supportsMatchCategory: false,
        resolve: (scope) => deps.coachesList.resolve(scope),
      },
      toplist: {
        matches: {
          played: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'No life outside the dugout',
              description: 'Coaches ranked by matches played.',
            },
            resolve: (scope) => deps.coachToplist.resolveMatchesPlayed(scope),
          },
          won: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: "Nuffle's favourite children",
              description: 'Coaches ranked by matches won.',
            },
            resolve: (scope) => deps.coachToplist.resolveMatchesWon(scope),
          },
          lost: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: "Lifetime members of the Losers' Lodge",
              description: 'Coaches ranked by matches lost.',
            },
            resolve: (scope) => deps.coachToplist.resolveMatchesLost(scope),
          },
          drawn: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Diplomats of the Sacred Stalemate',
              description: 'Coaches ranked by matches drawn.',
            },
            resolve: (scope) => deps.coachToplist.resolveMatchesDrawn(scope),
          },
        },
        teams: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: false,
          supportsMatchCategory: false,
          toplist: {
            headline: 'Serial franchise abandoners',
            description:
              'Coaches ranked by the number of teams they have coached.',
          },
          resolve: (scope) => deps.coachToplist.resolveTeams(scope),
        },
        competitions: {
          played: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Never says no to an invitation',
              description:
                'Coaches ranked by the number of competitions their teams have entered. With a match category, only competitions where they played such a match count.',
            },
            resolve: (scope) =>
              deps.coachToplist.resolveCompetitionsPlayed(scope),
          },
        },
        eras: {
          active: {
            supportsLeague: false,
            supportsEra: false,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Older than the rulebook',
              description:
                'Coaches ranked by the number of eras their teams have existed in.',
            },
            resolve: () => deps.coachToplist.resolveErasActive(),
          },
        },
        fouls: {
          committed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Patrons of the Steel-Capped Boot',
              description: 'Coaches ranked by fouls committed by their teams.',
            },
            resolve: (scope) => deps.coachToplist.resolveFoulsCommitted(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Human doormats union',
              description:
                'Coaches ranked by fouls committed against their teams.',
            },
            resolve: (scope) => deps.coachToplist.resolveFoulsSuffered(scope),
          },
        },
        sent_off: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: false,
          supportsMatchCategory: true,
          toplist: {
            headline: "The referees' most wanted",
            description: 'Coaches ranked by times their players were sent off.',
          },
          resolve: (scope) => deps.coachToplist.resolveTimesSentOff(scope),
        },
        touchdowns: {
          scored: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'End zone real estate tycoons',
              description:
                'Coaches ranked by touchdowns scored by their teams.',
            },
            resolve: (scope) =>
              deps.coachToplist.resolveTouchdownsScored(scope),
          },
          // Per-match averages over coaches with at least five matches in
          // scope. No competition scope: the matches behind an average are
          // scoped by league, era and category only.
          average: {
            scored: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Cheerleader overtime bills',
                  description:
                    'Coaches ranked by average touchdowns scored per match, highest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageTouchdownsScoredDescending(
                    scope,
                  ),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Allergic to the end zone',
                  description:
                    'Coaches ranked by average touchdowns scored per match, lowest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageTouchdownsScoredAscending(
                    scope,
                  ),
              },
            },
            conceded: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Honorary doormen of the end zone',
                  description:
                    'Coaches ranked by average touchdowns conceded per match, highest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageTouchdownsConcededDescending(
                    scope,
                  ),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Keepers of the bolted gate',
                  description:
                    'Coaches ranked by average touchdowns conceded per match, lowest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageTouchdownsConcededAscending(
                    scope,
                  ),
              },
            },
          },
        },
        completions: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: false,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Professors of the forward pass',
            description: 'Coaches ranked by passes completed by their teams.',
          },
          resolve: (scope) => deps.coachToplist.resolveCompletions(scope),
        },
        interceptions: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: false,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Guild of airborne pickpockets',
            description: 'Coaches ranked by interceptions made by their teams.',
          },
          resolve: (scope) => deps.coachToplist.resolveInterceptions(scope),
        },
        deflections: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: false,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Swatters of the sacred pigskin',
            description: 'Coaches ranked by passes deflected by their teams.',
          },
          resolve: (scope) => deps.coachToplist.resolveDeflections(scope),
        },
        casualties: {
          caused: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: "The apothecaries' best friends",
              description:
                'Coaches ranked by casualties their teams have inflicted. Fouls do not count.',
            },
            resolve: (scope) =>
              deps.coachToplist.resolveCasualtiesCaused(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Loyalty card holders at the infirmary',
              description:
                'Coaches ranked by casualties their teams have suffered.',
            },
            resolve: (scope) =>
              deps.coachToplist.resolveCasualtiesSuffered(scope),
          },
          // Per-match averages; same floor and scopes as the touchdown averages.
          average: {
            caused: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Violence, served fresh every match',
                  description:
                    'Coaches ranked by average casualties inflicted per match, highest first. Fouls do not count. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageCasualtiesCausedDescending(
                    scope,
                  ),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Hugs, not hits',
                  description:
                    'Coaches ranked by average casualties inflicted per match, lowest first. Fouls do not count. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageCasualtiesCausedAscending(
                    scope,
                  ),
              },
            },
            suffered: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: "Stretcher-bearers' job security",
                  description:
                    'Coaches ranked by average casualties suffered per match, highest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageCasualtiesSufferedDescending(
                    scope,
                  ),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Wrapped in the finest bubble wrap',
                  description:
                    'Coaches ranked by average casualties suffered per match, lowest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageCasualtiesSufferedAscending(
                    scope,
                  ),
              },
            },
          },
        },
        injuries: {
          serious: {
            caused: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
              toplist: {
                headline: "Bone-breakers' fraternity",
                description:
                  'Coaches ranked by serious injuries their teams have inflicted. Fouls do not count.',
              },
              resolve: (scope) =>
                deps.coachToplist.resolveSeriousInjuriesCaused(scope),
            },
            suffered: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
              toplist: {
                headline: "Splint collectors' society",
                description:
                  'Coaches ranked by serious injuries their teams have suffered.',
              },
              resolve: (scope) =>
                deps.coachToplist.resolveSeriousInjuriesSuffered(scope),
            },
            // Per-match averages; same floor and scopes as the casualty averages.
            average: {
              caused: {
                descending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Loudest crunch per afternoon',
                    description:
                      'Coaches ranked by average serious injuries inflicted per match, highest first. Fouls do not count. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.coachAverageToplist.resolveAverageSeriousInjuriesCausedDescending(
                      scope,
                    ),
                },
                ascending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: "Gentle tacklers' tea circle",
                    description:
                      'Coaches ranked by average serious injuries inflicted per match, lowest first. Fouls do not count. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.coachAverageToplist.resolveAverageSeriousInjuriesCausedAscending(
                      scope,
                    ),
                },
              },
              suffered: {
                descending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Bones made of stale biscuit',
                    description:
                      'Coaches ranked by average serious injuries suffered per match, highest first. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.coachAverageToplist.resolveAverageSeriousInjuriesSufferedDescending(
                      scope,
                    ),
                },
                ascending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Suspiciously sturdy skeletons',
                    description:
                      'Coaches ranked by average serious injuries suffered per match, lowest first. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.coachAverageToplist.resolveAverageSeriousInjuriesSufferedAscending(
                      scope,
                    ),
                },
              },
            },
          },
          lasting: {
            caused: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
              toplist: {
                headline: 'Authors of permanent reminders',
                description:
                  'Coaches ranked by lasting injuries their teams have inflicted. Fouls do not count.',
              },
              resolve: (scope) =>
                deps.coachToplist.resolveLastingInjuriesCaused(scope),
            },
            suffered: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
              toplist: {
                headline: 'Proud employers of the walking wounded',
                description:
                  'Coaches ranked by lasting injuries their teams have suffered.',
              },
              resolve: (scope) =>
                deps.coachToplist.resolveLastingInjuriesSuffered(scope),
            },
            // Per-match averages; same floor and scopes as the casualty averages.
            average: {
              caused: {
                descending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Scar dispensers of distinction',
                    description:
                      'Coaches ranked by average lasting injuries inflicted per match, highest first. Fouls do not count. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.coachAverageToplist.resolveAverageLastingInjuriesCausedDescending(
                      scope,
                    ),
                },
                ascending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Leaves no mark behind',
                    description:
                      'Coaches ranked by average lasting injuries inflicted per match, lowest first. Fouls do not count. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.coachAverageToplist.resolveAverageLastingInjuriesCausedAscending(
                      scope,
                    ),
                },
              },
              suffered: {
                descending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Where promising careers go to limp',
                    description:
                      'Coaches ranked by average lasting injuries suffered per match, highest first. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.coachAverageToplist.resolveAverageLastingInjuriesSufferedDescending(
                      scope,
                    ),
                },
                ascending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Guardians of pretty faces',
                    description:
                      'Coaches ranked by average lasting injuries suffered per match, lowest first. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.coachAverageToplist.resolveAverageLastingInjuriesSufferedAscending(
                      scope,
                    ),
                },
              },
            },
          },
        },
        deaths: {
          caused: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Public enemies of the pitch',
              description:
                'Coaches ranked by opponents killed by their teams. Fouls do not count.',
            },
            resolve: (scope) => deps.coachToplist.resolveDeathsCaused(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Frequent flyers of the funeral parlour',
              description: 'Coaches ranked by their own players killed.',
            },
            resolve: (scope) => deps.coachToplist.resolveDeathsSuffered(scope),
          },
          // Per-match averages; same floor and scopes as the casualty averages.
          average: {
            caused: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'A murder a match keeps boredom away',
                  description:
                    'Coaches ranked by average opponents killed per match, highest first. Fouls do not count. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageDeathsCausedDescending(
                    scope,
                  ),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: "Wouldn't hurt a snotling",
                  description:
                    'Coaches ranked by average opponents killed per match, lowest first. Fouls do not count. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageDeathsCausedAscending(
                    scope,
                  ),
              },
            },
            suffered: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: "Never learn your players' names",
                  description:
                    'Coaches ranked by average own players killed per match, highest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageDeathsSufferedDescending(
                    scope,
                  ),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Mother hens of the locker room',
                  description:
                    'Coaches ranked by average own players killed per match, lowest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.coachAverageToplist.resolveAverageDeathsSufferedAscending(
                    scope,
                  ),
              },
            },
          },
        },
        trophies: {
          won: {
            // Counts every trophy_awards row tied to any of the coach's teams -
            // team-level awards and player-level awards their players won alike -
            // matching team.toplist.trophies.won's own counting, summed across
            // the coach's teams.
            supportsLeague: true,
            supportsEra: true,
            // The only competition-scopable coach toplist: a trophy award
            // belongs to a competition.
            supportsCompetition: true,
            // Deliberately no match-category support: a trophy award is not a
            // match event, so there is no category dimension to scope by.
            supportsMatchCategory: false,
            toplist: {
              headline: 'Needs a bigger mantelpiece',
              description:
                'Coaches ranked by trophies won by their teams and players.',
            },
            resolve: (scope) => deps.coachToplist.resolveTrophiesWon(scope),
          },
        },
        // Ranked by gold, summed over every team the coach has coached. A
        // bounty is neither tied to a competition nor a match event, so only
        // league and era (the era of the player the bounty is on) scope it.
        bounties: {
          posted: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Holders of the longest grudges',
              description:
                'Coaches ranked by bounty gold their teams have put up.',
            },
            resolve: (scope) => deps.coachBountyToplist.resolvePosted(scope),
          },
          placed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Most expensive dislike list',
              description:
                'Coaches ranked by bounty gold placed on their players.',
            },
            resolve: (scope) => deps.coachBountyToplist.resolvePlaced(scope),
          },
          claimed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: "Head-hunters' hall of fame",
              description:
                'Coaches ranked by bounty gold their teams have collected.',
            },
            resolve: (scope) => deps.coachBountyToplist.resolveClaimed(scope),
          },
          escaped: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Slipperiest employers alive',
              description:
                'Coaches ranked by bounty gold their players have escaped.',
            },
            resolve: (scope) => deps.coachBountyToplist.resolveEscaped(scope),
          },
        },
        timeBetweenMatches: {
          longest: {
            descending: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
              toplist: {
                headline: 'Gone fishing',
                description:
                  'Coaches ranked by their longest break between two consecutive matches, longest first. Only those with at least 2 matches are included.',
              },
              resolve: (scope) =>
                deps.coachToplist.resolveTimeBetweenMatchesDescending(scope),
            },
            ascending: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
              toplist: {
                headline: 'No holidays ever',
                description:
                  'Coaches ranked by their longest break between two consecutive matches, shortest first. Only those with at least 5 matches are included.',
              },
              resolve: (scope) =>
                deps.coachToplist.resolveTimeBetweenMatchesAscending(scope),
            },
          },
          average: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Practically sleeps at the stadium',
              description:
                'Coaches ranked by the average time between their matches, shortest first. Only those with at least 5 matches are included.',
            },
            resolve: (scope) =>
              deps.coachToplist.resolveAverageTimeBetweenMatches(scope),
          },
        },
      },
    },
    team: {
      toplist: {
        matches: {
          played: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Hardest working mud-stains',
              description: 'Teams ranked by matches played.',
            },
            resolve: (scope) => deps.teamToplist.resolveMatchesPlayed(scope),
          },
          won: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: "Bandwagon fans' dream clubs",
              description: 'Teams ranked by matches won.',
            },
            resolve: (scope) => deps.teamToplist.resolveMatchesWon(scope),
          },
          lost: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Charity of the year',
              description: 'Teams ranked by matches lost.',
            },
            resolve: (scope) => deps.teamToplist.resolveMatchesLost(scope),
          },
          drawn: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Nobody goes home happy',
              description: 'Teams ranked by matches drawn.',
            },
            resolve: (scope) => deps.teamToplist.resolveMatchesDrawn(scope),
          },
          // How eventful the team's matches are: every match event of each
          // match, averaged per match over teams with at least five matches
          // in scope. Like the other per-match averages it takes league, era
          // and category but not competition.
          eventful: {
            descending: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
              toplist: {
                headline: 'Worth every coin of the ticket',
                description:
                  'Teams ranked by the average number of recorded events in their matches, whichever side they belong to, most eventful first. Only those with at least 5 matches are included.',
              },
              resolve: (scope) =>
                deps.teamToplist.resolveEventfulMatchesDescending(scope),
            },
            ascending: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
              toplist: {
                headline: 'Sold as a sleeping aid',
                description:
                  'Teams ranked by the average number of recorded events in their matches, whichever side they belong to, least eventful first. Only those with at least 5 matches are included.',
              },
              resolve: (scope) =>
                deps.teamToplist.resolveEventfulMatchesAscending(scope),
            },
          },
        },
        competitions: {
          played: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Will play for beer money',
              description:
                'Teams ranked by the number of competitions entered. With a match category, only competitions where they played such a match count.',
            },
            resolve: (scope) =>
              deps.teamToplist.resolveCompetitionsPlayed(scope),
          },
        },
        eras: {
          active: {
            supportsLeague: false,
            supportsEra: false,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Ancient and still kicking',
              description:
                'Teams ranked by the number of eras they have existed in.',
            },
            resolve: () => deps.teamToplist.resolveErasActive(),
          },
        },
        // Every player the team has had, whatever their status; journeymen
        // and star players are left out. A player row has no competition or
        // match, so only the league and era scopes apply.
        players: {
          total: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'The revolving door academy',
              description:
                'Teams ranked by how many players they have had, including the dead, retired and departed (not journeymen or star players).',
            },
            resolve: (scope) => deps.teamToplist.resolvePlayersTotal(scope),
          },
        },
        trophies: {
          won: {
            // Counts every trophy_awards row tied to the team - team-level
            // awards and player-level awards its players won alike - matching
            // the team deepdive's own trophy count.
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            // Deliberately no match-category support: a trophy award is not a
            // match event, so there is no category dimension to scope by.
            supportsMatchCategory: false,
            toplist: {
              headline: 'Silverware hoarders anonymous',
              description:
                "Teams ranked by trophies won, including their players' awards.",
            },
            resolve: (scope) => deps.teamToplist.resolveTrophiesWon(scope),
          },
        },
        touchdowns: {
          scored: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: "Cheerleaders' union favourites",
              description: 'Teams ranked by touchdowns scored.',
            },
            resolve: (scope) => deps.teamToplist.resolveTouchdownsScored(scope),
          },
          // Per-match averages over teams with at least five matches in
          // scope. No competition scope: like matches played, the matches
          // behind an average are scoped by league, era and category only.
          average: {
            scored: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Fireworks budget destroyers',
                  description:
                    'Teams ranked by average touchdowns scored per match, highest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageTouchdownsScoredDescending(
                    scope,
                  ),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Lost without a map',
                  description:
                    'Teams ranked by average touchdowns scored per match, lowest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageTouchdownsScoredAscending(
                    scope,
                  ),
              },
            },
            conceded: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Open house every match day',
                  description:
                    'Teams ranked by average touchdowns conceded per match, highest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageTouchdownsConcededDescending(
                    scope,
                  ),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Trespassers will be flattened',
                  description:
                    'Teams ranked by average touchdowns conceded per match, lowest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageTouchdownsConcededAscending(
                    scope,
                  ),
              },
            },
          },
        },
        completions: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Friends of the flying pigskin',
            description: 'Teams ranked by passes completed.',
          },
          resolve: (scope) => deps.teamToplist.resolveCompletions(scope),
        },
        interceptions: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Licensed air thieves',
            description: 'Teams ranked by interceptions made.',
          },
          resolve: (scope) => deps.teamToplist.resolveInterceptions(scope),
        },
        deflections: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Sworn enemies of the aerial game',
            description: 'Teams ranked by passes deflected.',
          },
          resolve: (scope) => deps.teamToplist.resolveDeflections(scope),
        },
        casualties: {
          caused: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Keeping the infirmary full',
              description:
                'Teams ranked by casualties inflicted. Fouls do not count.',
            },
            resolve: (scope) => deps.teamToplist.resolveCasualtiesCaused(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: 'The crash-test squads',
              description: 'Teams ranked by casualties suffered.',
            },
            resolve: (scope) =>
              deps.teamToplist.resolveCasualtiesSuffered(scope),
          },
          // Per-match averages, with the same floor and scopes as the touchdown
          // averages: league, era and category, not competition.
          average: {
            caused: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Bruises delivered on schedule',
                  description:
                    'Teams ranked by average casualties inflicted per match, highest first. Fouls do not count. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageCasualtiesCausedDescending(
                    scope,
                  ),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Pillow fighting league champions',
                  description:
                    'Teams ranked by average casualties inflicted per match, lowest first. Fouls do not count. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageCasualtiesCausedAscending(
                    scope,
                  ),
              },
            },
            suffered: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Punching bags with shirts on',
                  description:
                    'Teams ranked by average casualties suffered per match, highest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageCasualtiesSufferedDescending(
                    scope,
                  ),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Untouchables of the gridiron',
                  description:
                    'Teams ranked by average casualties suffered per match, lowest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageCasualtiesSufferedAscending(
                    scope,
                  ),
              },
            },
          },
        },
        injuries: {
          serious: {
            caused: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: true,
              supportsMatchCategory: true,
              toplist: {
                headline: 'Official suppliers to the bonesetters',
                description:
                  'Teams ranked by serious injuries inflicted. Fouls do not count.',
              },
              resolve: (scope) =>
                deps.teamToplist.resolveSeriousInjuriesCaused(scope),
            },
            suffered: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: true,
              supportsMatchCategory: true,
              toplist: {
                headline: 'Plaster cast enthusiasts',
                description: 'Teams ranked by serious injuries suffered.',
              },
              resolve: (scope) =>
                deps.teamToplist.resolveSeriousInjuriesSuffered(scope),
            },
            // Per-match averages; same floor and scopes as the casualty averages.
            average: {
              caused: {
                descending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Snap, crackle and pop merchants',
                    description:
                      'Teams ranked by average serious injuries inflicted per match, highest first. Fouls do not count. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.teamToplist.resolveAverageSeriousInjuriesCausedDescending(
                      scope,
                    ),
                },
                ascending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Polite enough to apologise',
                    description:
                      'Teams ranked by average serious injuries inflicted per match, lowest first. Fouls do not count. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.teamToplist.resolveAverageSeriousInjuriesCausedAscending(
                      scope,
                    ),
                },
              },
              suffered: {
                descending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Glass jaw collective',
                    description:
                      'Teams ranked by average serious injuries suffered per match, highest first. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.teamToplist.resolveAverageSeriousInjuriesSufferedDescending(
                      scope,
                    ),
                },
                ascending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Built like outhouses',
                    description:
                      'Teams ranked by average serious injuries suffered per match, lowest first. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.teamToplist.resolveAverageSeriousInjuriesSufferedAscending(
                      scope,
                    ),
                },
              },
            },
          },
          lasting: {
            caused: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: true,
              supportsMatchCategory: true,
              toplist: {
                headline: 'Gifts that keep on hurting',
                description:
                  'Teams ranked by lasting injuries inflicted. Fouls do not count.',
              },
              resolve: (scope) =>
                deps.teamToplist.resolveLastingInjuriesCaused(scope),
            },
            suffered: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: true,
              supportsMatchCategory: true,
              toplist: {
                headline: 'Peg legs and eye patches club',
                description: 'Teams ranked by lasting injuries suffered.',
              },
              resolve: (scope) =>
                deps.teamToplist.resolveLastingInjuriesSuffered(scope),
            },
            // Per-match averages; same floor and scopes as the casualty averages.
            average: {
              caused: {
                descending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Career counsellors of early retirement',
                    description:
                      'Teams ranked by average lasting injuries inflicted per match, highest first. Fouls do not count. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.teamToplist.resolveAverageLastingInjuriesCausedDescending(
                      scope,
                    ),
                },
                ascending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'No lasting hard feelings',
                    description:
                      'Teams ranked by average lasting injuries inflicted per match, lowest first. Fouls do not count. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.teamToplist.resolveAverageLastingInjuriesCausedAscending(
                      scope,
                    ),
                },
              },
              suffered: {
                descending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: "Pension fund's worst nightmare",
                    description:
                      'Teams ranked by average lasting injuries suffered per match, highest first. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.teamToplist.resolveAverageLastingInjuriesSufferedDescending(
                      scope,
                    ),
                },
                ascending: {
                  supportsLeague: true,
                  supportsEra: true,
                  supportsCompetition: false,
                  supportsMatchCategory: true,
                  toplist: {
                    headline: 'Remarkably intact after all these years',
                    description:
                      'Teams ranked by average lasting injuries suffered per match, lowest first. Only those with at least 5 matches are included.',
                  },
                  resolve: (scope) =>
                    deps.teamToplist.resolveAverageLastingInjuriesSufferedAscending(
                      scope,
                    ),
                },
              },
            },
          },
        },
        deaths: {
          caused: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: "Sponsors of the gravediggers' guild",
              description:
                'Teams ranked by opponents killed. Fouls do not count.',
            },
            resolve: (scope) => deps.teamToplist.resolveDeathsCaused(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: "The undertaker's best customers",
              description: 'Teams ranked by their own players killed.',
            },
            resolve: (scope) => deps.teamToplist.resolveDeathsSuffered(scope),
          },
          // Per-match averages; same floor and scopes as the casualty averages.
          average: {
            caused: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: "Grim Reaper's supporters club",
                  description:
                    'Teams ranked by average opponents killed per match, highest first. Fouls do not count. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageDeathsCausedDescending(scope),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: "Banned by the Necromancers' Union",
                  description:
                    'Teams ranked by average opponents killed per match, lowest first. Fouls do not count. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageDeathsCausedAscending(scope),
              },
            },
            suffered: {
              descending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: 'Short contracts guaranteed',
                  description:
                    'Teams ranked by average own players killed per match, highest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageDeathsSufferedDescending(
                    scope,
                  ),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
                toplist: {
                  headline: "Life insurers' darlings",
                  description:
                    'Teams ranked by average own players killed per match, lowest first. Only those with at least 5 matches are included.',
                },
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageDeathsSufferedAscending(scope),
              },
            },
          },
        },
        fouls: {
          committed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Association of the Accidental Stomp',
              description: 'Teams ranked by fouls committed.',
            },
            resolve: (scope) => deps.teamToplist.resolveFoulsCommitted(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: "Everyone's favourite doormats",
              description: 'Teams ranked by fouls committed against them.',
            },
            resolve: (scope) => deps.teamToplist.resolveFoulsSuffered(scope),
          },
        },
        sent_off: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Bribery budget badly needed',
            description: 'Teams ranked by times their players were sent off.',
          },
          resolve: (scope) => deps.teamToplist.resolveTimesSentOff(scope),
        },
        expensiveMistakes: {
          total: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Best parties',
              description:
                'Teams ranked by total money lost to expensive mistakes.',
            },
            resolve: (scope) => deps.expensiveMistakes.resolveTotal(scope),
          },
          biggest: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Legendary nights nobody remembers',
              description:
                'The single biggest expensive mistakes, ranked by money lost. A team can appear more than once.',
            },
            resolve: (scope) => deps.expensiveMistakes.resolveBiggest(scope),
          },
        },
        // Ranked by gold. A bounty is neither tied to a competition nor a
        // match event, so only league and era (the era of the player the
        // bounty is on) scope it.
        bounties: {
          posted: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Deepest pockets, pettiest hearts',
              description: 'Teams ranked by bounty gold they have put up.',
            },
            resolve: (scope) => deps.teamBountyToplist.resolvePosted(scope),
          },
          placed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Worth more dead than alive',
              description:
                'Teams ranked by bounty gold placed on their players.',
            },
            resolve: (scope) => deps.teamBountyToplist.resolvePlaced(scope),
          },
          claimed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Professional debt collectors',
              description: 'Teams ranked by bounty gold they have collected.',
            },
            resolve: (scope) => deps.teamBountyToplist.resolveClaimed(scope),
          },
          escaped: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: "Escape artists' guild",
              description:
                'Teams ranked by bounty gold their players have escaped.',
            },
            resolve: (scope) => deps.teamBountyToplist.resolveEscaped(scope),
          },
        },
        sppInMatch: {
          // One entry per team and match: a team with several outstanding
          // matches appears several times.
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'One glorious afternoon',
            description:
              "Teams ranked by the most star player points their players gained together in a single match. A team can appear more than once. Star players' points are not counted.",
          },
          resolve: (scope) => deps.teamSppInMatch.resolve(scope),
        },
      },
    },
    player: {
      toplist: {
        mvps: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: "Teacher's pets",
            description:
              'Players ranked by MVP awards won. Star players are left out.',
          },
          resolve: (scope) => deps.playerToplist.resolveMvps(scope),
        },
        touchdowns: {
          scored: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Shameless glory hogs',
              description:
                'Players ranked by touchdowns scored. Star players are left out.',
            },
            resolve: (scope) =>
              deps.playerToplist.resolveTouchdownsScored(scope),
          },
        },
        completions: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Arms worth insuring',
            description:
              'Players ranked by passes completed. Star players are left out.',
          },
          resolve: (scope) => deps.playerToplist.resolveCompletions(scope),
        },
        interceptions: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Sticky-fingered menaces',
            description:
              'Players ranked by interceptions made. Star players are left out.',
          },
          resolve: (scope) => deps.playerToplist.resolveInterceptions(scope),
        },
        deflections: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Professional party poopers',
            description:
              'Players ranked by passes deflected. Star players are left out.',
          },
          resolve: (scope) => deps.playerToplist.resolveDeflections(scope),
        },
        casualties: {
          caused: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Hired muscle of the year',
              description:
                'Players ranked by casualties inflicted. Fouls do not count. Star players are left out.',
            },
            resolve: (scope) =>
              deps.playerToplist.resolveCasualtiesCaused(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Most punchable face',
              description:
                'Players ranked by casualties suffered. Star players are left out.',
            },
            resolve: (scope) =>
              deps.playerToplist.resolveCasualtiesSuffered(scope),
          },
        },
        injuries: {
          serious: {
            caused: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: true,
              supportsMatchCategory: true,
              toplist: {
                headline: "The apothecary's arch-nemesis",
                description:
                  'Players ranked by serious injuries inflicted. Fouls do not count. Star players are left out.',
              },
              resolve: (scope) =>
                deps.playerToplist.resolveSeriousInjuriesCaused(scope),
            },
            suffered: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: true,
              supportsMatchCategory: true,
              toplist: {
                headline: 'Held together by bandages',
                description:
                  'Players ranked by serious injuries suffered. Star players are left out.',
              },
              resolve: (scope) =>
                deps.playerToplist.resolveSeriousInjuriesSuffered(scope),
            },
          },
          lasting: {
            suffered: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: true,
              supportsMatchCategory: true,
              toplist: {
                headline: 'More scar than player',
                description:
                  'Players ranked by lasting injuries suffered. Star players are left out.',
              },
              resolve: (scope) =>
                deps.playerToplist.resolveLastingInjuriesSuffered(scope),
            },
          },
        },
        deaths: {
          caused: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: "Most hated by the Blood Bowl widows' association",
              description:
                'Players ranked by opponents killed. Fouls do not count. Star players are left out.',
            },
            resolve: (scope) => deps.playerToplist.resolveDeathsCaused(scope),
          },
        },
        fouls: {
          committed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            toplist: {
              headline: "Sir Kicks-a-lot's knightly order",
              description:
                'Players ranked by fouls committed. Star players are left out.',
            },
            resolve: (scope) => deps.playerToplist.resolveFoulsCommitted(scope),
          },
        },
        sent_off: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Has a reserved seat on the naughty bench',
            description:
              'Players ranked by times sent off. Star players are left out.',
          },
          resolve: (scope) => deps.playerToplist.resolveTimesSentOff(scope),
        },
        totalSpp: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Living legends',
            description:
              'Players ranked by total star player points. Star players are left out.',
          },
          resolve: (scope) => deps.playerToplist.resolveTotalSpp(scope),
        },
        sppInMatch: {
          // One entry per player and match: a player with several outstanding
          // matches appears several times.
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Had the day of their life',
            description:
              'Players ranked by the most star player points gained in a single match. A player can appear more than once. Star players are left out.',
          },
          resolve: (scope) => deps.playerSppInMatch.resolve(scope),
        },
        matchesWithSpp: {
          // Counts the matches a player gained SPP in, under the same rules as
          // sppInMatch: a match counts once however much SPP was gained.
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          toplist: {
            headline: 'Always gets a piece of the action',
            description:
              'Players ranked by the number of matches in which they gained star player points. Star players are left out.',
          },
          resolve: (scope) => deps.playerToplist.resolveMatchesWithSpp(scope),
        },
        trophies: {
          won: {
            // Counts only player-level trophy awards credited to the player;
            // team-level awards (no player recorded) never count toward any
            // player.
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            // Deliberately no match-category support: a trophy award is not a
            // match event, so there is no category dimension to scope by.
            supportsMatchCategory: false,
            toplist: {
              headline: 'Pocket full of trinkets',
              description:
                'Players ranked by individual trophies won. Star players are left out.',
            },
            resolve: (scope) => deps.playerToplist.resolveTrophiesWon(scope),
          },
        },
        // Ranked by gold. No claimed toplist: the recorded killers are not
        // reliable enough. No posted one: players post nothing.
        bounties: {
          placed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Sleeps with one eye open',
              description: 'Players ranked by bounty gold placed on them.',
            },
            resolve: (scope) => deps.playerBountyToplist.resolvePlaced(scope),
          },
          escaped: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Laughed all the way to retirement',
              description:
                'Players ranked by bounty gold they escaped, by retiring or outliving their era.',
            },
            resolve: (scope) => deps.playerBountyToplist.resolveEscaped(scope),
          },
        },
      },
    },
    race: {
      toplist: {
        teams: {
          descending: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Flavour of the century',
              description:
                'Races ranked by how many teams have ever chosen them, most first. Counts cover every league and era; a league or era in the title only decides which races are listed.',
            },
            resolve: (scope) => deps.raceToplist.resolveTeamsDescending(scope),
          },
          ascending: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Last picked at the schoolyard',
              description:
                'Races ranked by how many teams have ever chosen them, fewest first. Counts cover every league and era; a league or era in the title only decides which races are listed.',
            },
            resolve: (scope) => deps.raceToplist.resolveTeamsAscending(scope),
          },
        },
        matches: {
          played: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Cannot stay off the pitch',
              description:
                'Races ranked by matches played by their teams. A match between two teams of the same race counts for each of them.',
            },
            resolve: (scope) => deps.raceToplist.resolveMatchesPlayed(scope),
          },
          won: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Top of the food chain',
              description: 'Races ranked by matches won by their teams.',
            },
            resolve: (scope) => deps.raceToplist.resolveMatchesWon(scope),
          },
          lost: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Born underdogs',
              description: 'Races ranked by matches lost by their teams.',
            },
            resolve: (scope) => deps.raceToplist.resolveMatchesLost(scope),
          },
          drawn: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Committed fence-sitters',
              description:
                'Races ranked by matches drawn by their teams. A match between two teams of the same race counts for each of them.',
            },
            resolve: (scope) => deps.raceToplist.resolveMatchesDrawn(scope),
          },
        },
      },
    },
    position: {
      toplist: {
        players: {
          // Not competition- or category-scopable: this counts rostered
          // players, not match participation, so neither narrowing means
          // anything here — the same reasoning as race.toplist.teams.*.
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: false,
          supportsMatchCategory: false,
          toplist: {
            headline: 'Most popular job openings',
            description:
              'Positions ranked by how many players have held them. Star player positions are left out.',
          },
          resolve: (scope) => deps.positionToplist.resolvePlayers(scope),
        },
      },
    },
    skill: {
      toplist: {
        players: {
          // `players` names what is counted per skill, matching
          // race.toplist.teams.* (races ranked by team count).
          //
          // Not competition- or category-scopable: a player's skills are a
          // snapshot property of the player, not match-event data, so neither
          // narrowing means anything here - the same reasoning as
          // position.toplist.players and race.toplist.teams.*.
          any: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'The tricks of the trade',
              description:
                'Skills ranked by how many players have them, however they got them. Star players are left out.',
            },
            resolve: (scope) => deps.skillToplist.resolveAny(scope),
          },
          advancement: {
            any: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: false,
              toplist: {
                headline: 'Lessons learned the hard way',
                description:
                  'Skills ranked by how many players gained them as an advancement. Star players are left out.',
              },
              resolve: (scope) =>
                deps.skillToplist.resolveAdvancementAny(scope),
            },
            chosen: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: false,
              toplist: {
                headline: "The coaches' shopping list",
                description:
                  'Skills ranked by how many players chose them as an advancement. Star players are left out.',
              },
              resolve: (scope) =>
                deps.skillToplist.resolveAdvancementChosen(scope),
            },
            random: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: false,
              toplist: {
                headline: "Gifts from Nuffle's dice",
                description:
                  'Skills ranked by how many players rolled them randomly as an advancement. Star players are left out.',
              },
              resolve: (scope) =>
                deps.skillToplist.resolveAdvancementRandom(scope),
            },
          },
        },
      },
    },
    eras: {
      list: {
        supportsLeague: true,
        supportsEra: false,
        supportsCompetition: false,
        supportsMatchCategory: false,
        resolve: (scope) => deps.erasList.resolve(scope),
      },
    },
    trophies: {
      list: {
        // A trophy belongs to a competition group, which belongs to a league,
        // so the catalog can be narrowed to one league. It is not itself an
        // era-, competition- or category-scoped listing, exactly like
        // eras.list.
        supportsLeague: true,
        supportsEra: false,
        supportsCompetition: false,
        supportsMatchCategory: false,
        resolve: (scope) => deps.trophiesList.resolve(scope),
      },
    },
    competitionGroups: {
      list: {
        // A competition group belongs directly to a league. It is not itself
        // era-, competition- or category-scoped, exactly like eras.list and
        // trophies.list.
        supportsLeague: true,
        supportsEra: false,
        supportsCompetition: false,
        supportsMatchCategory: false,
        resolve: (scope) => deps.competitionGroupsList.resolve(scope),
      },
    },
    starPlayers: {
      list: {
        // Star positions have a schema path to a league (via
        // positions_race_eras -> race_eras -> eras.league_id), but the "star
        // player exception" links every star as available in essentially
        // every era, so that path would not meaningfully narrow a
        // league/era-scoped query (unlike a trophy -> competition group ->
        // league, or an era -> league directly). So unlike eras.list and
        // trophies.list this is never scoped — it is always the full global
        // catalog of known (hired) star players. The leaf's resolve function
        // simply takes no scope parameter at all.
        supportsLeague: false,
        supportsEra: false,
        supportsCompetition: false,
        supportsMatchCategory: false,
        resolve: () => deps.starPlayersList.resolve(),
      },
      toplist: {
        // Grouped under `hires` rather than hanging `total` straight off
        // `toplist` because two hire-derived measures of the same star's
        // popularity live here: `total` (how often a star is hired) and
        // `distinctTeams` (how many different teams have hired them).
        hires: {
          // Unscoped for exactly the reason starPlayers.list is (see the
          // comment on that leaf): the star player exception makes every star
          // available in essentially every era, so a league/era-scoped hire
          // count would not meaningfully narrow anything. The leaf's resolve
          // function therefore takes no scope parameter at all.
          total: {
            supportsLeague: false,
            supportsEra: false,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Mercenaries with the fullest calendars',
              description:
                'Star players ranked by the total number of times they have been hired.',
            },
            resolve: () => deps.starPlayerToplist.resolveTotalHires(),
          },
          // Breadth rather than frequency: how many *different* teams have
          // ever hired this star, so a team re-hiring the same star season
          // after season counts once. Unscoped for the same star player
          // exception reason as `total` above.
          distinctTeams: {
            supportsLeague: false,
            supportsEra: false,
            supportsCompetition: false,
            supportsMatchCategory: false,
            toplist: {
              headline: 'Loyal to absolutely nobody',
              description:
                'Star players ranked by how many different teams have hired them.',
            },
            resolve: () => deps.starPlayerToplist.resolveDistinctTeamsHired(),
          },
        },
      },
    },
    date: {
      toplist: {
        matches: {
          ascending: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: 'Even the ogres stayed home',
              description:
                'Calendar dates (day and month, whatever the year) ranked by matches played on them, quietest first. Dates with no matches are included.',
            },
            resolve: (scope) => deps.dateToplist.resolveMatchesAscending(scope),
          },
          descending: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            toplist: {
              headline: "Nuffle's holiest days",
              description:
                'Calendar dates (day and month, whatever the year) ranked by matches played on them, busiest first.',
            },
            resolve: (scope) =>
              deps.dateToplist.resolveMatchesDescending(scope),
          },
        },
      },
      onThisDate: {
        supportsLeague: true,
        supportsEra: true,
        supportsCompetition: true,
        supportsMatchCategory: true,
        // The scheduled matches, every counter, the match count and the
        // killed-players list all apply the same league, era, competition and
        // match-category filter, so no scope needs to exclude this leaf.
        // This leaf always means today, since the scheduled random poster has
        // no caller-supplied date and "on this date" only makes sense relative
        // to now.
        resolve: (scope) => deps.onThisDate.resolveToday(scope),
      },
    },
    stats: {
      supportsLeague: true,
      supportsEra: true,
      supportsCompetition: true,
      // Deliberately excluded: only two of the many counts stats reports
      // (matches, match events) have a category dimension, so a
      // category-scoped stats embed would mix scoped and all-time numbers.
      supportsMatchCategory: false,
      resolve: (scope) => deps.statsSummary.resolve(scope),
    },
  };
}
