use std::sync::LazyLock;

pub const UNTITLED: &str = "Untitled";

pub(crate) fn is_effectively_empty(s: &str) -> bool {
    s.chars()
        .all(|c| c.is_whitespace() || c == '\u{00A0}' || c == '\u{FEFF}')
}

fn strip_frontmatter(content: &str) -> &str {
    let trimmed = content.trim_start();
    if let Some(rest) = trimmed.strip_prefix("---") {
        if let Some(end) = rest.find("\n---") {
            let after_close = &rest[end + 4..];
            return after_close
                .strip_prefix("\r\n")
                .or_else(|| after_close.strip_prefix('\n'))
                .unwrap_or(after_close);
        }
    }
    content
}

fn offset_in(content: &str, part: &str) -> usize {
    part.as_ptr() as usize - content.as_ptr() as usize
}

fn title_line(content: &str) -> Option<&str> {
    strip_frontmatter(content)
        .lines()
        .find(|line| !is_effectively_empty(line))
}

pub fn extract_title(content: &str) -> String {
    let Some(line) = title_line(content) else {
        return UNTITLED.to_string();
    };
    let trimmed = line.trim();
    match trimmed.strip_prefix("# ") {
        Some(heading) if !is_effectively_empty(heading) => heading.trim().to_string(),
        _ => trimmed.chars().take(50).collect(),
    }
}

pub fn display_title(title: &str) -> String {
    let shown = strip_markdown(title);
    if shown.is_empty() {
        UNTITLED.to_string()
    } else {
        shown
    }
}

pub fn new_page_markdown(title: &str, body: &str) -> String {
    let body = body.trim_end_matches(['\n', '\r']);
    if body.trim().is_empty() {
        format!("# {title}\n")
    } else {
        format!("# {title}\n\n{body}\n")
    }
}

pub fn copy_markdown(content: &str) -> String {
    let Some(line) = title_line(content) else {
        return content.to_string();
    };
    let is_heading = line
        .trim()
        .strip_prefix("# ")
        .is_some_and(|heading| !is_effectively_empty(heading));
    if !is_heading {
        return content.to_string();
    }
    let end = offset_in(content, line) + line.trim_end().len();
    format!("{} (Copy){}", &content[..end], &content[end..])
}

pub fn generate_preview(content: &str) -> String {
    let Some(title) = title_line(content) else {
        return String::new();
    };
    let after_title = &content[offset_in(content, title) + title.len()..];
    after_title
        .lines()
        .map(|line| strip_markdown(line.trim()))
        .find(|stripped| has_text(stripped))
        .map(|stripped| stripped.chars().take(100).collect())
        .unwrap_or_default()
}

fn has_text(line: &str) -> bool {
    line.chars()
        .any(|c| !c.is_whitespace() && !matches!(c, '-' | '=' | '*' | '_'))
}

static IMAGE_RE: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"!\[([^\]]*)\]\([^)]+\)").unwrap());
static LINK_RE: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"\[([^\]]+)\]\([^)]+\)").unwrap());
static LIST_MARKER_RE: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"^(\s*[-+*]|\s*\d+\.)\s+").unwrap());

fn unwrap_pairs(mut result: String, marker: &str, non_empty: bool) -> String {
    let len = marker.len();
    while let Some(start) = result.find(marker) {
        let Some(end) = result[start + len..].find(marker) else {
            break;
        };
        if non_empty && end == 0 {
            break;
        }
        let inner = &result[start + len..start + len + end];
        result = format!(
            "{}{}{}",
            &result[..start],
            inner,
            &result[start + 2 * len + end..]
        );
    }
    result
}

const LITERALS: u32 = 0xE000;

fn hide_escaped(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match chars.next_if(|next| c == '\\' && next.is_ascii_punctuation()) {
            Some(escaped) => out.extend(char::from_u32(LITERALS + escaped as u32)),
            None => out.push(c),
        }
    }
    out
}

fn show_escaped(text: &str) -> String {
    text.chars()
        .map(|c| match (c as u32).checked_sub(LITERALS) {
            Some(code @ 0..=0x7F) => char::from(code as u8),
            _ => c,
        })
        .collect()
}

fn decode_entities(text: &str) -> String {
    text.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
}

fn strip_markdown(text: &str) -> String {
    let mut result = hide_escaped(text);

    let trimmed = result.trim_start();
    if trimmed.starts_with('#') {
        result = trimmed.trim_start_matches('#').trim_start().to_string();
    }

    result = unwrap_pairs(result, "~~", false);
    result = unwrap_pairs(result, "**", false);
    result = unwrap_pairs(result, "__", false);
    result = unwrap_pairs(result, "`", false);

    result = IMAGE_RE.replace_all(&result, "$1").to_string();
    result = LINK_RE.replace_all(&result, "$1").to_string();

    result = unwrap_pairs(result, "*", true);
    result = unwrap_pairs(result, "_", true);

    result = result
        .replace("- [ ] ", "")
        .replace("- [x] ", "")
        .replace("- [X] ", "");
    result = LIST_MARKER_RE.replace(&result, "").to_string();

    show_escaped(&decode_entities(&plain_spaces(&result)))
        .trim()
        .to_string()
}

