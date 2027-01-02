/**
 * The page about the bot that reads the cities' sites. Our user agent links to it, for the people who look
 * after those sites. Keep what it says true when the way we read them changes.
 */

import { env } from "../env.js";
import { BOT_NAME, USER_AGENT } from "../parsers/cityPage.js";
import { getPublicUrl } from "../publicFiles.js";
import { goatCounterScript, SOURCES } from "./home.js";
import { logoSvg } from "./logo.js";

const CONTACT_ADDRESS = "contact@patinou.ca";

const CONTACT_LINK = `<a href="mailto:${CONTACT_ADDRESS}">${CONTACT_ADDRESS}</a>`;

/** Lists the cities, with links to the pages that we read */
function cityLinks(lang: "fr" | "en"): string {
  return SOURCES.map(({ city, urls }) => `<a href="${urls[lang]}">${city}</a>`).join(", ");
}

/**
 * Generates the page, in both languages. It has no map, since each one counts toward Google's limit.
 * @param isLive - Whether this is the live site, which counts its visits
 */
export function botPage(isLive = env.COMMIT !== null): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="canonical" href="${env.SITE_URL}/bot">
  <title>Le robot de Patinou / Patinou's bot</title>
  <style>
    body {
      box-sizing: border-box;
      max-width: 680px;
      margin: 0 auto;
      padding: 32px 20px 48px;
      font: 16px/1.55 -apple-system, BlinkMacSystemFont, 'Segoe UI', Oxygen, Ubuntu, Cantarell, sans-serif;
      color: #3d4a56;
      overflow-wrap: anywhere;
    }
    .logo {
      display: block;
      height: 40px;
      overflow: visible; /* The letter p sticks out */
    }
    section {
      margin-top: 36px;
    }
    h1 {
      margin: 0;
      font-size: 22px;
      line-height: 1.3;
    }
    h1, a, code {
      color: #22303a;
    }
    ul {
      padding-left: 20px;
    }
    li {
      margin-top: 6px;
    }
    code {
      padding: 2px 5px;
      border-radius: 4px;
      background: #f0f2f4;
      font-size: 14px;
    }
  </style>
</head>
<body>
  ${logoSvg()}
  <section>
    <h1>Le robot de Patinou</h1>
    <p><a href="/fr">Patinou</a> est une carte gratuite des patinoires extérieures du Grand Montréal, gérée par une seule personne. Notre serveur lit les pages publiques des villes sur leurs patinoires, toutes les 10 à 60 minutes, pour montrer lesquelles sont ouvertes.</p>
    <ul>
      <li>Les villes : ${cityLinks("fr")}.</li>
      <li>Sur Patinou, chaque patinoire a un lien vers le site de sa ville.</li>
      <li>Le robot s'identifie ainsi : <code>${USER_AGENT}</code></li>
      <li>Il suit le fichier <code>robots.txt</code> de chaque site. Son nom y est <code>${BOT_NAME}</code>, et il relit ce fichier une fois par jour.</li>
      <li>Rien de ce qu'il lit ne sert à entraîner une IA.</li>
    </ul>
    <p>Des questions, ou vous aimeriez que nous arrêtions de lire votre site? Écrivez à ${CONTACT_LINK}.</p>
  </section>
  <section lang="en">
    <h1>Patinou's bot</h1>
    <p><a href="/en">Patinou</a> is a free map of Greater Montreal's outdoor skating rinks, run by one person. Our server reads the cities' public pages about their rinks, every 10 to 60 minutes, to show which ones are open.</p>
    <ul>
      <li>The cities: ${cityLinks("en")}.</li>
      <li>On Patinou, every rink has a link to its city's site.</li>
      <li>The bot identifies itself as <code>${USER_AGENT}</code></li>
      <li>It follows each site's <code>robots.txt</code>. Its name there is <code>${BOT_NAME}</code>, and it reads that file again once a day.</li>
      <li>Nothing it reads is used to train AI.</li>
    </ul>
    <p>Questions, or want us to stop reading your site? Write to ${CONTACT_LINK}.</p>
  </section>
  <script type="module" src="${getPublicUrl("botPage.js")}"></script>
  ${goatCounterScript(isLive)}
</body>
</html>
`;
}
