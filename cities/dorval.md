# Dorval

6 rinks at 6 places. Read by `src/parsers/dorvalRinks.ts`.

## Rinks and statuses

- Each rink has a card on the city's page about its
  [winter facilities](https://www.ville.dorval.qc.ca/en/leisure-and-culture/sport-and-leisure-activities/winter-facilities-conditions).
  The snow hills and trails have cards too, which we leave out.
- The statuses are "Open" and "Closed". The English page can have French words, like "Fermée".
- Each language has its own page. We log a `[CHECK]` when they don't agree about a rink.
- Names and types are the two parts of the city's titles, like "Courtland Park" and "Outdoor Ice Rink". They are written by
  hand in `PLACES`, with the addresses.

## Dates

- None at all, anywhere.

## Points

- They aren't on the page. The city's interactive map loads all of its places from
  https://www.ville.dorval.qc.ca/api/v1/pois. A rink's `slug` there is the end of its French link, after the `#`.
- Without the cookie that the English map sets, that file is in French.
- On 2026-12-30, we used the city's for 5 of the 6 rinks, which are all inside the right park on OpenStreetMap. Courtland
  Park's and Pine Beach Park's seem to be the rink's own. The other three are the same as a building's or the whole park's,
  so the ice can be elsewhere on the site.
- The covered rink's is ours. The city has it on Dawson Avenue, 112 m away. The user chose the spot where the road reaches
  the rink, so that directions lead there.

## "City page"

- It opens the page at the rink's card (`#...`), which has its hours. The rinks have no other page.

## When there is a new rink

- The code reads the file with the points, and only then. The rink is where the city says, with the city's title as its name
  and type. If it isn't in that file, it is only in the list.
- Once it is checked, add it to `PLACES`, with the ends of both links.
