//! Git's conflict markers. A conflict is the lines between an opening
//! marker (`<<<<<<< label`), a separator (`=======`), and a closing marker
//! (`>>>>>>> label`), with this device's side first.

/// The marker size git writes, unless a `conflict-marker-size` attribute
/// asks for longer ones.
const SIZE: usize = 7;

pub const SEPARATOR: &str = "=======";

pub fn opening(label: &str) -> String {
    format!("{} {label}", "<".repeat(SIZE))
}

pub fn closing(label: &str) -> String {
    format!("{} {label}", ">".repeat(SIZE))
}

/// The size of the opening or closing marker that `line` is: a run of `<`
/// or `>`, then a space or the end of the line.
fn marker_size(line: &str) -> Option<usize> {
    ['<', '>'].into_iter().find_map(|c| {
        let rest = line.trim_start_matches(c);
        let size = line.len() - rest.len();
        (size > 0 && (rest.is_empty() || rest.starts_with(' '))).then_some(size)
    })
}

/// Whether a line of `text` opens or closes a conflict. Fenced code counts,
/// since git writes markers there too, and so do markers longer than git's
/// default.
pub fn any_line(text: &str) -> bool {
    text.lines()
        .any(|line| marker_size(line).is_some_and(|size| size >= SIZE))
}

/// The number, from 1, of the first line outside fenced code that opens or
/// closes a conflict with git's default marker size. A lone `=======` is a
/// setext heading, so the separator does not count.
pub fn first_outside_code(markdown: &str) -> Option<usize> {
    let mut fence = crate::relink::CodeFence::default();
    markdown.lines().enumerate().find_map(|(number, line)| {
        (!fence.is_code(line) && marker_size(line) == Some(SIZE)).then_some(number + 1)
    })
}

/// `ours` and `theirs` as one conflict, each side ending in a newline.
pub fn both(ours_label: &str, ours: &[u8], theirs_label: &str, theirs: &[u8]) -> Vec<u8> {
    let line = |text: &[u8]| {
        let mut text = text.to_vec();
        if !text.ends_with(b"\n") {
            text.push(b'\n');
        }
        text
    };
    [
        line(opening(ours_label).as_bytes()),
        line(ours),
        line(SEPARATOR.as_bytes()),
        line(theirs),
        line(closing(theirs_label).as_bytes()),
    ]
    .concat()
}
