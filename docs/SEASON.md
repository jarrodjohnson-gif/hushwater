# Seasons

A season is five races against the same bots. The rules are in `src/season.js`; the screen between races, the Dry Room, is `client/season.js`.

- **Points:** 5, 3, 2 and 1 by finishing place. The last race counts double. Level points go to the better finish in the latest race.
- **Your deck comes home.** Get out and you keep everything you were carrying, including cards you bought. Run out of air and you keep only the deck you went in with.
- **The satchel** must hold 14 to 20 cards when you set off. Trash anything you like for free. A thinner deck is padded with Wade.
- **Old cards don't score again.** Only cards picked up during a race count towards that race.
- **Deeper ruins:** the five races have 5, 6, 7, 8 and 8 rings of rooms, and the Listener starts faster in the last three.
- **Drips** are earned after every race: 2 for racing, 1 for getting out, 1 for winning and up to 2 for trailing. They buy cards, or perks for the next race.
- **Bots** sort and shop by the same limits.

A season is saved in the browser as `hushwater-season`, and its current race as `hushwater-season-race-2`. Seasons saved before decks came home can't be continued.

Check the balance with `node scripts/seasons.js 3 100`.
