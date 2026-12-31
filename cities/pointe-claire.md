# Pointe-Claire

20 rinks at 11 places. Read by `src/parsers/pointeClaireRinks.ts`.

## Rinks and statuses

- One table has all the rinks, on the city's page about its
  [outdoor rinks](https://www.pointe-claire.ca/en/culture-sports-and-recreation/parks-and-outdoor-facilities/outdoor-rinks).
  The page loads it from another address, whose number can change, so we read that address from the page every time.
- The statuses are "Open" and "Closed". Names, addresses and types are the city's.
- Each language has its own table.

## Dates

- One date and time for the whole table. We fail if it is missing.

## Points

- The city's page about each park has one, as the marker on its map. Every page also has City Hall's, written in
  another way: don't take that one.
- They aren't reliable. On 2026-12-30, OpenStreetMap's outlines of the parks had 4 of the 10 outside: Northview (by 17 m),
  Seigniory (23 m), Alexandre-Bourgeau (49 m) and Cedar Park Heights (64 m). There, we use a point of ours inside the park.
- Valois Park's is inside, but over 120 m from its two rinks, which are on OpenStreetMap. Ours is on one of them.
- For the other 5, we use the city's. Except at Valois Park, no source shows where in the park the rinks are.
- The Village oval isn't in a park, and the table links it to Google Maps. Ours is on the municipal lot where it is, at
  20, avenue Cartier.

## "City page"

- It opens the page with the table. The page about each park hardly says more than "Hockey, Skating".

## When there is a new park

- It is where the city's page about it says, and keeps the table's words. If its link goes to another site, it is only in
  the list.
- The point is often outside the park, so check it soon. Then add the park to `PLACES`, with the end of its link.
