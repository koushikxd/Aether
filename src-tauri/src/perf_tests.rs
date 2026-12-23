use crate::test_support::{save_text_artifact, TestWorkspace};
use std::time::{Duration, Instant};
use tauri::async_runtime::block_on;

const RUNS: usize = 5;
const BIG_PAGE: &str = "Big/Spec 0";

fn paragraph(seed: usize) -> String {
    let words = [
        "plan", "review", "launch", "budget", "design", "notes", "meeting", "draft", "ship",
        "market", "roadmap", "hiring", "travel", "garden", "recipe", "invoice",
    ];
    (0..60)
        .map(|i| words[(seed * 7 + i * 3) % words.len()])
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn seed_workspace(workspace: &TestWorkspace, pages: usize) {
    let parents = pages / 20;
    let mut written = 0;
    for p in 0..parents {
        let parent = format!("Project {p}");
        workspace.write(
            &format!("{parent}.md"),
            &format!("# {parent}\n\n{}\n", paragraph(p)),
        );
        written += 1;
        for c in 0..19 {
            let title = format!("Task {p}.{c}");
            workspace.write(
                &format!("{parent}/{title}.md"),
                &format!(
                    "# {title}\n\n{} [{parent}](../Project%20{p}.md)\n\n{}\n",
                    paragraph(p + c),
                    paragraph(c)
                ),
            );
            written += 1;
        }
    }
    for n in 0..5 {
        let body: String = (0..80).map(|i| paragraph(n + i) + "\n\n").collect();
        workspace.write(
            &format!("Big/Spec {n}.md"),
            &format!("# Spec {n}\n\n{body}"),
        );
        written += 1;
    }
    while written < pages {
        workspace.write(
            &format!("Loose {written}.md"),
            &format!("# Loose {written}\n\n{}\n", paragraph(written)),
        );
        written += 1;
    }
}

fn median(mut times: Vec<Duration>) -> f64 {
    times.sort();
    times[times.len() / 2].as_secs_f64() * 1000.0
}

fn time<T>(run: impl FnMut() -> T) -> f64 {
    let mut run = run;
    median(
        (0..RUNS)
            .map(|_| {
                let start = Instant::now();
                std::hint::black_box(run());
                start.elapsed()
            })
            .collect(),
    )
}

fn once<T>(run: impl FnOnce() -> T) -> f64 {
    let start = Instant::now();
    std::hint::black_box(run());
    start.elapsed().as_secs_f64() * 1000.0
}

fn measure(pages: usize) -> Vec<(String, f64)> {
    let workspace = TestWorkspace::new();
    seed_workspace(&workspace, pages);
    let root = workspace.root().to_path_buf();
    let state = || workspace.state();
    let mut results = Vec::new();
    let mut record = |name: &str, ms: f64| {
        println!("{pages} pages: {name}: {ms:.1} ms");
        results.push((format!("{name} ({pages})"), ms));
    };

    record(
        "list_pages, first call",
        once(|| {
            block_on(crate::commands::pages::list_pages(
                workspace.handle().clone(),
                state(),
            ))
            .unwrap()
        }),
    );
    record(
        "list_pages, again",
        time(|| {
            block_on(crate::commands::pages::list_pages(
                workspace.handle().clone(),
                state(),
            ))
            .unwrap()
        }),
    );
    let data = tempfile::TempDir::new().unwrap();
    *state().workspace_data.write().unwrap() = Some(data.path().to_path_buf());
    state().page_cache.lock().unwrap().dirty = true;
    block_on(crate::commands::pages::list_pages(
        workspace.handle().clone(),
        state(),
    ))
    .unwrap();
    record(
        "list_pages, new launch with the saved cache",
        once(|| {
            *state().page_cache.lock().unwrap() = crate::page_cache::load(data.path());
            block_on(crate::commands::pages::list_pages(
                workspace.handle().clone(),
                state(),
            ))
            .unwrap()
        }),
    );
    record(
        "rank_pages \"task 7.12\"",
        time(|| {
            block_on(crate::commands::pages::rank_pages(
                workspace.handle().clone(),
                "task 7.12".into(),
                10,
                state(),
            ))
            .unwrap()
        }),
    );
    let backlinks = || {
        block_on(crate::commands::pages::list_backlinks(
            workspace.handle().clone(),
            "Project 7".into(),
            state(),
        ))
        .unwrap()
    };
    record("list_backlinks, first call", once(backlinks));
    record("list_backlinks, again", time(backlinks));
    record(
        "read_page, 50 KB page",
        time(|| block_on(crate::commands::pages::read_page(BIG_PAGE.into(), state())).unwrap()),
    );
    record(
        "search index build",
        once(|| crate::search::open(&state().search_index, &root, &[]).unwrap()),
    );
    for query in ["r", "roadm", "review budget", "oadma", "zzqx"] {
        record(
            &format!("find_pages \"{query}\""),
            time(|| {
                block_on(crate::commands::pages::find_pages(
                    workspace.handle().clone(),
                    query.into(),
                    50,
                    state(),
                ))
                .unwrap()
            }),
        );
    }
    results
}

#[test]
#[ignore = "benchmark: cargo test --release perf -- --ignored --nocapture"]
fn perf_page_list_open_and_search() {
    let label = std::env::var("PERF_LABEL").unwrap_or_else(|_| "run".into());
    let mut results = measure(2_000);
    results.extend(measure(10_000));
    let json = serde_json::to_string_pretty(
        &results
            .iter()
            .map(|(name, ms)| (name.clone(), (ms * 100.0).round() / 100.0))
            .collect::<std::collections::BTreeMap<_, _>>(),
    )
    .unwrap();
    let path = save_text_artifact(&format!("perf-rust-{label}"), &json);
    println!("wrote {}", path.display());
}
