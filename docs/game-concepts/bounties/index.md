# Bounties

A [bounty](../../glossary.md#bounty) is gold a [team](../teams/index.md) puts up for killing one named [player](../players/index.md) of another team.

- A bounty is paid by a [team era](../team-eras/index.md): the team as it plays in one era, like a player's own team.
- A bounty names an amount of gold and a free-text reason.
- A player can carry any number of bounties at once, from the same paying team or from different ones. Each is its own bounty with its own outcome.
- Every active bounty on one player shares one announcement in the bounties channel. The channel itself is configured for the bot, not stored with the bounty.

## Outcomes

A bounty has exactly one outcome at a time:

- **Active**: nobody has claimed it yet, and the player can still be killed.
- **Claimed**: the player was killed. A claimed bounty names the team era that killed them, and also the killing player and the match when those are known. Either can be unknown: the killer may not be recorded, and a death can become known before its match is imported.
- **Escaped (retired)**: the player retired before anyone claimed it.
- **Escaped (era ended)**: the player's era ended with the bounty unclaimed.
- **Removed**: the bounty was recorded by mistake and a league admin took it back. It was never claimed and the player did not escape it; it simply no longer counts.

Every outcome other than active settles the bounty, and a settled bounty records when it was settled. A removed bounty is kept, not deleted, so the record of what was announced survives; like every settled bounty it no longer counts as active. Only a claimed bounty names a claimer. The tracker stores the outcome it is given; working out from match results that a bounty was claimed or escaped is a separate concern.

## Managing bounties

League admins record bounties in Discord with [`/addbounty`](../../discord-bot/slash-commands/bounties.md), correct an active bounty's amount or reason with `/editbounty`, and take back a mistaken one with `/removebounty`. A bounty cannot be put on a dead or retired player, or on one whose era has ended.