pub(crate) fn plain_line(line: &str) -> String {
    strip_markdown(line.trim())
        .replace("[[", "")
        .replace("]]", "")
}

pub fn line_around(line: &str, query: &str, max: usize) -> String {
    let chars: Vec<char> = line.chars().collect();
    if chars.len() <= max {
        return line.to_string();
    }
    let lower = line.to_lowercase();
    let at = lower
        .find(&query.to_lowercase())
        .map_or(0, |byte| lower[..byte].chars().count());
    let start = at.saturating_sub(max / 4).min(chars.len() - max);
    let mut out: String = chars[start..start + max].iter().collect();
    if start > 0 {
        out.insert_str(0, "...");
    }
    if start + max < chars.len() {
        out.push_str("...");
    }
    out
}

pub fn escape_markdown(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut before = None;
    for (i, c) in text.char_indices() {
        let rest = &text[i + c.len_utf8()..];
        let after = rest.chars().next();
        let word = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
        match c {
            '_' if word(before) && word(after) => out.push(c),
            '\\' if after.is_some_and(|a| !a.is_ascii_punctuation()) => out.push(c),
            '&' if !starts_entity(rest) => out.push(c),
            '&' => out.push_str("&amp;"),
            '<' if after
                .is_some_and(|a| !a.is_ascii_alphabetic() && !matches!(a, '/' | '!' | '?')) =>
            {
                out.push(c)
            }
            '<' => out.push_str("&lt;"),
            '>' if before.is_some_and(|b| b != '\n') => out.push(c),
            '>' => out.push_str("&gt;"),
            '\\' | '`' | '*' | '_' | '[' | ']' | '~' => {
                out.push('\\');
                out.push(c);
            }
            _ => out.push(c),
        }
        before = Some(c);
    }
    out
}

fn starts_entity(rest: &str) -> bool {
    let Some((name, _)) = rest.split_once(';') else {
        return false;
    };
    let all = |s: &str, f: fn(&char) -> bool| !s.is_empty() && s.chars().all(|c| f(&c));
    match name.strip_prefix('#') {
        Some(num) => match num.strip_prefix(['x', 'X']) {
            Some(hex) => all(hex, char::is_ascii_hexdigit),
            None => all(num, char::is_ascii_digit),
        },
        None => all(name, |c| c.is_ascii_alphanumeric() || *c == '_'),
    }
}

pub(crate) fn plain_spaces(text: &str) -> String {
    text.replace("&nbsp;", " ")
        .replace('\u{00A0}', " ")
        .replace('\u{200B}', "")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_copy_gets_copy_after_a_heading_title_only() {
        assert_eq!(copy_markdown("# Plan\n\nbody\n"), "# Plan (Copy)\n\nbody\n");
        assert_eq!(
            copy_markdown("---\ntags: a\n---\n\n# Plan  \nbody"),
            "---\ntags: a\n---\n\n# Plan (Copy)  \nbody"
        );
        assert_eq!(
            copy_markdown("Some text\n# Later\n"),
            "Some text\n# Later\n"
        );
        assert_eq!(copy_markdown(""), "");
    }

    #[test]
    fn a_new_page_is_its_heading_and_body() {
        assert_eq!(new_page_markdown("Plan", ""), "# Plan\n");
        assert_eq!(new_page_markdown("Plan", " \n"), "# Plan\n");
        assert_eq!(new_page_markdown("Plan", "body\n\n"), "# Plan\n\nbody\n");
    }

    #[test]
    fn the_preview_starts_after_the_title_line() {
        let after_frontmatter = "---\ntags: a\n---\n\n# Plan\n\nFirst line";
        assert_eq!(generate_preview(after_frontmatter), "First line");
        assert_eq!(generate_preview("\n\n# Plan\nFirst line"), "First line");
        assert_eq!(
            generate_preview("\u{00A0}\n# Plan\nFirst line"),
            "First line"
        );
        assert_eq!(generate_preview("# Plan"), "");
    }

    #[test]
    fn display_titles_drop_markdown() {
        let cases: Vec<(String, String)> =
            serde_json::from_str(include_str!("display_titles.json")).unwrap();
        for (title, shown) in cases {
            assert_eq!(display_title(&title), shown, "for {title:?}");
        }
    }
}
