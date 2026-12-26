// Every card in Hushwater. Data only: engine.js gives the words meaning.
//
// step   steps to spend this turn        hush   removes noise; extra is kept as quiet (max 3)
// noise  makes noise                     pearl  pearls (money, and points if you get out)
// air    heals                           draw   draw cards
// shove  pushes the Listener away        rivals noise for every rival still in the ruin
// swim   no drowning this turn           slip   walls count as doorways this turn
// toss   throw your noise at the noisiest rival (moves up to n)
// scrap  remove n Wade cards from your hand or discard for good
// next   the next card you play this turn works twice
// deep / hurt / haul / loud / trail   extra effects if: 3+ rooms from the Landing /
//        3 air or less / carrying a relic / 4+ noise / a rival already holds a relic and you don't
// once   leaves your deck after use      stay   stays in play; repeats each turn
const C = (id, name, cost, glory, copies, fx) => ({ id, name, cost, glory, copies, ...fx });

export const STARTERS = [
  C('wade', 'Wade', 0, 0, 4, { step: 1 }),
  C('loosechange', 'Loose Change', 0, 0, 3, { pearl: 1 }),
  C('leakyboots', 'Leaky Boots', 0, 0, 1, { step: 2, noise: 1 }),
  C('heldbreath', 'Held Breath', 0, 0, 2, { hush: 2 }),
];

export const MARKET = [
  // Getting around
  C('longstride', 'Long Stride', 3, 1, 2, { step: 3 }),
  C('eelroute', 'Eel Route', 4, 1, 2, { step: 2, slip: 1 }),
  C('panic', 'Blind Panic', 2, 0, 2, { step: 4, noise: 2 }),
  C('ropeline', 'Rope Line', 4, 2, 2, { step: 2, haul: { step: 2 } }),
  C('ebbwalker', 'Ebb Walker', 5, 2, 1, { step: 2, swim: 1, hush: 1 }),
  C('downhill', 'Downhill All the Way', 3, 1, 2, { step: 1, deep: { step: 2 } }),
  C('secondlegs', 'Sea Legs', 6, 2, 1, { stay: 1, step: 1 }),
  C('shortcut', 'Somebody\'s Shortcut', 3, 1, 1, { once: 1, step: 4, slip: 1 }),
  // Keeping quiet
  C('feltsoles', 'Felt Soles', 2, 1, 2, { step: 1, hush: 1 }),
  C('stillwater', 'Still Water', 3, 1, 2, { hush: 4 }),
  C('coveredlamp', 'Covered Lamp', 4, 1, 2, { hush: 2, draw: 1 }),
  C('waxplugs', 'Wax and Wool', 5, 2, 1, { stay: 1, hush: 1 }),
  C('hushmoney', 'Hush Money', 3, 1, 2, { hush: 1, pearl: 1 }),
  C('playdead', 'Play Dead', 3, 1, 1, { hush: 2, hurt: { hush: 3, air: 1 } }),
  C('muffledbell', 'Muffled Bell', 4, 2, 1, { hush: 1, shove: 2 }),
  // Loot
  C('pearlknife', 'Pearl Knife', 3, 1, 2, { pearl: 2 }),
  C('greedyhands', 'Greedy Hands', 3, 0, 2, { pearl: 4, noise: 2 }),
  C('deeppockets', 'Deep Pockets', 4, 1, 2, { pearl: 1, deep: { pearl: 2 } }),
  C('siltsieve', 'Silt Sieve', 6, 2, 1, { stay: 1, pearl: 1 }),
  C('lastlook', 'One Last Look', 4, 1, 1, { pearl: 1, haul: { pearl: 3 } }),
  C('floorboards', 'Under the Floor', 2, 0, 1, { once: 1, pearl: 5, noise: 1 }),
  C('goldtooth', 'Gold Tooth', 7, 6, 1, { pearl: 2 }),
  // Staying alive
  C('airbladder', 'Air Bladder', 3, 1, 2, { air: 2, swim: 1 }),
  C('hotbroth', 'Hot Broth', 4, 1, 1, { air: 1, draw: 1 }),
  C('spite', 'Pure Spite', 3, 1, 2, { step: 1, hurt: { step: 2, draw: 1 } }),
  C('drysocks', 'Dry Socks', 2, 1, 1, { once: 1, air: 3 }),
  // Tricks on rivals and on the Listener
  C('thrownstone', 'Thrown Stone', 3, 1, 2, { step: 1, toss: 2 }),
  C('tincans', 'String of Cans', 4, 1, 1, { rivals: 1, step: 1 }),
  C('drainlid', 'Dropped Drain Lid', 5, 1, 1, { rivals: 2 }),
  C('mimicry', 'Voice Like Yours', 5, 2, 1, { toss: 4 }),
  C('saltline', 'Salt Line', 3, 1, 2, { shove: 3 }),
  C('lure', 'Clockwork Crab', 4, 1, 1, { shove: 2, draw: 1 }),
  C('hotonheels', 'Hot on Their Heels', 3, 1, 2, { step: 1, trail: { step: 2, hush: 1 } }),
  // Deck work
  C('lighterpack', 'Lighter Pack', 3, 1, 2, { step: 1, scrap: 1 }),
  C('oldmap', 'Half a Map', 3, 1, 2, { draw: 2 }),
  C('goodplan', 'A Good Plan', 5, 2, 1, { draw: 2, scrap: 1 }),
  C('badplan', 'A Bad Plan', 2, 0, 2, { draw: 3, noise: 2 }),
  C('twice', 'Do It Again', 5, 2, 1, { next: 1, draw: 1 }),
  C('racket', 'Make a Racket', 4, 1, 1, { step: 2, loud: { pearl: 3 } }),
  C('masterthief', 'Nobody Was Here', 8, 5, 1, { step: 2, hush: 2, draw: 1 }),
];

