use crate::paths::{after_moves, page_file, page_files, relocate, Move};
use regex::Regex;
use std::path::Path;
use std::sync::LazyLock;

static IMG_SRC: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)<img\s[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')"#).expect("valid regex")
});

static LINK_DEFINITION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^ {0,3}\[[^\]]+\]:[ \t]*").expect("valid regex"));

static LIST_ITEM: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^\s*(?:[-+*]|\d{1,9}[.)])(?:\s|$)").expect("valid regex"));

pub struct Moved {
    pub old_path: String,
    pub new_path: String,
    pub markdown: String,
}

fn parent_dir(path: &str) -> Vec<&str> {
    let mut parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty()).collect();
    parts.pop();
    parts
}

fn resolve(dir: &[&str], relative: &str) -> Option<String> {
    let mut out: Vec<&str> = dir.to_vec();
    for part in relative.split(['/', '\\']) {
        match part {
            "" | "." => {}
            ".." => {
                out.pop()?;
            }
            _ => out.push(part),
        }
    }
    Some(out.join("/"))
}

fn relative_to(dir: &[&str], target: &str) -> String {
    let target: Vec<&str> = target.split('/').collect();
    let shared = dir
        .iter()
        .zip(&target[..target.len() - 1])
        .take_while(|(a, b)| a == b)
        .count();
    let mut parts = vec![".."; dir.len() - shared];
    parts.extend(&target[shared..]);
    parts.join("/")
}

fn encode(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for c in path.chars() {
        if c.is_whitespace() || "%<>()#?".contains(c) {
            let mut buf = [0; 4];
            for byte in c.encode_utf8(&mut buf).bytes() {
                out.push_str(&format!("%{byte:02X}"));
            }
        } else {
            out.push(c);
        }
    }
    out
}

pub fn link(from: &str, target: &str) -> String {
    encode(&relative_to(&parent_dir(from), target))
}

pub fn is_absolute(dest: &str) -> bool {
    if dest.starts_with(['/', '\\']) {
        return true;
    }
    dest.split_once(':').is_some_and(|(scheme, _)| {
        scheme.starts_with(|c: char| c.is_ascii_alphabetic())
            && scheme
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))
    })
}

fn destination_end(text: &str, start: usize) -> Option<usize> {
    let rest = &text[start..];
    if rest.starts_with('<') {
        return rest.find('>').map(|i| start + i + 1);
    }
    let mut depth = 0;
    let mut chars = rest.char_indices();
    while let Some((i, c)) = chars.next() {
        match c {
            '\\' => {
                chars.next();
            }
            '(' => depth += 1,
            ')' if depth == 0 => return Some(start + i),
            ')' => depth -= 1,
            c if c.is_whitespace() => return Some(start + i),
            _ => {}
        }
    }
    Some(text.len())
}

fn destinations(text: &str, line_start: bool) -> Vec<(usize, usize, bool)> {
    let mut found: Vec<(usize, usize, bool)> = text
        .match_indices("](")
        .filter_map(|(i, _)| {
            let start = i + 2;
            destination_end(text, start).map(|end| (start, end, false))
        })
        .collect();
    for caps in IMG_SRC.captures_iter(text) {
        if let Some(src) = caps.get(1).or_else(|| caps.get(2)) {
            found.push((src.start(), src.end(), true));
        }
    }
    if let Some(definition) = LINK_DEFINITION.find(text).filter(|_| line_start) {
        let start = definition.end();
        found.extend(destination_end(text, start).map(|end| (start, end, false)));
    }
    found.sort_unstable();
    found
}

fn code_spans(line: &str) -> Vec<(bool, &str)> {
    let bytes = line.as_bytes();
    let mut ticks = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let start = i;
        while i < bytes.len() && bytes[i] == b'`' {
            i += 1;
        }
        if i > start {
            ticks.push((start, i - start));
        } else {
            i += 1;
        }
    }
    let mut runs = Vec::new();
    let mut text_start = 0;
    let mut k = 0;
    while k < ticks.len() {
        let (open, len) = ticks[k];
        match ticks[k + 1..].iter().position(|&(_, l)| l == len) {
            Some(p) => {
                let close = ticks[k + 1 + p].0 + len;
                runs.push((false, &line[text_start..open]));
                runs.push((true, &line[open..close]));
                text_start = close;
                k += p + 2;
            }
            None => k += 1,
        }
    }
    runs.push((false, &line[text_start..]));
    runs
}

#[derive(Default)]
pub struct CodeFence {
    open: Option<(char, usize)>,
}

impl CodeFence {
    fn run(line: &str) -> Option<(char, usize, &str)> {
        let body = line.trim_start_matches([' ', '\t', '>']);
        let c = body.chars().next().filter(|c| *c == '`' || *c == '~')?;
        let len = body.len() - body.trim_start_matches(c).len();
        (len >= 3).then(|| (c, len, &body[len..]))
    }

    fn opens(line: &str) -> bool {
        Self::run(line).is_some_and(|(c, _, info)| !(c == '`' && info.contains('`')))
    }

    fn is_open(&self) -> bool {
        self.open.is_some()
    }

