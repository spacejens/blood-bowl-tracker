import type { FactNode, FactTreeDeps } from './fact-tree.types';

/**
 * buildFactTree is a pure function invoked once by FactTreeFactoryService,
 * which injects the fact services below through DI and passes them straight
 * through as the FactTreeDeps bag.
 */
export function buildFactTree(deps: FactTreeDeps): FactNode {
  return {
    coach: {
      toplist: {
        matches: {
          played: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) => deps.coachToplist.resolveMatchesPlayed(scope),
          },
          won: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) => deps.coachToplist.resolveMatchesWon(scope),
          },
          lost: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) => deps.coachToplist.resolveMatchesLost(scope),
          },
          drawn: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) => deps.coachToplist.resolveMatchesDrawn(scope),
          },
        },
        teams: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: false,
          supportsMatchCategory: false,
          resolve: (scope) => deps.coachToplist.resolveTeams(scope),
        },
        competitions: {
          played: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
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
            resolve: () => deps.coachToplist.resolveErasActive(),
          },
        },
        fouls: {
          committed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) => deps.coachToplist.resolveFoulsCommitted(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) => deps.coachToplist.resolveFoulsSuffered(scope),
          },
        },
        sent_off: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: false,
          supportsMatchCategory: true,
          resolve: (scope) => deps.coachToplist.resolveTimesSentOff(scope),
        },
        touchdowns: {
          scored: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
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
          resolve: (scope) => deps.coachToplist.resolveCompletions(scope),
        },
        interceptions: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: false,
          supportsMatchCategory: true,
          resolve: (scope) => deps.coachToplist.resolveInterceptions(scope),
        },
        deflections: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: false,
          supportsMatchCategory: true,
          resolve: (scope) => deps.coachToplist.resolveDeflections(scope),
        },
        casualties: {
          caused: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) =>
              deps.coachToplist.resolveCasualtiesCaused(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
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
              resolve: (scope) =>
                deps.coachToplist.resolveSeriousInjuriesCaused(scope),
            },
            suffered: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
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
              resolve: (scope) =>
                deps.coachToplist.resolveLastingInjuriesCaused(scope),
            },
            suffered: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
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
            resolve: (scope) => deps.coachToplist.resolveDeathsCaused(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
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
            resolve: (scope) => deps.coachBountyToplist.resolvePosted(scope),
          },
          placed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            resolve: (scope) => deps.coachBountyToplist.resolvePlaced(scope),
          },
          claimed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            resolve: (scope) => deps.coachBountyToplist.resolveClaimed(scope),
          },
          escaped: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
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
              resolve: (scope) =>
                deps.coachToplist.resolveTimeBetweenMatchesDescending(scope),
            },
            ascending: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
              resolve: (scope) =>
                deps.coachToplist.resolveTimeBetweenMatchesAscending(scope),
            },
          },
          average: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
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
            resolve: (scope) => deps.teamToplist.resolveMatchesPlayed(scope),
          },
          won: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) => deps.teamToplist.resolveMatchesWon(scope),
          },
          lost: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) => deps.teamToplist.resolveMatchesLost(scope),
          },
          drawn: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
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
              resolve: (scope) =>
                deps.teamToplist.resolveEventfulMatchesDescending(scope),
            },
            ascending: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: true,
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
            resolve: (scope) => deps.teamToplist.resolveTrophiesWon(scope),
          },
        },
        touchdowns: {
          scored: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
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
          resolve: (scope) => deps.teamToplist.resolveCompletions(scope),
        },
        interceptions: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          resolve: (scope) => deps.teamToplist.resolveInterceptions(scope),
        },
        deflections: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          resolve: (scope) => deps.teamToplist.resolveDeflections(scope),
        },
        casualties: {
          caused: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            resolve: (scope) => deps.teamToplist.resolveCasualtiesCaused(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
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
              resolve: (scope) =>
                deps.teamToplist.resolveSeriousInjuriesCaused(scope),
            },
            suffered: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: true,
              supportsMatchCategory: true,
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
              resolve: (scope) =>
                deps.teamToplist.resolveLastingInjuriesCaused(scope),
            },
            suffered: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: true,
              supportsMatchCategory: true,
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
            resolve: (scope) => deps.teamToplist.resolveDeathsCaused(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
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
                resolve: (scope) =>
                  deps.teamToplist.resolveAverageDeathsCausedDescending(scope),
              },
              ascending: {
                supportsLeague: true,
                supportsEra: true,
                supportsCompetition: false,
                supportsMatchCategory: true,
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
            resolve: (scope) => deps.teamToplist.resolveFoulsCommitted(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            resolve: (scope) => deps.teamToplist.resolveFoulsSuffered(scope),
          },
        },
        sent_off: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          resolve: (scope) => deps.teamToplist.resolveTimesSentOff(scope),
        },
        expensiveMistakes: {
          total: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            resolve: (scope) => deps.expensiveMistakes.resolveTotal(scope),
          },
          biggest: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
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
            resolve: (scope) => deps.teamBountyToplist.resolvePosted(scope),
          },
          placed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            resolve: (scope) => deps.teamBountyToplist.resolvePlaced(scope),
          },
          claimed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            resolve: (scope) => deps.teamBountyToplist.resolveClaimed(scope),
          },
          escaped: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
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
          resolve: (scope) => deps.playerToplist.resolveMvps(scope),
        },
        touchdowns: {
          scored: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            resolve: (scope) =>
              deps.playerToplist.resolveTouchdownsScored(scope),
          },
        },
        completions: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          resolve: (scope) => deps.playerToplist.resolveCompletions(scope),
        },
        interceptions: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          resolve: (scope) => deps.playerToplist.resolveInterceptions(scope),
        },
        deflections: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          resolve: (scope) => deps.playerToplist.resolveDeflections(scope),
        },
        casualties: {
          caused: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            resolve: (scope) =>
              deps.playerToplist.resolveCasualtiesCaused(scope),
          },
          suffered: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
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
              resolve: (scope) =>
                deps.playerToplist.resolveSeriousInjuriesCaused(scope),
            },
            suffered: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: true,
              supportsMatchCategory: true,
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
            resolve: (scope) => deps.playerToplist.resolveDeathsCaused(scope),
          },
        },
        fouls: {
          committed: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: true,
            supportsMatchCategory: true,
            resolve: (scope) => deps.playerToplist.resolveFoulsCommitted(scope),
          },
        },
        sent_off: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          resolve: (scope) => deps.playerToplist.resolveTimesSentOff(scope),
        },
        totalSpp: {
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          resolve: (scope) => deps.playerToplist.resolveTotalSpp(scope),
        },
        sppInMatch: {
          // One entry per player and match: a player with several outstanding
          // matches appears several times.
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
          resolve: (scope) => deps.playerSppInMatch.resolve(scope),
        },
        matchesWithSpp: {
          // Counts the matches a player gained SPP in, under the same rules as
          // sppInMatch: a match counts once however much SPP was gained.
          supportsLeague: true,
          supportsEra: true,
          supportsCompetition: true,
          supportsMatchCategory: true,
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
            resolve: (scope) => deps.playerBountyToplist.resolvePlaced(scope),
          },
          escaped: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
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
            resolve: (scope) => deps.raceToplist.resolveTeamsDescending(scope),
          },
          ascending: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: false,
            resolve: (scope) => deps.raceToplist.resolveTeamsAscending(scope),
          },
        },
        matches: {
          played: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) => deps.raceToplist.resolveMatchesPlayed(scope),
          },
          won: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) => deps.raceToplist.resolveMatchesWon(scope),
          },
          lost: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
            resolve: (scope) => deps.raceToplist.resolveMatchesLost(scope),
          },
          drawn: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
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
            resolve: (scope) => deps.skillToplist.resolveAny(scope),
          },
          advancement: {
            any: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: false,
              resolve: (scope) =>
                deps.skillToplist.resolveAdvancementAny(scope),
            },
            chosen: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: false,
              resolve: (scope) =>
                deps.skillToplist.resolveAdvancementChosen(scope),
            },
            random: {
              supportsLeague: true,
              supportsEra: true,
              supportsCompetition: false,
              supportsMatchCategory: false,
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
            resolve: (scope) => deps.dateToplist.resolveMatchesAscending(scope),
          },
          descending: {
            supportsLeague: true,
            supportsEra: true,
            supportsCompetition: false,
            supportsMatchCategory: true,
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
