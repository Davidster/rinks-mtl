/**
 * Reads robots.txt files, in which sites say what bots may read. The rules are in RFC 9309:
 * https://www.rfc-editor.org/rfc/rfc9309.html
 */

export interface RobotsTxt {
  isAllowed(url: string): boolean;
  /** The seconds to wait between requests, as written. Not in the RFC, but some sites have it. */
  readonly crawlDelay: string | null;
}

interface Rule {
  readonly isAllowed: boolean;
  readonly length: number;
  readonly pattern: RegExp;
}

/** The rules for some bots */
interface Group {
  readonly botNames: string[];
  readonly rules: Rule[];
  crawlDelay: string | null;
}

/**
 * Converts a rule's path, where * is anything and $ is the end. Otherwise, it only has to match the start.
 */
function toPattern(path: string): RegExp {
  const hasEnd = path.endsWith("$");
  // Like in addresses, where "é" is "%C3%A9". What was already written like that stays the same.
  const encoded = encodeURI(hasEnd ? path.slice(0, -1) : path).replace(/%25(?=[\da-f]{2})/gi, "%");
  const parts = encoded.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${parts.join(".*")}${hasEnd ? "$" : ""}`);
}

function parseGroups(text: string): readonly Group[] {
  const groups: Group[] = [];
  let isNaming = false; // Several names in a row share the rules after them
  for (const line of text.split(/\r\n|\r|\n/)) {
    const [, field = "", value = ""] =
      line.replace(/#.*/, "").match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/) ?? [];
    const name = field.toLowerCase();
    if (name === "user-agent") {
      if (!isNaming) {
        groups.push({ botNames: [], rules: [], crawlDelay: null });
      }
      isNaming = true;
      // Without a version, like in "Googlebot/2.1"
      groups.at(-1)?.botNames.push((value.match(/^(\*|[\w-]+)/)?.[0] ?? "").toLowerCase());
    } else if (name === "allow" || name === "disallow") {
      isNaming = false;
      // "Disallow:" without a path forbids nothing
      if (value) {
        const rule = { isAllowed: name === "allow", length: value.length };
        groups.at(-1)?.rules.push({ ...rule, pattern: toPattern(value) });
      }
    } else if (name === "crawl-delay") {
      isNaming = false;
      const group = groups.at(-1);
      if (group) {
        group.crawlDelay = value;
      }
    }
  }
  return groups;
}

/**
 * Reads what a robots.txt file says to a bot: the rules that name it, or otherwise those for every bot.
 */
export function parseRobotsTxt(text: string, botName: string): RobotsTxt {
  const groups = parseGroups(text);
  const getGroups = (name: string): readonly Group[] =>
    groups.filter(({ botNames }) => botNames.includes(name));
  const named = getGroups(botName.toLowerCase());
  const ours = named.length > 0 ? named : getGroups("*");
  // The longest one that matches decides. If two are as long, the one that allows does.
  const rules = ours
    .flatMap((group) => group.rules)
    .sort((a, b) => b.length - a.length || Number(b.isAllowed) - Number(a.isAllowed));
  return {
    isAllowed: (url) => {
      const { pathname, search } = new URL(url);
      return rules.find(({ pattern }) => pattern.test(pathname + search))?.isAllowed ?? true;
    },
    crawlDelay: ours.find(({ crawlDelay }) => crawlDelay !== null)?.crawlDelay ?? null,
  };
}