    pub fn is_code(&mut self, line: &str) -> bool {
        match (self.open, Self::run(line)) {
            (Some((open, len)), Some((c, n, rest))) => {
                if c == open && n >= len && rest.trim().is_empty() {
                    self.open = None;
                }
                true
            }
            (Some(_), None) => true,
            (None, Some((c, n, _))) if Self::opens(line) => {
                self.open = Some((c, n));
                true
            }
            (None, _) => false,
        }
    }
}

fn indentation(line: &str) -> usize {
    let mut columns = 0;
    for c in line.chars() {
        match c {
            ' ' => columns += 1,
            '\t' => columns += 4 - columns % 4,
            _ => break,
        }
    }
    columns
}

fn link_target<'a>(dir: &[&str], dest: &'a str) -> Option<(String, &'a str)> {
    let dest = dest
        .strip_prefix('<')
        .and_then(|d| d.strip_suffix('>'))
        .unwrap_or(dest);
    let (path, suffix) = dest.split_at(dest.find(['?', '#']).unwrap_or(dest.len()));
    if path.is_empty() || is_absolute(path) {
        return None;
    }
    Some((resolve(dir, &urlencoding::decode(path).ok()?)?, suffix))
}

pub fn resolve_link(dir: &str, dest: &str) -> Option<String> {
    let dir: Vec<&str> = dir.split('/').filter(|p| !p.is_empty()).collect();
    link_target(&dir, dest).map(|(path, _)| path)
}

fn unescape_attribute(value: &str) -> String {
    value
        .replace("&lt;", "<")
        .replace("&quot;", "\"")
        .replace("&amp;", "&")
}

pub fn escape_attribute(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
}

fn map_destinations(markdown: &str, mut f: impl FnMut(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(markdown.len());
    let mut fence = CodeFence::default();
    let mut after_blank = true;
    let mut in_indented_code = false;
    let mut in_list = false;
    for line in markdown.split_inclusive('\n') {
        if fence.is_open() {
            fence.is_code(line);
            after_blank = !fence.is_open();
            out.push_str(line);
            continue;
        }
        if line.trim().is_empty() {
            after_blank = true;
            out.push_str(line);
            continue;
        }
        let blank_before = std::mem::replace(&mut after_blank, false);
        let indent = indentation(line);
        in_indented_code = indent >= 4 && !in_list && (blank_before || in_indented_code);
        if in_indented_code {
            out.push_str(line);
            continue;
        }
        if fence.is_code(line) {
            out.push_str(line);
            continue;
        }
        if LIST_ITEM.is_match(line) {
            in_list = true;
        } else if indent == 0 && blank_before {
            in_list = false;
        }
        for (i, (is_code, text)) in code_spans(line).into_iter().enumerate() {
            if is_code {
                out.push_str(text);
                continue;
            }
            let mut cursor = 0;
            for (start, end, html) in destinations(text, i == 0) {
                if start < cursor {
                    continue;
                }
                let dest = &text[start..end];
                let new_dest = if html {
                    f(&unescape_attribute(dest)).map(|d| escape_attribute(&d))
                } else {
                    f(dest)
                };
                if let Some(new_dest) = new_dest {
                    out.push_str(&text[cursor..start]);
                    out.push_str(&new_dest);
                    cursor = end;
                }
            }
            out.push_str(&text[cursor..]);
        }
    }
    out
}

pub fn rewrite_links(
    root: &Path,
    markdown: &str,
    old_path: &str,
    new_path: &str,
    moves: &[Move],
) -> String {
    let old_dir = parent_dir(old_path);
    let new_dir = parent_dir(new_path);
    map_destinations(markdown, |dest| {
        let (target, suffix) = link_target(&old_dir, dest)?;
        let moved_target = after_moves(&target, moves);
        if moved_target == target && (old_dir == new_dir || !root.join(&target).exists()) {
            return None;
        }
        Some(format!(
            "{}{suffix}",
            encode(&relative_to(&new_dir, &moved_target))
        ))
    })
}

pub fn linked_paths(markdown: &str, page_path: &str) -> Vec<String> {
    let dir = parent_dir(page_path);
    let mut paths = Vec::new();
    map_destinations(markdown, |dest| {
        paths.extend(link_target(&dir, dest).map(|(target, _)| target));
        None
    });
    paths
}

pub fn relink_pages(
    root: &Path,
    moves: &[Move],
    ignored_dirs: &[String],
) -> (Vec<Moved>, Vec<String>) {
    let mut moved = Vec::new();
    let mut stale = Vec::new();
    for (id, entry) in page_files(root, ignored_dirs) {
        let Ok(markdown) = std::fs::read_to_string(entry.path()) else {
            continue;
        };
        let new_path = page_file(&id);
        let old_path = moves
            .iter()
            .find_map(|(from, to)| relocate(&new_path, to, from))
            .unwrap_or_else(|| new_path.clone());
        let rewritten = rewrite_links(root, &markdown, &old_path, &new_path, moves);
        let markdown = if rewritten == markdown {
            markdown
        } else {
            match std::fs::write(entry.path(), &rewritten) {
                Ok(()) => rewritten,
                Err(_) => {
                    stale.push(id);
                    markdown
                }
            }
        };
        if old_path != new_path {
            moved.push(Moved {
                old_path,
                new_path,
                markdown,
            });
        }
    }
    (moved, stale)
}
