use super::text::{is_effectively_empty, UNTITLED};

pub fn sanitize_filename(title: &str) -> String {
    let sanitized: String = title
        .chars()
        .filter(|c| *c != '\u{00A0}' && *c != '\u{FEFF}')
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            _ => c,
        })
        .collect();

    let trimmed = sanitized.trim();
    if trimmed.is_empty() || is_effectively_empty(trimmed) {
        UNTITLED.to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn first_free(
    candidate: impl Fn(usize) -> String,
    mut taken: impl FnMut(&str) -> bool,
) -> (String, usize) {
    let mut n = 0;
    loop {
        let name = candidate(n);
        if !taken(&name) {
            return (name, n);
        }
        n += 1;
    }
}

pub fn numbered(base: &str, n: usize) -> String {
    if n == 0 {
        base.to_string()
    } else {
        format!("{base}-{n}")
    }
}

fn ordinal_suffix(day: u32) -> &'static str {
    match (day % 100, day % 10) {
        (11..=13, _) => "th",
        (_, 1) => "st",
        (_, 2) => "nd",
        (_, 3) => "rd",
        _ => "th",
    }
}

pub fn expand_name_template(template: &str) -> String {
    use chrono::{Datelike, Local};

    let now = Local::now();
    let day = now.day();
    template
        .replace("{timestamp}", &now.timestamp().to_string())
        .replace("{date}", &now.format("%Y-%m-%d").to_string())
        .replace("{year}", &now.format("%Y").to_string())
        .replace("{month}", &now.format("%m").to_string())
        .replace("{day}", &now.format("%d").to_string())
        .replace("{monthName}", &now.format("%B").to_string())
        .replace("{monthShort}", &now.format("%b").to_string())
        .replace("{weekday}", &now.format("%A").to_string())
        .replace("{weekdayShort}", &now.format("%a").to_string())
        .replace("{dayOrdinal}", &format!("{day}{}", ordinal_suffix(day)))
        .replace("{time}", &now.format("%H-%M-%S").to_string())
}

pub fn template_title(expanded: &str, n: usize) -> String {
    expanded.replace("{counter}", &(n + 1).to_string())
}

pub fn asset_name(assets_dir: &std::path::Path, source: &std::path::Path) -> String {
    let stem = sanitize_filename(
        source
            .file_stem()
            .and_then(|n| n.to_str())
            .unwrap_or("file"),
    );
    let extension = source
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| format!(".{e}"))
        .unwrap_or_default();
    first_free(
        |n| format!("{}{extension}", numbered(&stem, n)),
        |name| assets_dir.join(name).exists(),
    )
    .0
}
