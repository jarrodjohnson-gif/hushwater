# Seasons

A season is five races against the same bots, on one device. Between races everyone hangs up a wet coat in the Dry Room, spends what drips out of it, and changes their starting deck a little.

The rules are in `src/season.js`, the screen is in `client/season.js` and `client/season.css`. Online races do not use any of it.

## Points

| Place | 1st | 2nd | 3rd | 4th |
| --- | --- | --- | --- | --- |
| Points | 5 | 3 | 2 | 1 |

The last race counts double. Level points go to whoever did better in the latest race.

## Drips

Drips are what the stall in the Dry Room takes as payment. Unspent drips keep.

| For | Drips |
| --- | --- |
| Racing at all | 2 |
| Getting out | 1 |
| Winning the race | 1 |
| Trailing in the season | 1 for each place behind the leader, up to 2 |

## The stall

Each thief sees their own six offers, drawn from the season's seed:

- **Three cards to add.** The price is the card's Market cost.
- **One starter card to leave behind**, for 3 drips.
- **Two perks**, for 2 drips each. A perk lasts for the next race only.

A thief may make three deck changes in a season, and at most two of them may be removals. Bots shop by simple rules under the same limits, and the screen shows what they took.

Cards the stall never sells: anything that costs more than 5, scores more than 2, or gives 2 or more steps outright, plus cards that never enter a deck and nuisance cards. In bot races, quick cards in everyone's starting deck made each race clearly shorter than the one before. They are still in the Market.

## Saving

The season and its current race are stored in the browser as `hushwater-season` and `hushwater-season-race`, apart from ordinary races. A saved season holds the changes to a deck, not the deck itself, so it follows any change to the starter cards. A card that no longer exists is dropped, and its deck change is given back. Raise `VERSION` when the saved shape changes: older seasons are then ignored.

## Changing the numbers

The numbers are at the top of `src/season.js`. Watch three things when you change them: how often the leader after race 1 wins the season, how much shorter race 5 is than race 1, and how far ahead a thief who shops gets of one who does not.
