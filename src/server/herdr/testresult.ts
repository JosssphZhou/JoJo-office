// Did the agent's last test run pass? Read off the last lines of its pane (server/herdr.ts keeps them), by the
// summary lines the usual test runners print: npm test (node:test, vitest, jest), cargo test, pytest and go test.
// Only summary shapes count, anchored to the start of the line, so an agent reading a test file or quoting a
// failure in its own words doesn't turn red.

export interface TestVerdict {
  state: 'failed' | 'passed';
  /** The line it was read from. */
  summary: string;
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

/** Lines that say a run failed. */
const FAILED: RegExp[] = [
  /^test result: FAILED\b/, // cargo
  /^error: test failed\b/, // cargo
  /^(?:Tests|Test Files|Test Suites):?\s+.*\b[1-9]\d* failed\b/, // vitest, jest
  /^=+ .*\b[1-9]\d* (?:failed|errors?)\b/, // pytest
  /^FAILED \S+::/, // pytest's short summary
  /^FAIL\s+\S+/, // vitest, jest, go
  /^--- FAIL: /, // go
  /^(?:#|ℹ) fail [1-9]\d*\b/, // node:test
  /^npm (?:ERR!|error) Test failed\b/,
];

/** Lines that say a run passed (checked only when the same line doesn't say it failed). */
const PASSED: RegExp[] = [
  /^test result: ok\b/, // cargo
  /^(?:Tests|Test Files|Test Suites):?\s+.*\b[1-9]\d* passed\b/, // vitest, jest
  /^=+ .*\b[1-9]\d* passed\b/, // pytest
  /^(?:#|ℹ) fail 0\b/, // node:test
  /^ok\s+\S+\s+[\d.]+s\b/, // go
  /^All \d+ tests? passed\b/i,
];

/** The last test summary in `text` (a pane's recent lines, ANSI colors and all), or undefined when it shows none. */
export function testVerdict(text: string): TestVerdict | undefined {
  let found: TestVerdict | undefined;
  for (const raw of text.replace(ANSI, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (FAILED.some((re) => re.test(line))) found = { state: 'failed', summary: line.slice(0, 80) };
    else if (PASSED.some((re) => re.test(line))) found = { state: 'passed', summary: line.slice(0, 80) };
  }
  return found;
}
