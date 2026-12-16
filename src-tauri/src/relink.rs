use crate::pages::text::escape_markdown;
use crate::paths::{after_moves, page_file, page_files, relocate, Move};
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag, TagEnd};
use regex::Regex;
use serde::Deserialize;
use std::ops::Range;
use std::path::Path;
use std::sync::LazyLock;

static IMG_SRC: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)<img\s[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')"#).expect("valid regex")
});

static LINK_DEFINITION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^ {0,3}\[[^\]]+\]:[ \t]*").expect("valid regex"));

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

fn events(markdown: &str) -> impl Iterator<Item = (Event<'_>, Range<usize>)> {
    let options =
        Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS;
    Parser::new_ext(markdown, options).into_offset_iter()
}

fn code_ranges(markdown: &str) -> Vec<Range<usize>> {
    events(markdown)
        .filter_map(|(event, range)| match event {
            Event::Start(Tag::CodeBlock(_)) | Event::Code(_) => Some(range),
            _ => None,
        })
        .collect()
}

fn map_text(
    out: &mut String,
    text: &str,
    line_start: bool,
    f: &mut impl FnMut(&str) -> Option<String>,
) {
    let mut cursor = 0;
    for (start, end, html) in destinations(text, line_start) {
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

fn map_destinations(markdown: &str, mut f: impl FnMut(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(markdown.len());
    let code = code_ranges(markdown);
    let mut next_code = 0;
    let mut line_start = 0;
    for line in markdown.split_inclusive('\n') {
        let line_end = line_start + line.len();
        let mut at = line_start;
        while next_code < code.len() && code[next_code].start < line_end {
            let range = &code[next_code];
            let (start, end) = (range.start.max(at), range.end.min(line_end));
            if start < end {
                map_text(&mut out, &markdown[at..start], at == line_start, &mut f);
                out.push_str(&markdown[start..end]);
                at = end;
            }
            if range.end > line_end {
                break;
            }
            next_code += 1;
        }
        map_text(&mut out, &markdown[at..line_end], at == line_start, &mut f);
        line_start = line_end;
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

pub struct Retitled<'a> {
    pub path: &'a str,
    pub shown_before: [&'a str; 2],
    pub title: &'a str,
}

fn relabel_links<'a>(markdown: &str, new_label: impl Fn(&str, &str) -> Option<&'a str>) -> String {
    struct OpenLink {
        dest: String,
        label: Range<usize>,
        shown: String,
    }
    let mut out = String::with_capacity(markdown.len());
    let mut cursor = 0;
    let mut in_cell = false;
    let mut open: Option<OpenLink> = None;
    for (event, range) in events(markdown) {
        match event {
            Event::Start(Tag::TableCell) => in_cell = true,
            Event::End(TagEnd::TableCell) => in_cell = false,
            Event::Start(Tag::Link {
                link_type: LinkType::Inline,
                dest_url,
                ..
            }) => {
                open = Some(OpenLink {
                    dest: dest_url.into_string(),
                    label: range.start + 1..range.start + 1,
                    shown: String::new(),
                });
            }
            Event::Text(text) => {
                if let Some(link) = open.as_mut() {
                    link.shown.push_str(&text);
                    link.label.end = range.end;
                }
            }
            Event::End(TagEnd::Link) => {
                let Some(link) = open.take() else { continue };
                let Some(label) = new_label(&link.dest, &link.shown) else {
                    continue;
                };
                let label = escape_markdown(label);
                out.push_str(&markdown[cursor..link.label.start]);
                out.push_str(&if in_cell {
                    label.replace('|', "\\|")
                } else {
                    label
                });
                cursor = link.label.end;
            }
            _ => open = None,
        }
    }
    out.push_str(&markdown[cursor..]);
    out
}

fn retitle_links(markdown: &str, page_path: &str, retitled: &Retitled) -> String {
    let dir = parent_dir(page_path);
    relabel_links(markdown, |dest, shown| {
        let (path, _) = link_target(&dir, dest)?;
        (path == retitled.path && retitled.shown_before.contains(&shown)).then_some(retitled.title)
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct HeadingRename {
    pub from: String,
    pub to: String,
    pub from_text: String,
    pub to_text: String,
}

fn rename_headings(
    markdown: &str,
    page_path: &str,
    heading_path: &str,
    renamed: &[HeadingRename],
) -> String {
    let dir = parent_dir(page_path);
    let find = |dest: &str| {
        let (path, fragment) = if dest.starts_with('#') {
            (page_path.to_string(), dest)
        } else {
            link_target(&dir, dest)?
        };
        let slug = urlencoding::decode(fragment.strip_prefix('#')?).ok()?;
        renamed
            .iter()
            .find(|heading| path == heading_path && heading.from == slug)
    };
    let relabeled = relabel_links(markdown, |dest, shown| {
        find(dest)
            .filter(|heading| heading.from_text == shown)
            .map(|heading| heading.to_text.as_str())
    });
    map_destinations(&relabeled, |dest| {
        let heading = find(dest)?;
        let (path, _) = dest.split_once('#')?;
        let close = if dest.starts_with('<') { ">" } else { "" };
        Some(format!("{path}#{}{close}", encode(&heading.to)))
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

#[derive(Debug, PartialEq, Eq)]
pub enum LinkTo {
    Path(String),
    Title(String),
}

pub struct Link {
    pub to: LinkTo,
    pub at: Range<usize>,
}

pub fn wikilinks(markdown: &str) -> Vec<Range<usize>> {
    let mut found = Vec::new();
    let mut from = 0;
    while let Some(open) = markdown[from..].find("[[") {
        let title = from + open + 2;
        from = title;
        let line = markdown[title..].lines().next().unwrap_or_default();
        let end = line
            .char_indices()
            .map(|(i, _)| i)
            .find(|&i| i > 0 && line[i..].starts_with("]]") && !line[i + 2..].starts_with(']'));
        if let Some(end) = end {
            found.push(title..title + end);
            from = title + end + 2;
        }
    }
    found
}

pub fn links(markdown: &str, page_path: &str) -> Vec<Link> {
    if !markdown.contains('[') {
        return Vec::new();
    }
    let dir = parent_dir(page_path);
    let mut code = Vec::new();
    let mut found = Vec::new();
    for (event, at) in events(markdown) {
        match event {
            Event::Start(Tag::CodeBlock(_)) | Event::Code(_) => code.push(at),
            Event::Start(Tag::Link { dest_url, .. }) => {
                found.extend(link_target(&dir, &dest_url).map(|(path, _)| Link {
                    to: LinkTo::Path(path),
                    at,
                }));
            }
            _ => {}
        }
    }
    found.extend(
        wikilinks(markdown)
            .into_iter()
            .filter(|at| !code.iter().any(|code| code.contains(&at.start)))
            .map(|at| Link {
                to: LinkTo::Title(markdown[at.clone()].to_lowercase()),
                at,
            }),
    );
    found.sort_by_key(|link| link.at.start);
    found
}

fn write_links(
    file: &Path,
    id: String,
    markdown: String,
    rewritten: String,
    stale: &mut Vec<String>,
) -> String {
    if rewritten == markdown {
        return markdown;
    }
    match std::fs::write(file, &rewritten) {
        Ok(()) => rewritten,
        Err(_) => {
            stale.push(id);
            markdown
        }
    }
}

pub fn relink_headings(
    root: &Path,
    heading_path: &str,
    renamed: &[HeadingRename],
    own_links: bool,
    ignored_dirs: &[String],
) -> Vec<String> {
    let mut stale = Vec::new();
    for (id, entry) in page_files(root, ignored_dirs) {
        let path = page_file(&id);
        if path == heading_path && !own_links {
            continue;
        }
        let Ok(markdown) = std::fs::read_to_string(entry.path()) else {
            continue;
        };
        let rewritten = rename_headings(&markdown, &path, heading_path, renamed);
        write_links(entry.path(), id, markdown, rewritten, &mut stale);
    }
    stale
}

pub fn relink_pages(
    root: &Path,
    moves: &[Move],
    retitled: Option<&Retitled>,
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
        let mut rewritten = rewrite_links(root, &markdown, &old_path, &new_path, moves);
        if let Some(retitled) = retitled.filter(|r| r.path != new_path) {
            rewritten = retitle_links(&rewritten, &new_path, retitled);
        }
        let markdown = write_links(entry.path(), id, markdown, rewritten, &mut stale);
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
