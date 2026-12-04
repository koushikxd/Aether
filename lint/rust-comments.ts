import { readFileSync, writeFileSync } from "node:fs";

export interface RustComment {
  start: number;
  end: number;
  line: number;
}

type Counts = Record<string, number>;

const SUPPRESSIONS = "lint/rust-comment-suppressions.json";
const RAW_STRING = /^b?r(#*)"/;
const CHAR_LITERAL = /^'(?:\\(?:u\{[0-9a-fA-F]+\}|x[0-9a-fA-F]{2}|.)|[^\\'])'/u;

function stringEnd(src: string, quote: number): number {
  let i = quote + 1;
  while (i < src.length && src[i] !== '"') i += src[i] === "\\" ? 2 : 1;
  return i + 1;
}

function blockCommentEnd(src: string, start: number): number {
  let depth = 0;
  let i = start;
  while (i < src.length) {
    if (src.startsWith("/*", i)) {
      depth++;
      i += 2;
    } else if (src.startsWith("*/", i)) {
      depth--;
      i += 2;
      if (depth === 0) return i;
    } else i++;
  }
  return i;
}

export function rustComments(src: string): RustComment[] {
  const comments: RustComment[] = [];
  let line = 1;
  let i = 0;
  const skipTo = (to: number) => {
    for (; i < to; i++) if (src[i] === "\n") line++;
  };
  while (i < src.length) {
    const rest = src.slice(i, i + 260);
    const raw = /\w/.test(src[i - 1] ?? "") ? null : RAW_STRING.exec(rest);
    if (rest.startsWith("//") || rest.startsWith("/*")) {
      const newline = src.indexOf("\n", i);
      const end = rest.startsWith("/*")
        ? blockCommentEnd(src, i)
        : newline === -1
          ? src.length
          : newline;
      comments.push({ start: i, end, line });
      skipTo(end);
    } else if (raw) {
      const close = `"${raw[1]}`;
      skipTo(src.indexOf(close, i + raw[0].length) + close.length);
    } else if (src[i] === '"') {
      skipTo(stringEnd(src, i));
    } else if (src[i] === "'") {
      skipTo(i + (CHAR_LITERAL.exec(rest)?.[0].length ?? 1));
    } else skipTo(i + 1);
  }
  return comments;
}

function isCounts(value: unknown): value is Counts {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.values(value).every((count) => typeof count === "number")
  );
}

function countComments(): Counts {
  const files = Bun.spawnSync([
    "git",
    "ls-files",
    "-co",
    "--exclude-standard",
    "*.rs",
  ])
    .stdout.toString()
    .split("\n")
    .filter((file) => file !== "" && !file.startsWith("src-tauri/gen/"));
  const counts: Counts = {};
  for (const file of files) {
    const count = rustComments(readFileSync(file, "utf8")).length;
    if (count > 0) counts[file] = count;
  }
  return counts;
}

function ratchetProblems(counts: Counts, allowed: Counts): string[] {
  return [
    ...new Set([...Object.keys(counts), ...Object.keys(allowed)]),
  ].flatMap((file) => {
    const now = counts[file] ?? 0;
    const was = allowed[file] ?? 0;
    if (now > was) {
      return [`${file}: ${now} comments, ${was} allowed. Delete the new ones.`];
    }
    if (now < was) {
      return [
        `${file}: ${now} comments, ${was} allowed. Run \`bun lint/rust-comments.ts --prune\` to lock in the drop.`,
      ];
    }
    return [];
  });
}

if (import.meta.main) {
  const counts = countComments();
  if (process.argv.includes("--prune")) {
    writeFileSync(SUPPRESSIONS, `${JSON.stringify(counts, null, 2)}\n`);
  } else {
    const allowed: unknown = JSON.parse(readFileSync(SUPPRESSIONS, "utf8"));
    if (!isCounts(allowed))
      throw new Error(`${SUPPRESSIONS} must map file paths to counts.`);
    const problems = ratchetProblems(counts, allowed);
    for (const problem of problems) console.error(problem);
    process.exitCode = problems.length > 0 ? 1 : 0;
  }
}
