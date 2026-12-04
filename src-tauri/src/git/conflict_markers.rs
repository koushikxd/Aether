const SIZE: usize = 7;

pub const SEPARATOR: &str = "=======";

pub fn opening(label: &str) -> String {
    format!("{} {label}", "<".repeat(SIZE))
}

pub fn closing(label: &str) -> String {
    format!("{} {label}", ">".repeat(SIZE))
}

fn marker_size(line: &str) -> Option<usize> {
    ['<', '>'].into_iter().find_map(|c| {
        let rest = line.trim_start_matches(c);
        let size = line.len() - rest.len();
        (size > 0 && (rest.is_empty() || rest.starts_with(' '))).then_some(size)
    })
}

pub fn any_line(text: &str) -> bool {
    text.lines()
        .any(|line| marker_size(line).is_some_and(|size| size >= SIZE))
}

pub fn first_outside_code(markdown: &str) -> Option<usize> {
    let mut fence = crate::relink::CodeFence::default();
    markdown.lines().enumerate().find_map(|(number, line)| {
        (!fence.is_code(line) && marker_size(line) == Some(SIZE)).then_some(number + 1)
    })
}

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