export const CARDS = Object.fromEntries([...STARTERS, ...MARKET].map(c => [c.id, c]));

const n = (k, one, many = one + 's') => `${k} ${k === 1 ? one : many}`;
function parts(f) {
  const o = [];
  if (f.step) o.push('+' + n(f.step, 'step'));
  if (f.pearl) o.push('+' + n(f.pearl, 'pearl'));
  if (f.hush) o.push(`Hush ${f.hush}`);
  if (f.air) o.push(`+${f.air} air`);
  if (f.draw) o.push('Draw ' + n(f.draw, 'card'));
  if (f.noise) o.push(`Make ${f.noise} noise`);
  if (f.shove) o.push('Push the Listener ' + n(f.shove, 'room') + ' away');
  if (f.toss) o.push(`Throw up to ${f.toss} of your noise onto the noisiest rival`);
  if (f.rivals) o.push(`Every rival makes ${f.rivals} noise`);
  if (f.slip) o.push('Walls count as doorways this turn');
  if (f.swim) o.push('You can\'t drown this turn');
  if (f.scrap) o.push('Remove ' + n(f.scrap, 'Wade') + ' from your deck');
  if (f.next) o.push('Your next card works twice');
  return o;
}
const WHEN = {
  deep: 'If you are 3+ rooms deep', hurt: 'If you have 3 air or less',
  haul: 'If you carry a relic', loud: 'If you have 4+ noise',
  trail: 'If a rival has a relic and you don\'t',
};
export const CONDITIONS = Object.keys(WHEN);
export function cardLines(id) {
  const c = CARDS[id], out = parts(c);
  for (const k of CONDITIONS) if (c[k]) out.push(`${WHEN[k]}: ${parts(c[k]).join(', ').toLowerCase()}`);
  if (c.stay) out.push('Stays in play and repeats every turn');
  if (c.once) out.push('Works once, then leaves your deck');
  return out;
}
