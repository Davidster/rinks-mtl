/**
 * How "npm test" shows its results: the tests that failed and why, the slowest ones, and the total.
 */

import type { TestEvent } from "node:test/reporters";

const SLOWEST_COUNT = 5;
const MAX_ERROR_LENGTH = 1500; // Comparing every rink can give thousands of lines

export default async function* report(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const passed: { readonly name: string; readonly ms: number }[] = [];
  let failedCount = 0;

  for await (const { type, data } of source) {
    if (type === "test:pass" && data.nesting === 0) {
      passed.push({ name: data.name, ms: data.details.duration_ms });
    } else if (type === "test:fail") {
      const { error } = data.details;
      const cause = error.cause instanceof Error ? error.cause : error;
      const place = `${data.file ?? ""}:${data.line ?? ""}`;
      failedCount++;
      yield `\n✖ ${data.name} (${place})\n${(cause.stack ?? cause.message).slice(0, MAX_ERROR_LENGTH)}\n`;
    }
  }

  const slowest = [...passed].sort((a, b) => b.ms - a.ms).slice(0, SLOWEST_COUNT);
  yield "\nSlowest tests:\n";
  yield* slowest.map(({ name, ms }) => `  ${(ms / 1000).toFixed(1)} s  ${name}\n`);
  const seconds = (performance.now() / 1000).toFixed(1); // Since Node started
  yield `\n${passed.length} passed, ${failedCount} failed, in ${seconds} s\n`;
}
