import { readFileSync, writeFileSync } from "node:fs";

type Annotation = { type: string; description?: string };
type Result = { annotations?: Annotation[] };
type Spec = { tests: { results: Result[]; annotations?: Annotation[] }[] };
type Suite = { specs?: Spec[]; suites?: Suite[] };

const label = process.argv[2];
if (!label)
  throw new Error(
    "Usage: bun tests/perf/collect.ts <label>, after bun run test:perf",
  );

const report: { suites: Suite[] } = JSON.parse(
  readFileSync("test-results/perf-results.json", "utf8"),
);
const metrics: Record<string, number> = {};

function walk(suite: Suite) {
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests) {
      const annotations = [
        ...(test.annotations ?? []),
        ...test.results.flatMap((result) => result.annotations ?? []),
      ];
      for (const { type, description } of annotations) {
        if (type !== "perf" || !description) continue;
        const at = description.lastIndexOf("=");
        metrics[description.slice(0, at)] = Number(description.slice(at + 1));
      }
    }
  }
  suite.suites?.forEach(walk);
}

report.suites.forEach(walk);
const out = `tests/perf/perf-e2e-${label}.json`;
writeFileSync(out, `${JSON.stringify(metrics, null, 2)}\n`);
console.log(`Wrote ${Object.keys(metrics).length} metrics to ${out}`);
