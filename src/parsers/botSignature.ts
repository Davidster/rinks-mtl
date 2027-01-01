/**
 * Proves that our bot's requests really come from us, with Cloudflare's Web Bot Auth:
 * https://developers.cloudflare.com/bots/reference/bot-verification/web-bot-auth/
 *
 * We publish our public key, and sign requests with the private one. The signatures follow RFC 9421.
 */

import { Buffer } from "node:buffer";
import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from "node:crypto";
import { env } from "../env.js";

/** The site that the bot belongs to, where Cloudflare looks for our key */
export const BOT_SITE = "https://patinou.ca";

/** Where Cloudflare's standard puts the keys */
export const KEYS_PATH = "/.well-known/http-message-signatures-directory";

const VALID_SECONDS = 60; // Cloudflare says that a minute is often enough

interface Signature {
  readonly "Signature-Input": string;
  readonly Signature: string;
}

/** What comes before the 32 bytes of an Ed25519 private key in a file (RFC 8410) */
const KEY_FILE_START = Buffer.from("302e020100300506032b657004220420", "hex");

/**
 * Gets our private key. It is made from a long random password, which a phone can generate too: the same
 * password always gives the same key. Null if there is none, like while developing.
 */
function getPrivateKey(): KeyObject | null {
  if (!env.BOT_PRIVATE_KEY) {
    return null;
  }
  // Anyone can try to guess a short one, since the public key shows whether they are right
  if (!/^[A-Za-z0-9]{40,}$/.test(env.BOT_PRIVATE_KEY)) {
    throw new Error("BOT_PRIVATE_KEY has to be 40 or more random letters and digits");
  }
  const bytes = createHash("sha256").update(env.BOT_PRIVATE_KEY).digest();
  return createPrivateKey({
    key: Buffer.concat([KEY_FILE_START, bytes]),
    format: "der",
    type: "pkcs8",
  });
}

getPrivateKey(); // If it is wrong, a new version fails right away, and never goes live

/**
 * Gets the public key, and its ID: its thumbprint (RFC 8037), which always has these fields in this order.
 */
export function getPublicKey(privateKey: KeyObject): { readonly jwk: object; readonly id: string } {
  const { crv, kty, x } = createPublicKey(privateKey).export({ format: "jwk" });
  const jwk = { crv, kty, x };
  return { jwk, id: createHash("sha256").update(JSON.stringify(jwk)).digest("base64url") };
}

/**
 * Signs some parts of a request or answer.
 * @param parts - Their names, as written in the signature, and their values
 */
function signParts(
  privateKey: KeyObject,
  tag: string,
  parts: readonly (readonly [name: string, value: string])[]
): Signature {
  const created = Math.floor(Date.now() / 1000);
  const names = parts.map(([name]) => name).join(" ");
  const params = `(${names});created=${created};expires=${created + VALID_SECONDS};keyid="${getPublicKey(privateKey).id}";alg="ed25519";tag="${tag}"`;
  const signed = [...parts, ['"@signature-params"', params] as const]
    .map(([name, value]) => `${name}: ${value}`)
    .join("\n");
  const signature = sign(null, Buffer.from(signed), privateKey).toString("base64");
  return { "Signature-Input": `sig1=${params}`, Signature: `sig1=:${signature}:` };
}

/**
 * Generates the file with our public key. It is signed too, which proves that we have the private one.
 * Null if we have no key.
 */
export function getKeysFile(): {
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
} | null {
  const privateKey = getPrivateKey();
  if (!privateKey) {
    return null;
  }
  const site = new URL(BOT_SITE).host; // Not what the request says, or we would sign for any site
  return {
    body: JSON.stringify({ keys: [getPublicKey(privateKey).jwk] }),
    headers: {
      "Content-Type": "application/http-message-signatures-directory+json",
      "Cache-Control": "no-store", // The signature expires
      ...signParts(privateKey, "http-message-signatures-directory", [['"@authority";req', site]]),
    },
  };
}

/**
 * Gets the headers that sign a request to a city's site. There are none until SIGN_REQUESTS is on. If the
 * site redirects to another one, they aren't valid there.
 */
export function getSignatureHeaders(url: string): Readonly<Record<string, string>> {
  const privateKey = env.SIGN_REQUESTS ? getPrivateKey() : null;
  if (!privateKey) {
    return {};
  }
  const agent = `"${BOT_SITE}"`; // With its quotes
  return {
    "Signature-Agent": agent,
    ...signParts(privateKey, "web-bot-auth", [
      ['"@authority"', new URL(url).host],
      ['"signature-agent"', agent],
    ]),
  };
}
