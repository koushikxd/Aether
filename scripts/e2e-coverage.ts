// Fails unless the shards' JSON reports together ran every test Playwright
// lists, each exactly once. Usage: bun scripts/e2e-coverage.ts <shards-dir>
import { Glob } from "bun";

interface Suite {
  file: string;
  title: string;
  specs?: { title: string; line: number; tests: { projectName: string }[] }[];
  suites?: Suite[];
}

function ids(suites: Suite[], file = "", out: string[] = []): string[] {
  for (const suite of suites) {
    const at = suite.file || file;
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        out.push(`${test.projectName} ${at}:${spec.line} ${spec.title}`);
      }
    }
    ids(suite.suites ?? [], at, out);
  }
  return out;
}

// Playwright writes this shape; only the top level needs checking
function suitesOf(report: unknown): Suite[] {
  if (
    typeof report !== "object" ||
    report === null ||
    !("suites" in report) ||
    !Array.isArray(report.suites)
  ) {
    throw new Error("Not a Playwright JSON report.");
  }
  return report.suites;
}

const dir = process.argv[2];
if (!dir) throw new Error("Pass the folder holding the shards' reports.");

const expected = ids(
  suitesOf(
    JSON.parse(
      await Bun.$`bun x playwright test --list --reporter=json`.text(),
    ),
  ),
);

const ran: string[] = [];
let reports = 0;
for await (const path of new Glob("*/e2e-results.json").scan(dir)) {
  reports += 1;
  ran.push(...ids(suitesOf(await Bun.file(`${dir}/${path}`).json())));
}

const counts = new Map<string, number>();
for (const id of ran) counts.set(id, (counts.get(id) ?? 0) + 1);
const missing = expected.filter((id) => !counts.has(id));
const twice = [...counts].filter(([, n]) => n > 1).map(([id]) => id);
const unknown = [...counts.keys()].filter((id) => !expected.includes(id));

console.log(
  `${reports} shard reports, ${ran.length} tests run, ${expected.length} listed`,
);
for (const id of missing) console.log(`missing: ${id}`);
for (const id of twice) console.log(`ran twice: ${id}`);
for (const id of unknown) console.log(`not listed: ${id}`);
if (missing.length || twice.length || unknown.length) process.exit(1);
