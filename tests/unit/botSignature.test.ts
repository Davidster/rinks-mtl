import assert from "node:assert/strict";
import { createPrivateKey, createPublicKey, verify } from "node:crypto";
import { afterEach, test } from "node:test";
import { env } from "../../src/env.js";
import { getKeysFile, getPublicKey, getSignatureHeaders } from "../../src/parsers/botSignature.js";
import { fetchRinksPage } from "../../src/parsers/cityPage.js";
import { hideLogs, setNow } from "./fakeCity.js";

hideLogs();

const PASSWORD = "0123456789abcdefghijABCDEFGHIJ0123456789";

const NOW = new Date("2027-01-01T12:00:00Z");
const CREATED = NOW.getTime() / 1000;

afterEach(() => {
  env.BOT_PRIVATE_KEY = "";
  env.SIGN_REQUESTS = false;
});

/** Gets the public key that the site publishes, and its ID */
function readKeysFile(): { readonly key: { readonly x: string }; readonly id: string } {
  const file = getKeysFile();
  assert.ok(file);
  // One key, and never its private part, d
  const [, x = ""] =
    file.body.match(/^\{"keys":\[\{"crv":"Ed25519","kty":"OKP","x":"([\w-]{43})"\}\]\}$/) ?? [];
  assert.ok(x, file.body);
  const id = file.headers["Signature-Input"]?.match(/keyid="([^"]+)"/)?.[1] ?? "";
  return { key: { x }, id };
}

/** Checks a signature like Cloudflare would: with the public key, and these lines before the last one */
function assertSigned(
  header: string | null | undefined,
  lines: readonly string[],
  params: string
): void {
  const [, signature = ""] = header?.match(/^sig1=:([^:]+):$/) ?? [];
  const signed = [...lines, `"@signature-params": ${params}`].join("\n");
  const publicKey = createPublicKey({
    key: { kty: "OKP", crv: "Ed25519", x: readKeysFile().key.x },
    format: "jwk",
  });
  assert.ok(verify(null, Buffer.from(signed), publicKey, Buffer.from(signature, "base64")));
}

test("a key's ID is the one in Cloudflare's examples", () => {
  // The example key of the standard (RFC 9421), which anyone can know
  const key = createPrivateKey({
    key: {
      kty: "OKP",
      crv: "Ed25519",
      x: "JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs",
      d: "n4Ni-HpISpVObnQMW0wOhCKROaIKqKtW_2ZYb2p9KcU",
    },
    format: "jwk",
  });
  assert.equal(getPublicKey(key).id, "poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U");
});

test("publishes the public key, signed for our own site", (t) => {
  setNow(t, NOW);
  assert.equal(getKeysFile(), null, "There is no key while developing");
  env.BOT_PRIVATE_KEY = PASSWORD;
  const file = getKeysFile();
  assert.ok(file);
  assert.equal(file.headers["Content-Type"], "application/http-message-signatures-directory+json");
  const params = `("@authority";req);created=${CREATED};expires=${CREATED + 60};keyid="${readKeysFile().id}";alg="ed25519";tag="http-message-signatures-directory"`;
  assert.equal(file.headers["Signature-Input"], `sig1=${params}`);
  assertSigned(file.headers.Signature, ['"@authority";req: patinou.ca'], params);
});

test("the same password always gives the same key, and another one doesn't", () => {
  env.BOT_PRIVATE_KEY = PASSWORD;
  const { key } = readKeysFile();
  // If this changes, Cloudflare no longer knows us
  assert.equal(key.x, "BMu0_LKEAiLsDVBYEH7vhoLoa_boMvnIpon5d5-L-iU");
  env.BOT_PRIVATE_KEY = `${PASSWORD}1`;
  assert.notEqual(readKeysFile().key.x, key.x);
});

test("signs requests to the cities, once that is turned on", async (t) => {
  setNow(t, NOW);
  const requests: Headers[] = [];
  t.mock.method(globalThis, "fetch", (_url: string, init?: RequestInit) => {
    requests.push(new Headers(init?.headers));
    return Promise.resolve(new Response("User-agent: *"));
  });
  env.BOT_PRIVATE_KEY = PASSWORD;
  await fetchRinksPage("https://unsigned.example/rinks");
  assert.equal(requests.length, 2);
  assert.ok(requests.every((headers) => !headers.has("Signature") && headers.has("User-Agent")));

  env.SIGN_REQUESTS = true;
  requests.length = 0;
  await fetchRinksPage("https://SIGNED.example/rinks?a=1");
  assert.equal(requests.length, 2, "Also signs the request for robots.txt");
  const params = `("@authority" "signature-agent");created=${CREATED};expires=${CREATED + 60};keyid="${readKeysFile().id}";alg="ed25519";tag="web-bot-auth"`;
  for (const headers of requests) {
    assert.equal(headers.get("Signature-Agent"), '"https://patinou.ca"');
    assert.equal(headers.get("Signature-Input"), `sig1=${params}`);
    assertSigned(
      headers.get("Signature"),
      ['"@authority": signed.example', '"signature-agent": "https://patinou.ca"'],
      params
    );
  }

  env.BOT_PRIVATE_KEY = "";
  assert.deepEqual(getSignatureHeaders("https://signed.example/"), {}, "Nothing to sign with");
});

test("refuses a password that is short or was pasted wrong, without saying what it is", () => {
  for (const password of ["secret", `${PASSWORD} secret`, `"${PASSWORD}"`]) {
    env.BOT_PRIVATE_KEY = password;
    assert.throws(getKeysFile, (error: Error) => !/secret|0123/.test(error.message));
  }
});
