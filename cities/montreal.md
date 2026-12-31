# Montréal

About 227 rinks in 146 places on the map (2026-12-30). Read by `src/parsers/montrealRinks.ts`, `src/services/parkPositions.ts` and
`src/services/iceConditions.ts`.

## Rinks and statuses

- The [list of rinks](https://montreal.ca/en/outdoor-skating-rinks-conditions) has 20 per page, in both languages.
- The statuses are "Open" and "Closed". Rinks without a status or a date are left out, like those that the city lists as
  "Not available", with a warning in the logs.
- Names, addresses and types are the city's. The types are free text: leave them as they are (see "Rink types" in
  `AGENTS.md`). Some addresses are wrong, or differ between French and English.
- The condition of the ice, like "Déblayée et resurfacée", is only on the city's page about each park. Show the city's
  exact words, also when the English ones are odd, like "Out of order" for "Non praticable".

## Dates

- Every rink has its own day and time, without the year. It is the current one, unless that would be in the future.
- Closed rinks can stay the same for months: on 2026-12-28, 141 of 222 hadn't been updated in over a month.

## Points

- They are on the city's page about each park, the same in both languages. `park_positions.json` has them, so only new
  parks' pages are read. Don't look up the addresses instead.
- They can be far from the rinks, mostly in big parks: correct those in `CORRECTED_POSITIONS`. If the refrigerated rink has
  its own page, correct the park's page too, or `mergeClosePlaces` can move both back to the park's point.
- The user checked the 7 refrigerated rinks' dots on satellite pictures on 2026-12-30. 4 weren't on the ice, by 20 to 100 m,
  and are now where OpenStreetMap has the rinks: CDN-NDG, De Mésy, François-Perrault and Le Carignan. The last two also have
  a skating oval, which shares the dot since we don't know where in the park it is.
- A park has one point for all its rinks. Some refrigerated rinks have a page of their own: `mergeClosePlaces` puts those
  under 100 m apart together.
- All 149 parks were checked on 2026-12-24. For about 25 big ones, no source showed exactly where in the park the rink is.

## "City page"

- It opens the city's page about the park, which has the statuses too.

## The condition of the ice

- `iceConditions.ts` reads a park's page again right away when the list has a new date or status for one of its rinks. It
  finds the right rink by its type, date and status. All 226 matched on 2026-12-28, in both languages.
- It reads 10 pages at a time. On 2026-12-28, 15 took 17 seconds instead of 21, more than that wasn't faster, and the
  city's site got slower with each step. Don't measure that again without a good reason: it takes over 1,000 requests.
- After every deploy, it reads all 298 pages, those of open rinks first, and visitors stay on the old version in the
  meantime (see `/health` in `AGENTS.md`). A refresh waits 3 seconds for new conditions at most: open pages get the rest
  later.
- The city may change a condition without changing the date: we don't know. So it also reads the pages of parks with an
  open rink again every hour, and the others every day. The `[ICE]` logs say "changed without a new date" when that finds
  something. If they never do after a few busy weeks, it could be done less often.
- The `[ICE]` logs also say when a page didn't have what the list says. If that is most of them, the city probably changed
  its pages.
- The dev server keeps what it read in `ice_conditions.json`, which isn't in the repo.

## When there is a new park

- It is on the map where its page says, right away. The logs have a `[CHECK]` for its page in each language.
- Its page's link isn't in `park_positions.json` yet. The dev server adds it there. Once it is checked, add `checked`, with
  the date, to both languages' links.
