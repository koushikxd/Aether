//! What a page's markdown says about it: its title, its preview line, and the
//! markdown of a new page.

use std::sync::LazyLock;

/// The title of a page with no text, which the editor shows as a placeholder.
pub const UNTITLED: &str = "Untitled";

/// Whitespace only, counting the no-break space and byte-order mark that
/// pasted text carries.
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

/// Where `part`, a slice of `content`, starts in it.
fn offset_in(content: &str, part: &str) -> usize {
    part.as_ptr() as usize - content.as_ptr() as usize
}

fn title_line(content: &str) -> Option<&str> {
    strip_frontmatter(content)
        .lines()
        .find(|line| !is_effectively_empty(line))
}

/// The page's title: its first line, without the `# ` of a heading, at most
/// 50 characters when it is not a heading. The file name follows it.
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

/// `title` as the app shows it: without markdown syntax, and "Untitled" when
/// nothing is left. The file name follows the title as written.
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

/// The first line after the title with text, without markdown, at most 100
/// characters.
pub fn generate_preview(content: &str) -> String {
    let Some(title) = title_line(content) else {
        return String::new();
    };
    let after_title = &content[offset_in(content, title) + title.len()..];
    after_title
        .lines()
        .map(|line| strip_markdown(line.trim()))
        .find(|stripped| !stripped.is_empty())
        .map(|stripped| stripped.chars().take(100).collect())
        .unwrap_or_default()
}

static IMAGE_RE: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"!\[([^\]]*)\]\([^)]+\)").unwrap());
static LINK_RE: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"\[([^\]]+)\]\([^)]+\)").unwrap());
static LIST_MARKER_RE: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"^(\s*[-+*]|\s*\d+\.)\s+").unwrap());

/// `result` with each `marker`...`marker` pair replaced by what it encloses.
/// With `non_empty`, an adjacent pair (`**` for `*`) ends the search.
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

fn strip_markdown(text: &str) -> String {
    let mut result = text.to_string();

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

    result = result
        .replace("&nbsp;", " ")
        .replace('\u{00A0}', " ")
        .replace('\u{200B}', "");
    result.trim().to_string()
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

    /// The fake backend's `displayTitle` (tests/e2e/fake-backend.ts) is held
    /// to the same cases by tests/e2e/display-titles.spec.ts.
    #[test]
    fn display_titles_drop_markdown() {
        let cases: Vec<(String, String)> =
            serde_json::from_str(include_str!("display_titles.json")).unwrap();
        for (title, shown) in cases {
            assert_eq!(display_title(&title), shown, "for {title:?}");
        }
    }

    #[test]
    fn previews_drop_markdown() {
        assert_eq!(
            generate_preview("# T\n\n- [ ] **bold** _it_ `code` [link](x) ![img](y.png)"),
            "bold it code link img"
        );
        assert_eq!(generate_preview("# T\n\n2 * 3 = 6"), "2 * 3 = 6");
    }
}
