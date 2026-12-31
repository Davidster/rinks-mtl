# Branding

The colors, font and pictures that make Patinou recognizable. If you change one, change it here too.

## The name

**Patinou**, like "patine où", as in "On patine où?" ("Where are we skating?"). Written "patinoù" only in the logo.

"On patine où?" is also the tagline, in the information window, next to the logo and in light grey, so that it
doesn't look like a second title. It stays in French on the English page, without a translation. Only there: elsewhere, there
is no room or other words are more useful.

## Colors

| Color        | Code      | Where                                                             |
| ------------ | --------- | ----------------------------------------------------------------- |
| Dark         | `#22303a` | The logo's letters, the puck's side                               |
| Puck's top   | `#4f6571` | The puck, everywhere                                              |
| Orange       | `#f2672a` | The logo's accent, the skaters' tuques                            |
| Dark orange  | `#c4582a` | The outline in the tab's icon, where the orange was too bright    |
| Soft orange  | `#e58a5f` | Behind the puck in the icon for home screens                      |
| Sky blue     | `#4f9fd6` | The sky in the pictures for shared links and in the parks' picture |

Orange is an accent: use little of it. The map, dots, buttons and list keep their own colors, since green means
open there.

## The map

The map is pale and greyish on purpose, so that the green dots of open rinks are the only strong green on it. Highway signs
are hidden, since they were almost the same green and size as the dots.

Its colors are in a style in the Google Cloud console, under Map Styles, and `map-styles/rinks-light-contrast.json` is a copy
of it. The site doesn't read that file: after changing the style, copy its JSON tab there. To restore the style, upload the
file in the same tab.

## Font

**Outfit**, from [Google Fonts](https://fonts.google.com/specimen/Outfit): Bold (700) for the logo and titles, Medium
(500) for other text in pictures. The site doesn't load it: the logo is drawn as shapes, and the pages use each
device's own font.

## Pictures

| Picture                             | File                                             | Made by                                   |
| ----------------------------------- | ------------------------------------------------ | ----------------------------------------- |
| Logo, and the puck                  | `src/pages/logo.ts`                              | By hand                                   |
| Tab's icon                          | `src/public/favicon.svg`                         | By hand, with the same puck as the logo   |
| Icon for phones' home screens       | `src/public/apple-touch-icon.png`                | `npm run share-pictures`, from `logo.ts`  |
| Pictures for shared links           | `src/public/share-fr.jpg` and `share-en.jpg`     | `npm run share-pictures`                  |
| Rink with skaters, in parks' details | `src/public/parkPicture.ts`                      | By hand                                   |

## Rules

- The puck is the same everywhere, and always dark: a white one looks like a jar.
- On a dark or colored background, the logo's letters are white, and its puck and accent keep their colors.
- Look at the tab's icon at its real size, 16 pixels.
- The sign on closed rinks doesn't get a tuque or other jokes.
