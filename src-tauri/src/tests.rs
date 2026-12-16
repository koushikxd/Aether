use crate::relink::HeadingRename;
use crate::test_support::TestWorkspace;

#[test]
fn save_page_writes_markdown_file_named_after_title() {
    let workspace = TestWorkspace::new();
    workspace.write("Projects/Plan.md", "# Plan\n");
    workspace.write("Untitled.md", "");

    let saved = tauri::async_runtime::block_on(crate::commands::pages::save_page(
        workspace.handle().clone(),
        "Untitled".to_string(),
        "# Hello World\n\nFirst line.\n".to_string(),
        workspace.state(),
    ))
    .expect("save_page");

    workspace.save_artifact("save_page_writes_markdown_file_named_after_title");
    assert_eq!(saved.id, "Hello World");
    assert_eq!(
        workspace.read("Hello World.md"),
        "# Hello World\n\nFirst line.\n"
    );
    assert_eq!(workspace.tree(), ["Hello World.md", "Projects/Plan.md"]);
}

fn copy_image(workspace: &TestWorkspace, source: &std::path::Path) -> Result<String, String> {
    tauri::async_runtime::block_on(crate::commands::assets::copy_image_to_assets(
        source.to_string_lossy().into_owned(),
        workspace.state(),
    ))
}

fn paste_image(workspace: &TestWorkspace, bytes: &[u8]) -> Result<String, String> {
    use base64::Engine;
    let data = base64::engine::general_purpose::STANDARD.encode(bytes);
    tauri::async_runtime::block_on(crate::commands::assets::save_clipboard_image(
        data,
        workspace.state(),
    ))
}

#[test]
fn copy_image_to_assets_refuses_a_file_that_is_not_an_image() {
    let workspace = TestWorkspace::new();
    let outside = tempfile::TempDir::new().expect("source dir");
    let source = outside.path().join("report.pdf");
    std::fs::write(&source, b"%PDF-1.7").expect("write source");

    let copied = copy_image(&workspace, &source);

    assert_eq!(
        copied,
        Err("Only image files can be copied to assets".to_string())
    );
    assert!(workspace.tree().is_empty(), "{:?}", workspace.tree());
}

#[test]
fn save_clipboard_image_keeps_the_real_image_type() {
    let workspace = TestWorkspace::new();
    let samples: [(&[u8], &str); 6] = [
        (b"\x89PNG\r\n\x1a\n rest", "png"),
        (b"\xff\xd8\xff\xe0 rest", "jpg"),
        (b"GIF89a rest", "gif"),
        (b"RIFF\x10\0\0\0WEBPVP8 rest", "webp"),
        (b"BM rest", "bmp"),
        (b"II*\0 rest", "tiff"),
    ];

    for (bytes, ext) in samples {
        let saved = paste_image(&workspace, bytes).expect("paste");
        assert!(saved.starts_with("assets/screenshot-"), "{saved}");
        assert!(
            saved.ends_with(&format!(".{ext}")),
            "{saved} should end in .{ext}"
        );
        assert_eq!(
            std::fs::read(workspace.root().join(&saved)).expect("read"),
            bytes
        );
    }
    workspace.save_artifact("save_clipboard_image_keeps_the_real_image_type");
}

#[test]
fn save_clipboard_image_rejects_unknown_data() {
    let workspace = TestWorkspace::new();
    assert!(paste_image(&workspace, b"plain text, not an image").is_err());
    assert!(workspace.tree().is_empty(), "{:?}", workspace.tree());
}

fn copy_file(workspace: &TestWorkspace, source: &std::path::Path) -> Result<String, String> {
    tauri::async_runtime::block_on(crate::commands::assets::copy_file_to_assets(
        source.to_string_lossy().into_owned(),
        workspace.state(),
    ))
}

#[test]
fn copy_file_to_assets_copies_any_file_with_sanitized_name_and_suffixes() {
    let workspace = TestWorkspace::new();
    let outside = tempfile::TempDir::new().expect("source dir");
    let pdf = outside.path().join("Q3: report.pdf");
    let bare = outside.path().join("Makefile");
    std::fs::write(&pdf, b"%PDF-1.7").expect("write pdf");
    std::fs::write(&bare, b"all:").expect("write bare");

    let first = copy_file(&workspace, &pdf).expect("first copy");
    let second = copy_file(&workspace, &pdf).expect("second copy");
    let no_ext = copy_file(&workspace, &bare).expect("copy without extension");

    workspace.save_artifact("copy_file_to_assets_copies_any_file_with_sanitized_name_and_suffixes");
    assert_eq!(first, "assets/Q3- report.pdf");
    assert_eq!(second, "assets/Q3- report-1.pdf");
    assert_eq!(no_ext, "assets/Makefile");
    assert_eq!(workspace.read("assets/Q3- report-1.pdf"), "%PDF-1.7");
    assert!(copy_file(&workspace, outside.path()).is_err());
    assert!(copy_file(&workspace, &outside.path().join("missing.pdf")).is_err());
    assert_eq!(
        workspace.tree(),
        [
            "assets/Makefile",
            "assets/Q3- report-1.pdf",
            "assets/Q3- report.pdf"
        ]
    );
}

#[test]
fn get_asset_size_reads_files_in_assets_only() {
    let workspace = TestWorkspace::new();
    workspace.write("assets/report.pdf", "0123456789");
    workspace.write("Secret.md", "# Secret\n");
    let size = |rel: &str| {
        let path = workspace.root().join(rel).to_string_lossy().into_owned();
        tauri::async_runtime::block_on(crate::commands::assets::get_asset_size(
            path,
            workspace.state(),
        ))
    };

    assert_eq!(size("assets/report.pdf"), Ok(10));
    for refused in ["Secret.md", "assets/../Secret.md", "assets/missing.pdf"] {
        assert!(size(refused).is_err(), "{refused}");
    }
}

fn move_page(workspace: &TestWorkspace, id: &str, target: &str) -> String {
    tauri::async_runtime::block_on(crate::commands::pages::move_page(
        workspace.handle().clone(),
        id.to_string(),
        target.to_string(),
        workspace.state(),
    ))
    .expect("move_page")
}

const TRIP: &str = "# Trip

![Beach](assets/beach%20day.png)
<img src=\"assets/beach%20day.png\" width=\"320\">
[Ticket](assets/ticket.pdf)
[Packing](Lists/Packing%20List.md#shoes \"Packing list\")
[Me](Trip.md#top) [Missing](Nowhere.md)
[Site](https://example.com/x.md) [Top](#top) [[Lists/Packing List]] [Root](/Trip.md)
`[code](Lists/Packing%20List.md)` and ``[code](Trip.md)``

```md
[fenced](Lists/Packing%20List.md)
```
";

const PACKING: &str = "# Packing List

[Trip](../Trip.md#day-1) and [again](<../Trip.md>)
";

const OTHER: &str = "# Other

[Trip](Trip.md) [Missing](Nowhere.md)
~~~
[Trip](Trip.md)
~~~
";

#[test]
fn move_page_rewrites_its_links_and_links_to_it() {
    let workspace = TestWorkspace::new();
    workspace.write("Trip.md", TRIP);
    workspace.write("Lists/Packing List.md", PACKING);
    workspace.write("Other.md", OTHER);
    workspace.write("a/b/Readme.md", "# Readme\n");
    workspace.write("assets/beach day.png", "png");
    workspace.write("assets/ticket.pdf", "pdf");

    assert_eq!(move_page(&workspace, "Trip", "a/b"), "a/b/Trip");

    workspace.save_artifact("move_page_rewrites_its_links_and_links_to_it");
    assert_eq!(
        workspace.read("a/b/Trip.md"),
        "# Trip

![Beach](../../assets/beach%20day.png)
<img src=\"../../assets/beach%20day.png\" width=\"320\">
[Ticket](../../assets/ticket.pdf)
[Packing](../../Lists/Packing%20List.md#shoes \"Packing list\")
[Me](Trip.md#top) [Missing](Nowhere.md)
[Site](https://example.com/x.md) [Top](#top) [[Lists/Packing List]] [Root](/Trip.md)
`[code](Lists/Packing%20List.md)` and ``[code](Trip.md)``

```md
[fenced](Lists/Packing%20List.md)
```
"
    );
    assert_eq!(
        workspace.read("Lists/Packing List.md"),
        "# Packing List

[Trip](../a/b/Trip.md#day-1) and [again](../a/b/Trip.md)
"
    );
    assert_eq!(
        workspace.read("Other.md"),
        "# Other

[Trip](a/b/Trip.md) [Missing](Nowhere.md)
~~~
[Trip](Trip.md)
~~~
"
    );

    assert_eq!(move_page(&workspace, "a/b/Trip", ""), "Trip");

    assert_eq!(workspace.read("Trip.md"), TRIP);
    assert_eq!(
        workspace.read("Lists/Packing List.md"),
        "# Packing List

[Trip](../Trip.md#day-1) and [again](../Trip.md)
"
    );
    assert_eq!(workspace.read("Other.md"), OTHER);
}

#[test]
fn a_new_title_replaces_the_old_one_in_links_that_show_it() {
    let workspace = TestWorkspace::new();
    workspace.write("Index/Untitled-1.md", "");
    workspace.write(
        "Index.md",
        "# Index\n\n[Untitled-1](Index/Untitled-1.md)\n[see this](Index/Untitled-1.md)\n`[Untitled](Index/Untitled-1.md)`\n[Untitled](Other.md)\n\n| [Untitled](Index/Untitled-1.md#top) |\n| --- |\n",
    );
    let save = |id: &str, title: &str| {
        let content = format!("# {title}\n\n[{title}](#here)\n");
        tauri::async_runtime::block_on(crate::commands::pages::save_page(
            workspace.handle().clone(),
            id.to_string(),
            content,
            workspace.state(),
        ))
        .expect("save_page")
        .id
    };

    let id = save("Index/Untitled-1", "Colors \\[v2\\] | a?");
    assert_eq!(id, "Index/Colors -[v2-] - a-");
    assert_eq!(
        workspace.read("Index.md"),
        "# Index\n\n[Colors \\[v2\\] | a?](Index/Colors%20-[v2-]%20-%20a-.md)\n[see this](Index/Colors%20-[v2-]%20-%20a-.md)\n`[Untitled](Index/Untitled-1.md)`\n[Untitled](Other.md)\n\n| [Colors \\[v2\\] \\| a?](Index/Colors%20-[v2-]%20-%20a-.md#top) |\n| --- |\n"
    );

    let same_file = save(&id, "Colors \\[v2\\] | a:");
    assert_eq!(same_file, id);
    assert!(workspace
        .read("Index.md")
        .contains("[Colors \\[v2\\] | a:](Index/Colors%20-[v2-]%20-%20a-.md)"));
}

#[test]
fn links_follow_renamed_headings() {
    let workspace = TestWorkspace::new();
    let guide = "# Guide\n\n[Setup](#setup) [me](Guide.md#setup)\n";
    workspace.write("Docs/Guide.md", guide);
    workspace.write(
        "Docs/Near.md",
        "# Near\n\n[Setup](Guide.md#setup) [how to](<./Guide.md#setup>) [Setup](#setup)\n[second](Guide.md#setup-1) [Guide](Guide.md) [café](Guide.md#caf%C3%A9)\n`[Setup](Guide.md#setup)`\n",
    );
    workspace.write(
        "Far.md",
        "# Far\n\n| [Setup](Docs/Guide.md#setup \"tip\") |\n| --- |\n\n[Setup](Other.md#setup)\n",
    );
    let rename = |from: &str, to: &str, from_text: &str, to_text: &str| HeadingRename {
        from: from.to_string(),
        to: to.to_string(),
        from_text: from_text.to_string(),
        to_text: to_text.to_string(),
    };
    let rename_headings = |renamed: Vec<HeadingRename>, own_links: bool| {
        tauri::async_runtime::block_on(crate::commands::pages::rename_headings(
            workspace.handle().clone(),
            "Docs/Guide".to_string(),
            renamed,
            own_links,
            workspace.state(),
        ))
        .expect("rename_headings");
    };

    rename_headings(
        vec![
            rename("setup", "install--run", "Setup", "Install | *run*"),
            rename("setup-1", "setup", "Setup", "Setup"),
            rename("café", "bar", "café", "bar"),
        ],
        false,
    );

    workspace.save_artifact("links_follow_renamed_headings");
    assert_eq!(
        workspace.read("Docs/Near.md"),
        "# Near\n\n[Install | \\*run\\*](Guide.md#install--run) [how to](<./Guide.md#install--run>) [Setup](#setup)\n[second](Guide.md#setup) [Guide](Guide.md) [bar](Guide.md#bar)\n`[Setup](Guide.md#setup)`\n"
    );
    assert_eq!(
        workspace.read("Far.md"),
        "# Far\n\n| [Install \\| \\*run\\*](Docs/Guide.md#install--run \"tip\") |\n| --- |\n\n[Setup](Other.md#setup)\n"
    );
    assert_eq!(workspace.read("Docs/Guide.md"), guide);

    rename_headings(vec![rename("setup", "start", "Setup", "Start")], true);
    assert_eq!(
        workspace.read("Docs/Guide.md"),
        "# Guide\n\n[Start](#start) [me](Guide.md#start)\n"
    );
}

#[test]
fn save_page_title_rename_rewrites_links_to_the_page() {
    let workspace = TestWorkspace::new();
    workspace.write("a/Draft.md", "# Draft\n\n[Self](Draft.md)\n");
    workspace.write(
        "Index.md",
        "# Index\n\n[Draft](a/Draft.md#intro) [Kept](a/Draft.mdx)\n",
    );

    let saved = tauri::async_runtime::block_on(crate::commands::pages::save_page(
        workspace.handle().clone(),
        "a/Draft".to_string(),
        "# Final Plan\n\n[Self](Draft.md)\n".to_string(),
        workspace.state(),
    ))
    .expect("save_page");

    workspace.save_artifact("save_page_title_rename_rewrites_links_to_the_page");
    assert_eq!(saved.id, "a/Final Plan");
    assert_eq!(saved.content, "# Final Plan\n\n[Self](Final%20Plan.md)\n");
    assert_eq!(workspace.read("a/Final Plan.md"), saved.content);
    assert_eq!(
        workspace.read("Index.md"),
        "# Index\n\n[Final Plan](a/Final%20Plan.md#intro) [Kept](a/Draft.mdx)\n"
    );
    assert_eq!(workspace.tree(), ["Index.md", "a/Final Plan.md"]);
}

fn run<T>(future: impl std::future::Future<Output = Result<T, String>>) -> Result<T, String> {
    tauri::async_runtime::block_on(future)
}

fn pinned(workspace: &TestWorkspace) -> Vec<String> {
    crate::settings::load(workspace.root())
        .pinned_page_ids
        .unwrap_or_default()
}

#[test]
fn a_settings_change_refuses_to_write_over_a_file_it_cannot_read() {
    let workspace = TestWorkspace::new();
    for text in [
        r#"{"theme": {"mode": "dark"},"#,
        r#"{"theme": {"mode": "dark"}, "pinnedPageIds": "Home"}"#,
    ] {
        workspace.write(".aether/settings.json", text);
        let mut patch = serde_json::Map::new();
        patch.insert("interfaceZoom".to_string(), serde_json::json!(1.25));

        let patched = crate::settings::patch(workspace.root(), patch);
        let pinned = crate::settings::set_pinned(workspace.root(), "Home", true);

        for result in [patched, pinned] {
            let error = result.expect_err("refused");
            assert!(error.contains(".aether/settings.json"), "{error}");
        }
        assert_eq!(workspace.read(".aether/settings.json"), text);
    }
    assert_eq!(
        crate::settings::load(workspace.root()).pinned_page_ids,
        None
    );
}

#[test]
fn a_mistyped_appearance_setting_keeps_pins_readable_and_writable() {
    let workspace = TestWorkspace::new();
    let text =
        r#"{"pinnedPageIds": ["Home"], "interfaceZoom": "big", "textDirection": "vertical"}"#;
    workspace.write(".aether/settings.json", text);

    let loaded = crate::settings::load(workspace.root());
    let pinned = crate::settings::set_pinned(workspace.root(), "Plan", true).expect("pinned");

    assert_eq!(loaded.pinned_page_ids, Some(vec!["Home".to_string()]));
    assert_eq!(
        pinned.pinned_page_ids,
        Some(vec!["Home".to_string(), "Plan".to_string()])
    );
    let saved: serde_json::Value =
        serde_json::from_str(&workspace.read(".aether/settings.json")).expect("json");
    assert_eq!(saved["interfaceZoom"], "big");
    assert_eq!(saved["textDirection"], "vertical");
}

#[test]
fn a_damaged_private_pins_file_is_not_written_over() {
    let workspace = TestWorkspace::new();
    workspace.write("Secret.md", "# Secret\n");
    workspace.mark_private(&["Secret"]);
    workspace.write(".git/aether-pins.json", r#"["Secret/Old","#);

    let pinned = crate::settings::set_pinned(workspace.root(), "Secret", true);

    let error = pinned.expect_err("refused");
    assert!(error.contains(".git/aether-pins.json"), "{error}");
    assert_eq!(workspace.read(".git/aether-pins.json"), r#"["Secret/Old","#);
}

#[test]
fn create_page_under_a_parent_page_creates_its_sub_page_folder() {
    let workspace = TestWorkspace::new();
    workspace.write("a/Page.md", "# Page\n");

    let created = run(crate::commands::pages::create_page(
        Some("a/Page".to_string()),
        None,
        workspace.state(),
    ))
    .expect("create_page");

    workspace.save_artifact("create_page_under_a_parent_page_creates_its_sub_page_folder");
    assert_eq!(created.id, "a/Page/Untitled");
    assert_eq!(
        workspace.tree(),
        [".aether/created.tsv", "a/Page.md", "a/Page/Untitled.md"]
    );
    assert_eq!(workspace.read("a/Page/Untitled.md"), "");
}

#[test]
fn create_page_writes_a_title_only_for_a_custom_name_template() {
    let workspace = TestWorkspace::new();
    run(crate::commands::pages::create_page(
        None,
        None,
        workspace.state(),
    ))
    .expect("create_page");
    workspace
        .state()
        .settings
        .write()
        .expect("settings")
        .default_page_name = Some("Meeting".to_string());
    let named = run(crate::commands::pages::create_page(
        None,
        None,
        workspace.state(),
    ))
    .expect("create_page");

    workspace.save_artifact("create_page_writes_a_title_only_for_a_custom_name_template");
    assert_eq!(workspace.read("Untitled.md"), "");
    assert_eq!(named.id, "Meeting");
    assert_eq!(workspace.read("Meeting.md"), "# Meeting\n");
}

#[test]
fn renaming_a_page_through_its_title_moves_its_sub_pages() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n\n[Child](Page/Child.md)\n");
    workspace.write(
        "Page/Child.md",
        "# Child\n\n[Up](../Page.md) [Deep](Deep/Leaf.md)\n",
    );
    workspace.write("Page/Deep/Leaf.md", "# Leaf\n\n[Top](../../Page.md)\n");
    workspace.write(
        "Index.md",
        "# Index\n\n[Page](Page.md) [Leaf](Page/Deep/Leaf.md)\n",
    );
    workspace.pin(&["Page", "Page/Deep/Leaf", "Index"]);

    let saved = run(crate::commands::pages::save_page(
        workspace.handle().clone(),
        "Page".to_string(),
        "# New Name\n\n[Child](Page/Child.md)\n".to_string(),
        workspace.state(),
    ))
    .expect("save_page");

    workspace.save_artifact("renaming_a_page_through_its_title_moves_its_sub_pages");
    assert_eq!(saved.id, "New Name");
    assert_eq!(
        saved.content,
        "# New Name\n\n[Child](New%20Name/Child.md)\n"
    );
    assert_eq!(
        workspace.tree(),
        [
            ".aether/settings.json",
            "Index.md",
            "New Name.md",
            "New Name/Child.md",
            "New Name/Deep/Leaf.md"
        ]
    );
    assert_eq!(
        workspace.read("New Name/Child.md"),
        "# Child\n\n[Up](../New%20Name.md) [Deep](Deep/Leaf.md)\n"
    );
    assert_eq!(
        workspace.read("New Name/Deep/Leaf.md"),
        "# Leaf\n\n[Top](../../New%20Name.md)\n"
    );
    assert_eq!(
        workspace.read("Index.md"),
        "# Index\n\n[New Name](New%20Name.md) [Leaf](New%20Name/Deep/Leaf.md)\n"
    );
    assert_eq!(
        pinned(&workspace),
        ["New Name", "New Name/Deep/Leaf", "Index"]
    );
}

#[test]
fn renaming_a_page_skips_titles_whose_folder_is_taken() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n");
    workspace.write("Page/Child.md", "# Child\n");
    workspace.write("Taken/Other.md", "# Other\n");

    let saved = run(crate::commands::pages::save_page(
        workspace.handle().clone(),
        "Page".to_string(),
        "# Taken\n".to_string(),
        workspace.state(),
    ))
    .expect("save_page");

    assert_eq!(saved.id, "Taken-1");
    assert_eq!(
        workspace.tree(),
        ["Taken-1.md", "Taken-1/Child.md", "Taken/Other.md"]
    );
}

#[test]
fn renaming_a_page_skips_titles_that_are_reserved_folders() {
    let workspace = TestWorkspace::new();
    workspace.write("Folder/Page.md", "# Page\n");
    workspace.write("Folder/Page/Child.md", "# Child\n");

    let saved = save(&workspace, "Folder/Page", "# Assets\n").expect("save_page");

    assert_eq!(saved.id, "Folder/Assets-1");
    assert_eq!(
        workspace.tree(),
        ["Folder/Assets-1.md", "Folder/Assets-1/Child.md"]
    );

    let saved = save(&workspace, "Folder/Assets-1", "# build\n").expect("save_page");
    assert_eq!(saved.id, "Folder/build-1");
}

#[test]
fn new_sub_pages_of_a_page_named_like_a_hidden_folder_are_refused() {
    let workspace = TestWorkspace::new();
    workspace.write("Folder/build.md", "# build\n");

    let created = run(crate::commands::pages::create_page(
        Some("Folder/build".to_string()),
        None,
        workspace.state(),
    ));

    assert!(created.is_err(), "{:?}", created.map(|page| page.id));
    assert_eq!(workspace.tree(), ["Folder/build.md"]);
}

#[test]
fn a_page_named_like_a_reserved_folder_can_still_move() {
    let workspace = TestWorkspace::new();
    workspace.write("Assets.md", "# Assets\n");
    workspace.write("Folder/Other.md", "# Other\n");

    assert_eq!(move_page(&workspace, "Assets", "Folder"), "Folder/Assets");
}

#[test]
fn deleting_a_page_deletes_its_sub_pages() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n");
    workspace.write("Page/A.md", "# A\n");
    workspace.write("Page/B.md", "# B\n");
    workspace.write("Page/B/C.md", "# C\n");
    workspace.write("Page/spec.pdf", "pdf");
    workspace.write("Page 2.md", "# Page 2\n");
    workspace.write("Pages/Kept.md", "# Kept\n");

    run(crate::commands::pages::delete_page(
        "Page".to_string(),
        workspace.state(),
    ))
    .expect("delete_page");

    workspace.save_artifact("deleting_a_page_deletes_its_sub_pages");
    assert_eq!(workspace.tree(), ["Page 2.md", "Pages/Kept.md"]);
    assert!(!workspace.root().join("Page").exists());
}

fn delete_page(workspace: &TestWorkspace, id: &str) -> String {
    run(crate::commands::pages::delete_page(
        id.to_string(),
        workspace.state(),
    ))
    .expect("delete_page")
    .expect("archive key")
}

fn restore_page(workspace: &TestWorkspace, key: &str) -> Result<String, String> {
    run(crate::commands::pages::restore_archived_page(
        key.to_string(),
        workspace.state(),
    ))
}

fn archived(workspace: &TestWorkspace) -> Vec<crate::pages::archive::ArchivedPage> {
    run(crate::commands::pages::list_archived_pages(
        workspace.state(),
    ))
    .expect("list_archived_pages")
}

fn archived_titles(workspace: &TestWorkspace) -> Vec<String> {
    archived(workspace).into_iter().map(|p| p.title).collect()
}

fn age_archived(workspace: &TestWorkspace, key: &str, days: i64) {
    let record = format!(".aether/archive/{key}/entry.json");
    let mut entry: serde_json::Value =
        serde_json::from_str(&workspace.read(&record)).expect("entry json");
    entry["archived"] = (crate::created::now() - days * 86_400).into();
    workspace.write(&record, &entry.to_string());
}

#[test]
fn restoring_an_archived_page_brings_back_everything_under_it() {
    let workspace = TestWorkspace::new();
    let root = workspace.root();
    workspace.write("Home.md", "# Home\n");
    workspace.write("Page.md", "# Page\n\nneedle\n");
    workspace.write("Page/A.md", "# A\n");
    workspace.write("Page/Bare/C.md", "# C\n");
    workspace.write_bytes("Page/spec.pdf", b"\xff\x00pdf");
    std::fs::create_dir(root.join("Page/Empty")).expect("create empty folder");
    std::fs::File::options()
        .write(true)
        .open(root.join("Page/A.md"))
        .and_then(|f| f.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(5000)))
        .expect("set mtime");
    crate::settings::update(root, |s| {
        s.pinned_page_ids = Some(["Page/A", "Home", "Page"].map(String::from).to_vec());
        s.pinned_at = Some([("Page/A".to_string(), 7), ("Home".to_string(), 8)].into());
        s.page_order = Some([("Page".to_string(), 0), ("Home".to_string(), 1)].into());
    })
    .expect("settings");
    for (id, secs) in [("Home", 10), ("Page", 20), ("Page/A", 30)] {
        crate::created::record(root, id, secs).expect("record");
    }
    index_workspace(&workspace);
    let before = (
        workspace.tree(),
        serde_json::to_value(crate::settings::load(root)).expect("settings json"),
        crate::created::load(root),
    );

    let key = delete_page(&workspace, "Page");
    assert!(!root.join("Page.md").exists() && !root.join("Page").exists());
    let listed = archived(&workspace);
    assert_eq!(
        (listed[0].title.as_str(), listed[0].sub_pages, listed.len()),
        ("Page", 2, 1)
    );
    assert!(search(&workspace, "needle").is_empty());
    let restored = restore_page(&workspace, &key).expect("restore");

    workspace.save_artifact("restoring_an_archived_page_brings_back_everything_under_it");
    assert_eq!(restored, "Page");
    assert_eq!(
        before,
        (
            workspace.tree(),
            serde_json::to_value(crate::settings::load(root)).expect("settings json"),
            crate::created::load(root),
        )
    );
    assert_eq!(workspace.read("Page.md"), "# Page\n\nneedle\n");
    assert_eq!(
        std::fs::read(root.join("Page/spec.pdf")).expect("read pdf"),
        b"\xff\x00pdf"
    );
    assert!(root.join("Page/Empty").is_dir());
    assert_eq!(mtime(&workspace, "Page/A.md"), 5000);
    assert_eq!(search(&workspace, "needle"), ["Page"]);
    assert!(archived(&workspace).is_empty());
    assert_eq!(
        restore_page(&workspace, &key),
        Err("This page is no longer in the archive.".to_string())
    );
}

#[test]
fn an_archived_page_follows_its_renamed_parent_and_survives_a_restart() {
    let workspace = TestWorkspace::new();
    workspace.write("Parent.md", "# Parent\n");
    workspace.write("Parent/One.md", "# One\n\n[Parent](../Parent.md)\n");
    workspace.write("Parent/One/Deep.md", "# Deep\n");
    workspace.pin(&["Parent/One/Deep"]);

    let key = delete_page(&workspace, "Parent/One");
    run(crate::commands::pages::save_page(
        workspace.handle().clone(),
        "Parent".to_string(),
        "# Renamed\n".to_string(),
        workspace.state(),
    ))
    .expect("rename the parent");
    let restored = crate::pages::archive::restore(workspace.root(), &[], &key)
        .map(|restored| restored.id)
        .map_err(String::from);

    workspace.save_artifact("an_archived_page_follows_its_renamed_parent_and_survives_a_restart");
    assert_eq!(restored, Ok("Renamed/One".to_string()));
    assert_eq!(
        workspace.read("Renamed/One.md"),
        "# One\n\n[Parent](../Renamed.md)\n"
    );
    assert_eq!(workspace.read("Renamed/One/Deep.md"), "# Deep\n");
    assert_eq!(
        crate::settings::load(workspace.root()).pinned_page_ids,
        Some(vec!["Renamed/One/Deep".to_string()])
    );
}

#[test]
fn a_page_whose_parent_is_also_archived_comes_back_at_the_top_level() {
    let workspace = TestWorkspace::new();
    workspace.write("Parent.md", "# Parent\n");
    workspace.write("Parent/Child.md", "# Child\n");
    let child = delete_page(&workspace, "Parent/Child");
    let parent = delete_page(&workspace, "Parent");

    assert_eq!(restore_page(&workspace, &child), Ok("Child".to_string()));
    assert_eq!(restore_page(&workspace, &parent), Ok("Parent".to_string()));
}

#[test]
fn an_archived_page_comes_back_beside_a_new_page_that_took_its_name() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n\nold\n");
    workspace.write("Page/Sub.md", "# Sub\n");
    let key = delete_page(&workspace, "Page");
    workspace.write("Page.md", "# Page\n\nnew\n");

    let restored = restore_page(&workspace, &key).expect("restore");

    workspace.save_artifact("an_archived_page_comes_back_beside_a_new_page_that_took_its_name");
    assert_eq!(restored, "Page-1");
    assert_eq!(workspace.read("Page.md"), "# Page\n\nnew\n");
    assert_eq!(workspace.read("Page-1.md"), "# Page\n\nold\n");
    assert_eq!(workspace.tree(), ["Page-1.md", "Page-1/Sub.md", "Page.md"]);
}

#[test]
fn links_in_an_archived_page_still_work_when_it_comes_back_somewhere_else() {
    let workspace = TestWorkspace::new();
    workspace.write("Home.md", "# Home\n\n[Page](Page.md)\n");
    workspace.write("Page.md", "# Page\n\n[Sub](Page/Sub.md)\n");
    workspace.write("Page/Sub.md", "# Sub\n\n[Page](../Page.md)\n");
    workspace.write("Parent.md", "# Parent\n");
    workspace.write("Parent/Child.md", "# Child\n\n![](../assets/a.png)\n");
    workspace.write_bytes("assets/a.png", b"png");
    let page = delete_page(&workspace, "Page");
    let child = delete_page(&workspace, "Parent/Child");
    delete_page(&workspace, "Parent");
    workspace.write("Page.md", "# Page\n");

    let restored = [page, child].map(|key| restore_page(&workspace, &key).expect("restore"));

    workspace
        .save_artifact("links_in_an_archived_page_still_work_when_it_comes_back_somewhere_else");
    assert_eq!(restored, ["Page-1", "Child"]);
    assert_eq!(
        workspace.read("Page-1.md"),
        "# Page\n\n[Sub](Page-1/Sub.md)\n"
    );
    assert_eq!(
        workspace.read("Page-1/Sub.md"),
        "# Sub\n\n[Page](../Page-1.md)\n"
    );
    assert_eq!(workspace.read("Child.md"), "# Child\n\n![](assets/a.png)\n");
    assert_eq!(workspace.read("Home.md"), "# Home\n\n[Page](Page.md)\n");
}

#[test]
fn cleaning_the_archive_removes_only_pages_older_than_the_chosen_days() {
    let workspace = TestWorkspace::new();
    for name in ["Old", "Recent", "Today"] {
        workspace.write(&format!("{name}.md"), &format!("# {name}\n"));
    }
    for (name, days) in [("Old", 7), ("Recent", 6), ("Today", 0)] {
        let key = delete_page(&workspace, name);
        age_archived(&workspace, &key, days);
    }
    let clean = |days| {
        run(crate::commands::pages::clean_archive(
            days,
            workspace.state(),
        ))
    };

    workspace.write(".aether/settings.json", "{ damaged");
    assert!(clean(7).is_err());
    assert_eq!(archived_titles(&workspace), ["Today", "Recent", "Old"]);

    workspace.write(".aether/settings.json", "{}");
    clean(7).expect("clean");
    assert_eq!(archived_titles(&workspace), ["Today", "Recent"]);

    let today = archived(&workspace)[0].key.clone();
    run(crate::commands::pages::delete_archived_pages(
        vec![today],
        workspace.state(),
    ))
    .expect("delete forever");
    assert_eq!(archived_titles(&workspace), ["Recent"]);
}

#[test]
fn archived_pages_stay_out_of_the_page_list_exports_and_a_later_git_repo() {
    let workspace = TestWorkspace::new();
    workspace.write("Keep.md", "# Keep\n");
    workspace.write("Gone.md", "# Gone\n\narchived-text-5150\n");
    let key = delete_page(&workspace, "Gone");

    let git = |args: &[&str]| {
        let out = std::process::Command::new("git")
            .args(args)
            .current_dir(workspace.root())
            .output()
            .expect("git");
        String::from_utf8_lossy(&out.stdout).into_owned()
    };
    git(&["init"]);
    git(&["add", "-A"]);

    assert_eq!(git(&["ls-files"]), "Keep.md\n");
    let ids: Vec<String> = crate::pages::list(workspace.root(), &[])
        .into_iter()
        .map(|page| page.id)
        .collect();
    assert_eq!(ids, ["Keep"]);
    let (_out, zip) = export_workspace(&workspace);
    let exported = TestWorkspace::new();
    import(&exported, &zip).expect("import_zip");
    assert!(exported.root().join("Keep.md").exists());
    assert!(!exported.root().join(".aether/archive").exists());
    assert_eq!(restore_page(&workspace, &key), Ok("Gone".to_string()));
}

fn mtime(workspace: &TestWorkspace, rel: &str) -> i64 {
    std::fs::metadata(workspace.root().join(rel))
        .and_then(|m| m.modified())
        .expect("mtime")
        .duration_since(std::time::UNIX_EPOCH)
        .expect("after the epoch")
        .as_secs() as i64
}

#[test]
fn list_pages_holds_each_bare_folder_as_a_page() {
    let workspace = TestWorkspace::new();
    workspace.write("Work/a.md", "# a\n");
    workspace.write("Work/Deep/b.md", "# b\n");
    workspace.write("Page.md", "# Page\n");
    workspace.write("Page/c.md", "# c\n");
    workspace.write("assets/x.png", "png");
    workspace.write("node_modules/pkg/readme.md", "# readme\n");
    std::fs::create_dir(workspace.root().join(".vscode")).expect("create dot folder");
    std::fs::create_dir(workspace.root().join("Empty")).expect("create empty folder");

    let listed = run(crate::commands::pages::list_pages(
        workspace.handle().clone(),
        workspace.state(),
    ))
    .expect("list_pages");

    let mut ids: Vec<&str> = listed.iter().map(|n| n.id.as_str()).collect();
    ids.sort();
    assert_eq!(
        ids,
        [
            "Empty",
            "Page",
            "Page/c",
            "Work",
            "Work/Deep",
            "Work/Deep/b",
            "Work/a"
        ]
    );
    let work = listed.iter().find(|n| n.id == "Work").expect("Work listed");
    assert_eq!((work.title.as_str(), work.preview.as_str()), ("Work", ""));
    assert_eq!(work.modified, mtime(&workspace, "Work"));
    let deep = listed
        .iter()
        .find(|n| n.id == "Work/Deep")
        .expect("Work/Deep listed");
    assert_eq!(deep.title, "Deep");
}

#[test]
fn reading_a_bare_page_gives_its_title_and_writes_nothing() {
    let workspace = TestWorkspace::new();
    workspace.write("A/Work/a.md", "# a\n");

    let page = run(crate::commands::pages::read_page(
        "A/Work".to_string(),
        workspace.state(),
    ))
    .expect("read_page");
    let info = run(crate::commands::pages::get_page_info(
        "A/Work".to_string(),
        workspace.state(),
    ));

    assert_eq!((page.id.as_str(), page.title.as_str()), ("A/Work", "Work"));
    assert_eq!(page.content, "# Work\n");
    assert_eq!(page.modified, mtime(&workspace, "A/Work"));
    assert!(info.is_ok(), "{info:?}");
    assert_eq!(workspace.tree(), ["A/Work/a.md"]);
    assert!(run(crate::commands::pages::read_page(
        "A/Nothing".to_string(),
        workspace.state()
    ))
    .is_err());
}

#[test]
fn a_page_path_is_its_file_or_a_bare_pages_folder() {
    let workspace = TestWorkspace::new();
    workspace.write("Projects.md", "# Projects\n");
    workspace.write("Trips/Rome.md", "# Rome\n");
    let path = |id: &str| {
        run(crate::commands::pages::page_path(
            id.to_string(),
            workspace.state(),
        ))
    };

    assert_eq!(
        path("Projects").expect("page_path"),
        workspace.root().join("Projects.md").to_string_lossy()
    );
    assert_eq!(
        path("Trips").expect("page_path"),
        workspace.root().join("Trips").to_string_lossy()
    );
    assert!(path("Nothing").is_err());
}

#[test]
fn saving_a_bare_page_creates_its_file_and_a_new_title_moves_its_folder() {
    let workspace = TestWorkspace::new();
    workspace.write("Work/a.md", "# a\n\n[Up](../Work.md)\n");
    workspace.write("Index.md", "# Index\n\n[a](Work/a.md)\n");

    let saved = save(&workspace, "Work", "# Work\n\nHello\n").expect("save_page");
    assert_eq!(saved.id, "Work");
    assert_eq!(workspace.read("Work.md"), "# Work\n\nHello\n");

    std::fs::remove_file(workspace.root().join("Work.md")).expect("make Work bare again");
    let renamed = save(&workspace, "Work", "# Job\n").expect("save_page");

    workspace.save_artifact("saving_a_bare_page_creates_its_file_and_a_new_title_moves_its_folder");
    assert_eq!(renamed.id, "Job");
    assert_eq!(workspace.tree(), ["Index.md", "Job.md", "Job/a.md"]);
    assert_eq!(workspace.read("Job/a.md"), "# a\n\n[Up](../Job.md)\n");
    assert_eq!(workspace.read("Index.md"), "# Index\n\n[a](Job/a.md)\n");
}

#[test]
fn deleting_a_bare_page_deletes_its_folder() {
    let workspace = TestWorkspace::new();
    workspace.write("Work/a.md", "# a\n");
    workspace.write("Work/Deep/b.md", "# b\n");
    workspace.write("Work/spec.pdf", "pdf");
    workspace.write("Works.md", "# Works\n");

    assert_eq!(delete_counts(&workspace, "Work"), (2, 1));
    delete(&workspace, "Work");

    assert_eq!(workspace.tree(), ["Works.md"]);
    assert!(!workspace.root().join("Work").exists());
}

#[test]
fn deleting_a_bare_page_keeps_a_page_whose_name_differs_only_in_case() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n");
    workspace.write("page/a.md", "# a\n");

    delete(&workspace, "page");

    assert_eq!(workspace.tree(), ["Page.md"]);
}

#[test]
fn moving_a_bare_page_moves_its_folder() {
    let workspace = TestWorkspace::new();
    workspace.write("Work/a.md", "# a\n");
    workspace.write("Archive.md", "# Archive\n");
    workspace.write("Index.md", "# Index\n\n[a](Work/a.md)\n");

    assert_eq!(move_page(&workspace, "Work", "Archive"), "Archive/Work");

    workspace.save_artifact("moving_a_bare_page_moves_its_folder");
    assert_eq!(
        workspace.tree(),
        [
            "Archive.md",
            "Archive/Work.md",
            "Archive/Work/a.md",
            "Index.md"
        ]
    );
    assert_eq!(workspace.read("Archive/Work.md"), "# Work\n");
    assert_eq!(
        workspace.read("Index.md"),
        "# Index\n\n[a](Archive/Work/a.md)\n"
    );
}

#[test]
fn deleting_the_last_sub_page_makes_the_parent_a_leaf_page() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n");
    workspace.write("Page/A.md", "# A\n");
    workspace.write("Page/B.md", "# B\n");
    std::fs::create_dir(workspace.root().join("Empty")).expect("create plain folder");
    workspace.write("Empty/Last.md", "# Last\n");

    run(crate::commands::pages::delete_page(
        "Page/A".to_string(),
        workspace.state(),
    ))
    .expect("delete A");
    assert!(workspace.root().join("Page").is_dir());
    run(crate::commands::pages::delete_page(
        "Page/B".to_string(),
        workspace.state(),
    ))
    .expect("delete B");
    run(crate::commands::pages::delete_page(
        "Empty/Last".to_string(),
        workspace.state(),
    ))
    .expect("delete Last");

    assert!(!workspace.root().join("Page").exists());
    assert!(
        workspace.root().join("Empty").is_dir(),
        "plain folders stay"
    );
    assert_eq!(workspace.tree(), ["Page.md"]);
}

#[test]
fn moving_a_page_moves_its_sub_pages() {
    let workspace = TestWorkspace::new();
    workspace.write(
        "Page.md",
        "# Page\n\n[Child](Page/Child.md) ![](assets/x.png)\n",
    );
    workspace.write(
        "Page/Child.md",
        "# Child\n\n[Up](../Page.md) ![](../assets/x.png)\n",
    );
    workspace.write(
        "Index.md",
        "# Index\n\n[Page](Page.md) [Child](Page/Child.md)\n",
    );
    workspace.write("Archive/Old.md", "# Old\n");
    workspace.write("assets/x.png", "png");
    workspace.pin(&["Page/Child"]);

    assert_eq!(move_page(&workspace, "Page", "Archive"), "Archive/Page");

    workspace.save_artifact("moving_a_page_moves_its_sub_pages");
    assert_eq!(
        workspace.tree(),
        [
            ".aether/settings.json",
            "Archive/Old.md",
            "Archive/Page.md",
            "Archive/Page/Child.md",
            "Index.md",
            "assets/x.png"
        ]
    );
    assert_eq!(
        workspace.read("Archive/Page.md"),
        "# Page\n\n[Child](Page/Child.md) ![](../assets/x.png)\n"
    );
    assert_eq!(
        workspace.read("Archive/Page/Child.md"),
        "# Child\n\n[Up](../Page.md) ![](../../assets/x.png)\n"
    );
    assert_eq!(
        workspace.read("Index.md"),
        "# Index\n\n[Page](Archive/Page.md) [Child](Archive/Page/Child.md)\n"
    );
    assert_eq!(pinned(&workspace), ["Archive/Page/Child"]);
}

#[test]
fn moving_a_page_into_another_makes_it_a_sub_page_and_moving_it_out_undoes_that() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n");
    workspace.write("Loose.md", "# Loose\n");

    assert_eq!(move_page(&workspace, "Loose", "Page"), "Page/Loose");
    assert_eq!(workspace.tree(), ["Page.md", "Page/Loose.md"]);

    assert_eq!(move_page(&workspace, "Page/Loose", ""), "Loose");
    assert!(!workspace.root().join("Page").exists());
    assert_eq!(workspace.tree(), ["Loose.md", "Page.md"]);
}

#[test]
fn a_page_cannot_move_into_its_own_sub_pages() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n");
    workspace.write("Page/Child.md", "# Child\n");

    for target in ["Page", "Page/Child"] {
        let moved = run(crate::commands::pages::move_page(
            workspace.handle().clone(),
            "Page".to_string(),
            target.to_string(),
            workspace.state(),
        ));
        assert!(moved.is_err(), "{target}: {moved:?}");
    }
    assert_eq!(workspace.tree(), ["Page.md", "Page/Child.md"]);
}

fn search(workspace: &TestWorkspace, query: &str) -> Vec<String> {
    let state = workspace.state();
    let guard = state.search_index.read().expect("search index read lock");
    let index = guard.as_ref().expect("search index");
    let mut ids: Vec<String> = index
        .search(query, 10)
        .expect("search")
        .into_iter()
        .map(|r| r.id)
        .collect();
    ids.sort();
    ids
}

#[test]
fn search_index_follows_page_renames_and_deletes() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n\nzebra\n");
    workspace.write("Page/Child.md", "# Child\n\nzebra\n");
    index_workspace(&workspace);
    assert_eq!(search(&workspace, "zebra"), ["Page", "Page/Child"]);

    run(crate::commands::pages::save_page(
        workspace.handle().clone(),
        "Page".to_string(),
        "# New\n\nzebra\n".to_string(),
        workspace.state(),
    ))
    .expect("save_page");
    assert_eq!(search(&workspace, "zebra"), ["New", "New/Child"]);

    move_page(&workspace, "New", "Archive");
    assert_eq!(
        search(&workspace, "zebra"),
        ["Archive/New", "Archive/New/Child"]
    );

    run(crate::commands::pages::delete_page(
        "Archive/New".to_string(),
        workspace.state(),
    ))
    .expect("delete_page");
    assert!(search(&workspace, "zebra").is_empty());
}

fn index_workspace(workspace: &TestWorkspace) {
    let state = workspace.state();
    crate::search::open(&state.search_index, workspace.root(), &[]).expect("index");
}

fn search_pages(workspace: &TestWorkspace, query: &str) -> Vec<crate::search::SearchResult> {
    run(crate::commands::pages::search_pages(
        query.to_string(),
        workspace.state(),
    ))
    .expect("search_pages")
}

#[test]
fn search_shows_the_title_the_page_list_shows_after_a_save() {
    let workspace = TestWorkspace::new();
    workspace.write("Draft.md", "# Draft\n");
    index_workspace(&workspace);
    let saved = run(crate::commands::pages::save_page(
        workspace.handle().clone(),
        "Draft".to_string(),
        "# 1. 2. Plan\n\nquarterly budget\n".to_string(),
        workspace.state(),
    ))
    .expect("save_page");

    let titles: Vec<String> = search_pages(&workspace, "quarterly")
        .into_iter()
        .map(|r| r.title)
        .collect();
    assert_eq!(titles, [saved.title]);
}

#[test]
fn search_matches_typed_words_in_order_with_a_partial_last_word() {
    let workspace = TestWorkspace::new();
    workspace.write("Standup.md", "# Standup\n\nThe meeting notes are here.\n");
    workspace.write("Agenda.md", "# Agenda\n\nA meeting about the roadmap.\n");
    index_workspace(&workspace);

    assert_eq!(search(&workspace, "meeting no"), ["Standup"]);
    assert_eq!(search(&workspace, "meet"), ["Agenda", "Standup"]);
}

#[test]
fn search_does_not_match_words_out_of_order() {
    let workspace = TestWorkspace::new();
    workspace.write("Standup.md", "# Standup\n\nThe meeting notes are here.\n");
    index_workspace(&workspace);

    assert!(search(&workspace, "notes meeting").is_empty());
    assert!(search_pages(&workspace, "notes meeting").is_empty());
}

#[test]
fn search_ranks_title_matches_above_body_matches() {
    let workspace = TestWorkspace::new();
    workspace.write(
        "Meeting Notes.md",
        &format!(
            "# Meeting Notes\n\n{}\n",
            "A long body about other things. ".repeat(20)
        ),
    );
    workspace.write(
        "Weekly.md",
        "# Weekly\n\nmeeting notes, meeting notes, meeting notes\n",
    );
    for i in 0..20 {
        workspace.write(
            &format!("Other {i}.md"),
            &format!("# Other {i}\n\nunrelated text\n"),
        );
    }
    index_workspace(&workspace);

    let results = search_pages(&workspace, "meeting notes");
    crate::test_support::save_text_artifact(
        "search_ranks_title_matches_above_body_matches",
        &format!("{results:#?}"),
    );
    let ids: Vec<&str> = results.iter().map(|r| r.id.as_str()).collect();
    assert_eq!(ids, ["Meeting Notes", "Weekly"]);
}

#[test]
fn search_preview_is_a_snippet_around_the_match() {
    let workspace = TestWorkspace::new();
    workspace.write(
        "Log.md",
        &format!(
            "# Log\n\n{}\n\nWe wrote meeting notes today.\n",
            "Filler sentence about the garden. ".repeat(10)
        ),
    );
    index_workspace(&workspace);

    let prefix = search_pages(&workspace, "meet");
    crate::test_support::save_text_artifact(
        "search_preview_is_a_snippet_around_the_match",
        &format!("{prefix:#?}"),
    );
    assert!(
        prefix[0].preview.contains("meeting"),
        "{:?}",
        prefix[0].preview
    );
}

#[test]
fn search_preview_is_the_line_holding_the_phrase() {
    let workspace = TestWorkspace::new();
    workspace.write(
        "Log.md",
        &format!(
            "# Log\n\n{}\n\n{}\n\nWe wrote meeting notes today.\n",
            "meeting tomorrow, ".repeat(10),
            "Filler sentence about the garden. ".repeat(8)
        ),
    );
    index_workspace(&workspace);

    let results = search_pages(&workspace, "meeting no");
    crate::test_support::save_text_artifact(
        "search_preview_is_the_line_holding_the_phrase",
        &format!("{results:#?}"),
    );
    assert!(
        results[0].preview.contains("meeting notes"),
        "{:?}",
        results[0].preview
    );
}

#[test]
fn search_preview_shows_non_breaking_spaces_as_spaces() {
    let workspace = TestWorkspace::new();
    workspace.write("Log.md", "# Log\n\nLunch&nbsp;meeting\u{00A0}notes\n");
    index_workspace(&workspace);

    let results = search_pages(&workspace, "meeting");
    crate::test_support::save_text_artifact(
        "search_preview_shows_non_breaking_spaces_as_spaces",
        &format!("{results:#?}"),
    );
    assert_eq!(results[0].preview, "Lunch meeting notes");
}

#[test]
fn search_expands_a_partial_word_past_fifty_completions() {
    let workspace = TestWorkspace::new();
    let words: Vec<String> = ('a'..='c')
        .flat_map(|a| ('a'..='z').map(move |b| format!("no{a}{b}")))
        .collect();
    workspace.write(
        "Standup.md",
        &format!(
            "# Standup\n\nThe meeting notes are here.\n\n{}\n",
            words.join(" ")
        ),
    );
    index_workspace(&workspace);

    assert_eq!(search(&workspace, "meeting no"), ["Standup"]);
}

#[test]
fn search_falls_back_to_substring_matching_when_the_index_finds_nothing() {
    let workspace = TestWorkspace::new();
    workspace.write(
        "Standup.md",
        "# Standup\n\nFirst paragraph.\n\nThe meeting notes are here.\n",
    );
    index_workspace(&workspace);

    assert!(search(&workspace, "eting no").is_empty());
    let results = search_pages(&workspace, "eting no");
    let ids: Vec<&str> = results.iter().map(|r| r.id.as_str()).collect();
    assert_eq!(ids, ["Standup"]);
    assert_eq!(results[0].preview, "The meeting notes are here.");
}

const PLAN: &str = "# Plan

<img src=\"../../assets/chart.png\" width=\"320\">

[spec v2.pdf](../../assets/spec%20v2.pdf)

Back [home](../../Home.md), see [Sub](Plan/Sub.md).

`![](../../assets/unused.png)`
";

const SUB: &str = "# Sub

![](../../../assets/sub.png)

Up to [Plan](../Plan.md)
";

fn sample_workspace() -> TestWorkspace {
    let workspace = TestWorkspace::new();
    workspace.write(
        "Home.md",
        "# Home\n\n[Plan](Work/Projects/Plan.md) and ![logo](assets/logo.png)\n",
    );
    workspace.write("Work/Projects/Plan.md", PLAN);
    workspace.write("Work/Projects/Plan/Sub.md", SUB);
    std::fs::create_dir_all(workspace.root().join("Work/Projects/Empty")).expect("empty folder");
    workspace.write_bytes("assets/logo.png", b"\x89PNG\r\n\x1a\n\xff\x00logo");
    workspace.write_bytes("assets/chart.png", b"\x89PNG chart");
    workspace.write_bytes("assets/spec v2.pdf", b"%PDF-1.7 spec");
    workspace.write_bytes("assets/sub.png", b"\x89PNG sub");
    workspace.write_bytes("assets/unused.png", b"\x89PNG unused");
    workspace.write(".aether/settings.json", "{}");
    workspace.write(".git/HEAD", "ref: refs/heads/main\n");
    workspace.write("node_modules/pkg/README.md", "# Package\n");
    workspace.write("Work/notes.txt", "not a note");
    workspace
}

fn export_workspace(workspace: &TestWorkspace) -> (tempfile::TempDir, std::path::PathBuf) {
    let out = tempfile::TempDir::new().expect("output dir");
    let dest = out.path().join("export.zip");
    run(crate::commands::transfer::export_workspace_zip(
        dest.to_string_lossy().into_owned(),
        false,
        workspace.state(),
    ))
    .expect("export_workspace_zip");
    (out, dest)
}

fn import(workspace: &TestWorkspace, zip: &std::path::Path) -> Result<usize, String> {
    run(crate::commands::transfer::import_zip(
        zip.to_string_lossy().into_owned(),
        workspace.state(),
    ))
}

fn bytes(workspace: &TestWorkspace, rel: &str) -> Vec<u8> {
    std::fs::read(workspace.root().join(rel)).expect("read file")
}

fn zip_entries(path: &std::path::Path) -> Vec<(String, Vec<u8>)> {
    use std::io::Read;
    let mut archive =
        zip::ZipArchive::new(std::fs::File::open(path).expect("open zip")).expect("read zip");
    let mut entries: Vec<(String, Vec<u8>)> = (0..archive.len())
        .map(|i| {
            let mut file = archive.by_index(i).expect("zip entry");
            let mut content = Vec::new();
            file.read_to_end(&mut content).expect("read entry");
            (file.name().expect("entry name").into_owned(), content)
        })
        .collect();
    entries.sort();
    entries
}

#[test]
fn workspace_zip_imports_into_an_empty_folder_as_the_same_tree() {
    let workspace = sample_workspace();
    let (_out, zip) = export_workspace(&workspace);
    let fresh = TestWorkspace::new();

    let imported = import(&fresh, &zip).expect("import_zip");

    fresh.save_artifact("workspace_zip_imports_into_an_empty_folder_as_the_same_tree");
    let exported = [
        "Home.md",
        "Work/Projects/Plan.md",
        "Work/Projects/Plan/Sub.md",
        "assets/chart.png",
        "assets/logo.png",
        "assets/spec v2.pdf",
        "assets/sub.png",
        "assets/unused.png",
    ];
    assert_eq!(fresh.tree(), exported);
    for rel in exported {
        assert_eq!(bytes(&fresh, rel), bytes(&workspace, rel), "{rel}");
    }
    assert!(fresh.root().join("Work/Projects/Empty").is_dir());
    assert_eq!(imported, exported.len());
}

#[test]
fn page_zip_holds_the_page_at_its_root_its_sub_pages_and_the_assets_they_use() {
    let workspace = sample_workspace();
    workspace.write(
        "Work/Projects/Plan/Deep/Leaf.md",
        "# Leaf\n\n[Plan](../../Plan.md)\n",
    );
    workspace.write("Work/Projects/Plan/node_modules/x.md", "# x\n");
    let out = tempfile::TempDir::new().expect("output dir");
    let dest = out.path().join("Plan.zip");

    run(crate::commands::transfer::export_page_zip(
        "Work/Projects/Plan".to_string(),
        PLAN.to_string(),
        dest.to_string_lossy().into_owned(),
        false,
        workspace.state(),
    ))
    .expect("export_page_zip");

    let entries = zip_entries(&dest);
    let names: Vec<&str> = entries.iter().map(|(name, _)| name.as_str()).collect();
    assert_eq!(
        names,
        [
            "Plan.md",
            "Plan/Deep/",
            "Plan/Deep/Leaf.md",
            "Plan/Sub.md",
            "assets/chart.png",
            "assets/spec v2.pdf",
            "assets/sub.png",
        ]
    );
    assert_eq!(
        String::from_utf8_lossy(&entries[0].1),
        "# Plan

<img src=\"assets/chart.png\" width=\"320\">

[spec v2.pdf](assets/spec%20v2.pdf)

Back [home](Home.md), see [Sub](Plan/Sub.md).

`![](../../assets/unused.png)`
"
    );
    assert_eq!(
        String::from_utf8_lossy(&entries[3].1),
        "# Sub\n\n![](../assets/sub.png)\n\nUp to [Plan](../Plan.md)\n"
    );
    assert_eq!(
        String::from_utf8_lossy(&entries[2].1),
        "# Leaf\n\n[Plan](../../Plan.md)\n"
    );
    assert_eq!(entries[4].1, bytes(&workspace, "assets/chart.png"));
}

const ESCAPED_IMG: &str = "# A\n\n<img src=\"assets/R&amp;D.png\" width=\"300\">\n";

#[test]
fn moving_a_page_rewrites_html_escaped_image_paths() {
    let workspace = TestWorkspace::new();
    workspace.write("A.md", ESCAPED_IMG);
    workspace.write("assets/R&D.png", "png");
    workspace.write("Folder/Other.md", "# Other\n");

    move_page(&workspace, "A", "Folder");

    assert_eq!(
        workspace.read("Folder/A.md"),
        "# A\n\n<img src=\"../assets/R&amp;D.png\" width=\"300\">\n"
    );
}

#[test]
fn page_zip_holds_images_whose_html_path_is_escaped() {
    let workspace = TestWorkspace::new();
    workspace.write("A.md", ESCAPED_IMG);
    workspace.write("assets/R&D.png", "png");
    let out = tempfile::TempDir::new().expect("output dir");
    let dest = out.path().join("A.zip");

    run(crate::commands::transfer::export_page_zip(
        "A".to_string(),
        ESCAPED_IMG.to_string(),
        dest.to_string_lossy().into_owned(),
        false,
        workspace.state(),
    ))
    .expect("export_page_zip");

    let entries = zip_entries(&dest);
    let names: Vec<&str> = entries.iter().map(|(name, _)| name.as_str()).collect();
    assert_eq!(names, ["A.md", "assets/R&D.png"]);
}

fn zip_with(entries: &[(&str, &str)]) -> (tempfile::TempDir, std::path::PathBuf) {
    use std::io::Write;
    let out = tempfile::TempDir::new().expect("output dir");
    let path = out.path().join("crafted.zip");
    let mut zip = zip::ZipWriter::new(std::fs::File::create(&path).expect("create zip"));
    for (name, content) in entries {
        zip.start_file(*name, zip::write::SimpleFileOptions::default())
            .expect("start entry");
        zip.write_all(content.as_bytes()).expect("write entry");
    }
    zip.finish().expect("finish zip");
    (out, path)
}

#[test]
fn import_zip_rejects_paths_that_leave_the_folder_and_writes_nothing() {
    let outside = tempfile::TempDir::new().expect("outside dir");
    let absolute = outside.path().join("evil.md");
    let absolute = absolute.to_str().expect("utf-8 path");
    for bad in ["../evil.md", "a/../../evil.md", absolute] {
        let workspace = TestWorkspace::new();
        let (_out, zip) = zip_with(&[("ok.md", "# Ok\n"), (bad, "# Evil\n")]);

        let result = import(&workspace, &zip);

        assert!(
            result.as_ref().is_err_and(|e| e.contains(bad)),
            "{bad}: {result:?}"
        );
        assert!(workspace.tree().is_empty(), "{bad}: {:?}", workspace.tree());
        assert!(!workspace
            .root()
            .parent()
            .expect("parent")
            .join("evil.md")
            .exists());
    }
    assert!(!outside.path().join("evil.md").exists());
}

#[test]
fn import_zip_skips_app_folders() {
    let workspace = TestWorkspace::new();
    let (_out, zip) = zip_with(&[
        ("Note.md", "# Note\n"),
        (".git/config", "[core]\n"),
        (".GIT/hooks/post-commit", "#!/bin/sh\n"),
        (".aether/settings.json", "{}"),
    ]);

    assert_eq!(import(&workspace, &zip), Ok(1));
    assert_eq!(workspace.tree(), ["Note.md"]);
}

#[test]
fn import_zip_skips_identical_files_and_refuses_to_overwrite_others() {
    let workspace = sample_workspace();
    let (_out, zip) = export_workspace(&workspace);
    let fresh = TestWorkspace::new();
    fresh.write("Work/Projects/Plan.md", "# My own plan\n");
    fresh.write_bytes("assets/chart.png", &bytes(&workspace, "assets/chart.png"));

    let refused = import(&fresh, &zip);

    fresh.save_artifact("import_zip_skips_identical_files_and_refuses_to_overwrite_others");
    assert!(
        refused
            .as_ref()
            .is_err_and(|e| e.contains("Work/Projects/Plan.md")),
        "{refused:?}"
    );
    assert_eq!(fresh.tree(), ["Work/Projects/Plan.md", "assets/chart.png"]);
    assert_eq!(fresh.read("Work/Projects/Plan.md"), "# My own plan\n");

    std::fs::remove_file(fresh.root().join("Work/Projects/Plan.md")).expect("remove");
    assert_eq!(import(&fresh, &zip), Ok(7));
    assert_eq!(import(&fresh, &zip), Ok(0));
}

#[test]
fn read_asset_base64_reads_images_inside_the_workspace_only() {
    use base64::Engine;
    let workspace = sample_workspace();
    let read = |path: &str| {
        run(crate::commands::assets::read_asset_base64(
            path.to_string(),
            workspace.state(),
        ))
    };

    assert_eq!(
        read("assets/logo.png"),
        Ok(base64::engine::general_purpose::STANDARD.encode(bytes(&workspace, "assets/logo.png")))
    );
    for refused in [
        "../outside.png",
        "/etc/hosts",
        ".git/HEAD",
        ".aether/settings.json",
        "assets/spec v2.pdf",
        "Home.md",
    ] {
        assert!(read(refused).is_err(), "{refused}");
    }
}

fn notion_fixture_dir() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/notion")
}

fn notion_fixture_entries() -> Vec<(String, Vec<u8>)> {
    use std::io::Read;
    let file = std::fs::File::open(notion_fixture_dir().join("aether-import-fixture.zip"))
        .expect("open fixture");
    let mut archive = zip::ZipArchive::new(file).expect("read fixture");
    (0..archive.len())
        .map(|i| {
            let mut entry = archive.by_index(i).expect("zip entry");
            let mut content = Vec::new();
            entry.read_to_end(&mut content).expect("read entry");
            (entry.name().expect("entry name").into_owned(), content)
        })
        .collect()
}

fn write_zip(path: &std::path::Path, entries: &[(String, Vec<u8>)]) {
    use std::io::Write;
    let mut zip = zip::ZipWriter::new(std::fs::File::create(path).expect("create zip"));
    for (name, content) in entries {
        zip.start_file(name.as_str(), zip::write::SimpleFileOptions::default())
            .expect("start entry");
        zip.write_all(content).expect("write entry");
    }
    zip.finish().expect("finish zip");
}

fn import_notion(
    workspace: &TestWorkspace,
    zips: &[std::path::PathBuf],
) -> crate::notion_import::Summary {
    crate::notion_import::import(
        workspace.root(),
        zips,
        &crate::paths::default_ignored_dirs(),
        |_, _| {},
    )
    .expect("notion import")
}

const NOTION_TREE: [&str; 12] = [
    "Aether Import Fixture.md",
    "Aether Import Fixture/Child Page-1.md",
    "Aether Import Fixture/Child Page.md",
    "Aether Import Fixture/Child Page/Grandchild Page.md",
    "Aether Import Fixture/Tasks DB.md",
    "Aether Import Fixture/Tasks DB/Check layout.md",
    "Aether Import Fixture/Tasks DB/Draft outline.md",
    "Aether Import Fixture/Tasks DB/Review export.md",
    "Aether Import Fixture/Untitled.md",
    "assets/fixture-document.pdf",
    "assets/image-1.png",
    "assets/image.png",
];

fn assert_imported_fixture(workspace: &TestWorkspace) {
    assert_eq!(workspace.tree(), NOTION_TREE);
    let expected = notion_fixture_dir().join("expected");
    for path in NOTION_TREE.iter().filter(|p| p.ends_with(".md")) {
        let golden = std::fs::read_to_string(expected.join(path)).expect("read expected page");
        assert_eq!(workspace.read(path), golden, "{path}");
    }
    let entries = notion_fixture_entries();
    let fixture_file = |name: &str| {
        entries
            .iter()
            .find(|(n, _)| n == name)
            .map(|(_, content)| content.clone())
            .expect("fixture file")
    };
    for (asset, source) in [
        ("assets/image.png", "Aether Import Fixture/image.png"),
        (
            "assets/image-1.png",
            "Aether Import Fixture/Child Page/image.png",
        ),
        (
            "assets/fixture-document.pdf",
            "Aether Import Fixture/fixture-document.pdf",
        ),
    ] {
        assert_eq!(bytes(workspace, asset), fixture_file(source), "{asset}");
    }
}

#[test]
fn notion_import_maps_the_fixture_export() {
    let workspace = TestWorkspace::new();
    let mut progress = Vec::new();

    let summary = crate::notion_import::import(
        workspace.root(),
        &[notion_fixture_dir().join("aether-import-fixture.zip")],
        &crate::paths::default_ignored_dirs(),
        |current, total| progress.push((current, total)),
    )
    .expect("notion import");

    workspace.save_artifact("notion_import_maps_the_fixture_export");
    assert_imported_fixture(&workspace);
    let mut ids = summary.ids.clone();
    ids.sort();
    let mut pages_written: Vec<&str> = NOTION_TREE
        .iter()
        .filter_map(|p| p.strip_suffix(".md"))
        .collect();
    pages_written.sort();
    assert_eq!(ids, pages_written);
    assert_eq!((summary.pages, summary.images, summary.files), (9, 2, 1));
    assert_eq!(summary.skipped, []);
    assert_eq!(progress.first(), Some(&(1, 9)));
    assert_eq!(progress.last(), Some(&(9, 9)));
}

#[test]
fn notion_import_joins_a_multi_part_export() {
    let workspace = TestWorkspace::new();
    let out = tempfile::TempDir::new().expect("parts dir");
    let entries = notion_fixture_entries();
    let (first, second): (Vec<_>, Vec<_>) = entries
        .into_iter()
        .enumerate()
        .partition(|(i, _)| i % 2 == 0);
    let parts = [first, second].map(|part| part.into_iter().map(|(_, e)| e).collect::<Vec<_>>());
    let paths = [1, 2].map(|n| out.path().join(format!("Export-Part-{n}.zip")));
    write_zip(&paths[0], &parts[0]);
    write_zip(&paths[1], &parts[1]);

    import_notion(&workspace, &paths);

    assert_imported_fixture(&workspace);
}

#[test]
fn notion_import_opens_part_zips_wrapped_in_an_outer_zip() {
    let workspace = TestWorkspace::new();
    let out = tempfile::TempDir::new().expect("parts dir");
    let entries = notion_fixture_entries();
    let (first, second) = entries.split_at(5);
    let part = |n: usize, entries: &[(String, Vec<u8>)]| {
        let path = out.path().join(format!("Export-Part-{n}.zip"));
        write_zip(&path, entries);
        (
            format!("Export-Part-{n}.zip"),
            std::fs::read(path).expect("read part"),
        )
    };
    let outer = out.path().join("Export.zip");
    write_zip(&outer, &[part(1, first), part(2, second)]);

    import_notion(&workspace, &[outer]);

    assert_imported_fixture(&workspace);
}

#[test]
fn notion_import_suffixes_a_top_level_page_whose_name_is_taken() {
    let workspace = TestWorkspace::new();
    workspace.write("Aether Import Fixture.md", "# Mine\n");
    let zip = notion_fixture_dir().join("aether-import-fixture.zip");

    let summary = import_notion(&workspace, &[zip]);

    workspace.save_artifact("notion_import_suffixes_a_top_level_page_whose_name_is_taken");
    assert_eq!(workspace.read("Aether Import Fixture.md"), "# Mine\n");
    assert!(
        summary.ids.iter().any(|id| id == "Aether Import Fixture-1"),
        "{:?}",
        summary.ids
    );
    let page = workspace.read("Aether Import Fixture-1.md");
    assert!(
        page.contains(r#"<img src="assets/image.png" width="32">"#),
        "{page}"
    );
    assert!(
        page.contains("[Child Page](Aether%20Import%20Fixture-1/Child%20Page-1.md)"),
        "{page}"
    );
    assert!(workspace
        .read("Aether Import Fixture-1/Child Page.md")
        .contains("[Aether Import Fixture](../Aether%20Import%20Fixture-1.md)"));
}

const NOTION_PAGE_ID: &str = "0123456789abcdef0123456789abcdef";

fn notion_page(title: &str, body: &str) -> String {
    format!(
        r#"<html><body><article class="page sans"><header><h1 class="page-title">{title}</h1></header><div class="page-body">{body}</div></article></body></html>"#
    )
}

#[test]
fn notion_import_keeps_unknown_blocks_and_missing_files_as_text_and_lists_them() {
    let workspace = TestWorkspace::new();
    let out = tempfile::TempDir::new().expect("zip dir");
    let zip = out.path().join("export.zip");
    let body = r#"<p>Before</p><div class="mystery-block">Kept as text</div><figure class="image"><a href="Page/missing.png"><img src="Page/missing.png"/></a></figure><p>After</p>"#;
    write_zip(
        &zip,
        &[(
            format!("Page {NOTION_PAGE_ID}.html"),
            notion_page("Page", body).into_bytes(),
        )],
    );

    let summary = import_notion(&workspace, &[zip]);

    assert_eq!(
        workspace.read("Page.md"),
        "# Page\n\nBefore\n\nKept as text\n\nPage/missing.png\n\nAfter"
    );
    let skipped: Vec<(&str, &str)> = summary
        .skipped
        .iter()
        .map(|s| (s.page.as_str(), s.reason.as_str()))
        .collect();
    assert_eq!(
        skipped,
        [
            (
                "Page",
                "Unsupported block div.mystery-block, kept as plain text"
            ),
            ("Page", "Page/missing.png is not in the export"),
        ]
    );
}

#[test]
fn notion_import_writes_a_link_embed_as_its_bare_url() {
    let workspace = TestWorkspace::new();
    let out = tempfile::TempDir::new().expect("zip dir");
    let zip = out.path().join("export.zip");
    let body = r#"<figure id="a"><div class="source">https://github.com/anomalyco/opencode/pull/8738</div></figure><figure id="b"><div class="source">
https://docs.google.com/spreadsheets/d/11Abk_a_ELP/edit?usp=sharing
</div></figure>"#;
    write_zip(
        &zip,
        &[(
            format!("Page {NOTION_PAGE_ID}.html"),
            notion_page("Page", body).into_bytes(),
        )],
    );

    let summary = import_notion(&workspace, &[zip]);

    assert_eq!(
        workspace.read("Page.md"),
        "# Page\n\nhttps://github.com/anomalyco/opencode/pull/8738\n\nhttps://docs.google.com/spreadsheets/d/11Abk_a_ELP/edit?usp=sharing"
    );
    assert_eq!(summary.skipped, []);
}

#[test]
fn notion_import_writes_a_divider_in_a_list_item_the_way_the_editor_does() {
    let workspace = TestWorkspace::new();
    let out = tempfile::TempDir::new().expect("zip dir");
    let zip = out.path().join("export.zip");
    let body = r#"<ul class="bulleted-list"><li>One<hr id="a"/></li><li>Two<div class="indented"><hr id="b"/></div></li></ul><hr id="c"/><p>After</p>"#;
    write_zip(
        &zip,
        &[(
            format!("Page {NOTION_PAGE_ID}.html"),
            notion_page("Page", body).into_bytes(),
        )],
    );

    import_notion(&workspace, &[zip]);

    assert_eq!(
        workspace.read("Page.md"),
        "# Page\n\n- One\n  ***\n- Two\n  ***\n\n---\n\nAfter"
    );
}

#[test]
fn notion_import_explains_that_page_icons_and_covers_are_not_imported() {
    let workspace = TestWorkspace::new();
    let out = tempfile::TempDir::new().expect("zip dir");
    let zip = out.path().join("export.zip");
    let html = r#"<html><body><article class="page sans"><header><img class="page-cover-image" src="cover.jpg"/><div class="page-header-icon undefined"><span class="icon">📄</span></div><h1 class="page-title">Page</h1></header><div class="page-body"><p>Body</p></div></article></body></html>"#;
    write_zip(
        &zip,
        &[(
            format!("Page {NOTION_PAGE_ID}.html"),
            html.as_bytes().to_vec(),
        )],
    );

    let summary = import_notion(&workspace, &[zip]);

    assert_eq!(workspace.read("Page.md"), "# Page\n\nBody");
    let skipped: Vec<(&str, &str)> = summary
        .skipped
        .iter()
        .map(|s| (s.page.as_str(), s.reason.as_str()))
        .collect();
    assert_eq!(
        skipped,
        [
            (
                "Page",
                "Cover image not imported, Aether pages have no covers"
            ),
            ("Page", "Page icon not imported, Aether pages have no icons"),
        ]
    );
}

#[test]
fn notion_import_skips_zip_entries_that_leave_the_folder() {
    let workspace = TestWorkspace::new();
    let out = tempfile::TempDir::new().expect("zip dir");
    let zip = out.path().join("export.zip");
    let body = r#"<figure class="image"><img src="../evil.png"/></figure>"#;
    let absolute = out.path().join("evil.png");
    let bad = [
        "../evil.png",
        "a/../../evil.html",
        absolute.to_str().expect("utf-8 path"),
    ];
    let mut entries = vec![(
        format!("Page {NOTION_PAGE_ID}.html"),
        notion_page("Page", body).into_bytes(),
    )];
    entries.extend(bad.iter().map(|name| (name.to_string(), b"evil".to_vec())));
    write_zip(&zip, &entries);

    let summary = import_notion(&workspace, &[zip]);

    assert_eq!(workspace.tree(), ["Page.md"]);
    assert!(!workspace
        .root()
        .parent()
        .expect("parent")
        .join("evil.png")
        .exists());
    assert!(!absolute.exists());
    for name in bad {
        assert!(
            summary
                .skipped
                .iter()
                .any(|s| s.page == name && s.reason == "Unsafe path in the zip, not imported"),
            "{name}: {:?}",
            summary.skipped
        );
    }
}

#[test]
fn notion_import_skips_suffixed_names_that_are_ignored_folders() {
    let workspace = TestWorkspace::new();
    let out = tempfile::TempDir::new().expect("zip dir");
    let zip = out.path().join("export.zip");
    let ids = [
        "11111111111111111111111111111111",
        "22222222222222222222222222222222",
    ];
    let children = [
        "33333333333333333333333333333333",
        "44444444444444444444444444444444",
    ];
    let mut entries = Vec::new();
    for (i, (id, child)) in ids.iter().zip(children).enumerate() {
        let body = format!(
            r#"<figure class="link-to-page"><a href="Projects/Child{i}%20{child}.html">Child{i}</a></figure>"#
        );
        entries.push((
            format!("Projects {id}.html"),
            notion_page("Projects", &body).into_bytes(),
        ));
        entries.push((
            format!("Projects/Child{i} {child}.html"),
            notion_page(&format!("Child{i}"), "<p>Hi</p>").into_bytes(),
        ));
    }
    write_zip(&zip, &entries);

    crate::notion_import::import(
        workspace.root(),
        &[zip],
        &["Projects-1".to_string()],
        |_, _| {},
    )
    .expect("notion import");

    assert_eq!(
        workspace.tree(),
        [
            "Projects-2.md",
            "Projects-2/Child1.md",
            "Projects.md",
            "Projects/Child0.md",
        ]
    );
}

#[test]
fn notion_import_suffixes_page_names_that_are_reserved_folders() {
    for title in ["Assets", "build"] {
        let workspace = TestWorkspace::new();
        let out = tempfile::TempDir::new().expect("zip dir");
        let zip = out.path().join("export.zip");
        let child_id = "fedcba9876543210fedcba9876543210";
        let body = format!(
            r#"<figure class="link-to-page"><a href="{title}/Child%20{child_id}.html">Child</a></figure>"#
        );
        write_zip(
            &zip,
            &[
                (
                    format!("{title} {NOTION_PAGE_ID}.html"),
                    notion_page(title, &body).into_bytes(),
                ),
                (
                    format!("{title}/Child {child_id}.html"),
                    notion_page("Child", "<p>Hi</p>").into_bytes(),
                ),
            ],
        );

        import_notion(&workspace, &[zip]);

        workspace.save_artifact("notion_import_suffixes_page_names_that_are_reserved_folders");
        assert_eq!(
            workspace.tree(),
            [format!("{title}-1.md"), format!("{title}-1/Child.md")]
        );
        let parent = workspace.read(&format!("{title}-1.md"));
        assert!(
            parent.contains(&format!("[Child]({title}-1/Child.md)")),
            "{parent}"
        );
    }
}

fn save(workspace: &TestWorkspace, id: &str, content: &str) -> Result<crate::pages::Page, String> {
    run(crate::commands::pages::save_page(
        workspace.handle().clone(),
        id.to_string(),
        content.to_string(),
        workspace.state(),
    ))
}

fn delete(workspace: &TestWorkspace, id: &str) {
    run(crate::commands::pages::delete_page(
        id.to_string(),
        workspace.state(),
    ))
    .expect("delete_page");
}

#[test]
fn deleting_a_page_named_like_a_reserved_or_ignored_folder_keeps_that_folder() {
    let workspace = TestWorkspace::new();
    workspace.write("assets/img.png", "png");
    workspace.write("Assets.md", "# Assets\n");
    workspace.write("build.md", "# build\n");
    workspace.write("build/out.bin", "bin");
    workspace.write("vendor/lib.txt", "lib");
    workspace.write("Vendor.md", "# Vendor\n");
    workspace.write(".trash/old.md", "# Old\n");
    workspace.write(".Trash.md", "# Trash\n");

    for id in ["Assets", "build", "Vendor", ".Trash"] {
        delete(&workspace, id);
    }

    workspace
        .save_artifact("deleting_a_page_named_like_a_reserved_or_ignored_folder_keeps_that_folder");
    assert_eq!(
        workspace.tree(),
        [
            ".trash/old.md",
            "assets/img.png",
            "build/out.bin",
            "vendor/lib.txt"
        ]
    );
}

#[test]
fn retitling_or_moving_a_page_named_like_the_assets_folder_leaves_the_folder() {
    let workspace = TestWorkspace::new();
    workspace.write("assets/img.png", "png");
    workspace.write("assets.md", "# assets\n");

    let saved = save(&workspace, "assets", "# Asset list\n").expect("save_page");
    assert_eq!(saved.id, "Asset list");
    assert_eq!(workspace.tree(), ["Asset list.md", "assets/img.png"]);

    workspace.write("build.md", "# build\n");
    workspace.write("build/out.bin", "bin");
    assert_eq!(move_page(&workspace, "build", "Archive"), "Archive/build");

    workspace
        .save_artifact("retitling_or_moving_a_page_named_like_the_assets_folder_leaves_the_folder");
    assert_eq!(
        workspace.tree(),
        [
            "Archive/build.md",
            "Asset list.md",
            "assets/img.png",
            "build/out.bin"
        ]
    );
}

#[test]
fn reserved_folder_names_are_hidden_in_any_case() {
    let workspace = TestWorkspace::new();
    workspace.write("Assets/Inside.md", "# Inside\n");
    workspace.write(".GIT/Inside.md", "# Inside\n");
    workspace.write("Note.md", "# Note\n");

    let ids: Vec<String> = run(crate::commands::pages::list_pages(
        workspace.handle().clone(),
        workspace.state(),
    ))
    .expect("list_pages")
    .into_iter()
    .map(|n| n.id)
    .collect();

    assert_eq!(ids, ["Note"]);
}

#[test]
fn retitling_a_page_to_a_plain_folder_name_does_not_adopt_the_folder() {
    let workspace = TestWorkspace::new();
    workspace.write("Note.md", "# Note\n");
    workspace.write("Folder/Doc.md", "# Doc\n");
    workspace.write("Folder/file.pdf", "pdf");
    workspace.write("Archive/Loose/x.pdf", "pdf");
    workspace.write("Loose.md", "# Loose\n");
    std::fs::create_dir(workspace.root().join("Untitled")).expect("plain folder");

    let saved = save(&workspace, "Note", "# Folder\n").expect("rename");
    let source = tempfile::tempdir().expect("source folder");
    std::fs::write(source.path().join("Imported.md"), "# Folder\n").expect("source page");
    let created =
        crate::pages::import_file(workspace.root(), &[], &source.path().join("Imported.md"))
            .expect("import");
    let untitled = run(crate::commands::pages::create_page(
        None,
        None,
        workspace.state(),
    ))
    .expect("create_page");
    let moved = run(crate::commands::pages::move_page(
        workspace.handle().clone(),
        "Loose".to_string(),
        "Archive".to_string(),
        workspace.state(),
    ));

    workspace.save_artifact("retitling_a_page_to_a_plain_folder_name_does_not_adopt_the_folder");
    assert_eq!(saved.id, "Folder-1");
    assert_eq!(created.id, "Folder-2");
    assert_eq!(untitled.id, "Untitled-1");
    assert!(moved.is_err(), "{moved:?}");
    assert_eq!(
        workspace.tree(),
        [
            ".aether/created.tsv",
            "Archive/Loose/x.pdf",
            "Folder-1.md",
            "Folder-2.md",
            "Folder/Doc.md",
            "Folder/file.pdf",
            "Loose.md",
            "Untitled-1.md"
        ]
    );
}

fn delete_counts(workspace: &TestWorkspace, id: &str) -> (usize, usize) {
    let counts = run(crate::commands::pages::sub_page_counts(
        id.to_string(),
        workspace.state(),
    ))
    .expect("sub_page_counts");
    (counts.sub_pages, counts.other_files)
}

#[test]
fn sub_page_counts_cover_everything_deleting_the_page_removes() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n");
    workspace.write("Page/A.md", "# A\n");
    workspace.write("Page/B.md", "# B\n");
    workspace.write("Page/B/C.md", "# C\n");
    workspace.write("Page/spec.pdf", "pdf");
    workspace.write("Page/build/out.md", "# Out\n");
    workspace.write("Lonely.md", "# Lonely\n");
    workspace.write("assets/img.png", "png");
    workspace.write("Assets.md", "# Assets\n");

    assert_eq!(delete_counts(&workspace, "Page"), (3, 2));
    assert_eq!(delete_counts(&workspace, "Lonely"), (0, 0));
    assert_eq!(delete_counts(&workspace, "Assets"), (0, 0));
}

#[cfg(target_os = "macos")]
struct Immutable(std::path::PathBuf);

#[cfg(target_os = "macos")]
impl Immutable {
    fn new(path: std::path::PathBuf) -> Self {
        let status = std::process::Command::new("chflags")
            .arg("uchg")
            .arg(&path)
            .status();
        assert!(status.expect("run chflags").success());
        Self(path)
    }
}

#[cfg(target_os = "macos")]
impl Drop for Immutable {
    fn drop(&mut self) {
        let _ = std::process::Command::new("chflags")
            .arg("nouchg")
            .arg(&self.0)
            .status();
    }
}

#[cfg(target_os = "macos")]
#[test]
fn a_page_rename_whose_folder_cannot_move_keeps_the_old_names_and_fails() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n");
    workspace.write("Page/Child.md", "# Child\n");
    let _locked = Immutable::new(workspace.root().join("Page"));

    let result = save(&workspace, "Page", "# New Name\n");

    assert!(result.is_err(), "{result:?}");
    assert_eq!(workspace.tree(), ["Page.md", "Page/Child.md"]);
}

#[test]
fn rename_page_puts_everything_back_when_a_rename_fails() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n");
    workspace.write("Page/Child.md", "# Child\n");
    workspace.write("File.md/blocker.txt", "x");
    workspace.write("Folder/blocker.txt", "x");
    let root = workspace.root();
    let rename = |file: &str, folder: &str| {
        crate::pages::rename_page(
            &root.join("Page.md"),
            &root.join(file),
            Some((&root.join("Page"), &root.join(folder))),
        )
    };

    assert!(rename("File.md", "File").is_err());
    assert!(rename("Folder.md", "Folder").is_err());

    assert_eq!(
        workspace.tree(),
        [
            "File.md/blocker.txt",
            "Folder/blocker.txt",
            "Page.md",
            "Page/Child.md"
        ]
    );
}

#[test]
fn a_case_only_title_change_renames_the_page_and_its_folder() {
    let workspace = TestWorkspace::new();
    workspace.write("page.md", "# page\n");
    workspace.write("page/Child.md", "# Child\n\n[Up](../page.md)\n");

    let saved = save(&workspace, "page", "# Page\n").expect("save_page");

    workspace.save_artifact("a_case_only_title_change_renames_the_page_and_its_folder");
    assert_eq!(saved.id, "Page");
    assert_eq!(workspace.tree(), ["Page.md", "Page/Child.md"]);
    assert_eq!(
        workspace.read("Page/Child.md"),
        "# Child\n\n[Up](../Page.md)\n"
    );
}

const LINKS: &str = "# Links

[site](example.com) [q](file.pdf?x=1#p) [gone](Nowhere.md) [dir](Folder)
```js``` then [after](Other.md)

    [indented](Other.md)

- item
    - [nested](Other.md)

[ref]: Other.md \"Title\"
[angle]: <Other.md>
";

#[test]
fn moving_a_page_rewrites_only_links_to_files_and_leaves_urls_queries_and_code() {
    let workspace = TestWorkspace::new();
    workspace.write("Links.md", LINKS);
    workspace.write("Other.md", "# Other\n");
    workspace.write("file.pdf", "pdf");
    workspace.write("Folder/x.md", "# X\n");

    assert_eq!(move_page(&workspace, "Links", "a"), "a/Links");

    workspace.save_artifact(
        "moving_a_page_rewrites_only_links_to_files_and_leaves_urls_queries_and_code",
    );
    assert_eq!(
        workspace.read("a/Links.md"),
        "# Links

[site](example.com) [q](../file.pdf?x=1#p) [gone](Nowhere.md) [dir](../Folder)
```js``` then [after](../Other.md)

    [indented](Other.md)

- item
    - [nested](../Other.md)

[ref]: ../Other.md \"Title\"
[angle]: ../Other.md
"
    );
}

const CODE: &str = "# Code

- a

  - b

        [nested list code](Other.md)

- c

      [list code](Other.md)

> ```
> [quoted fence](Other.md)
> ```

>     [quoted indent](Other.md)

`span
[across lines](Other.md)`

[real](Other.md)
";

#[test]
fn moving_a_page_leaves_links_in_code_that_lists_quotes_and_line_breaks_hold() {
    let workspace = TestWorkspace::new();
    workspace.write("Code.md", CODE);
    workspace.write("Other.md", "# Other\n");

    assert_eq!(move_page(&workspace, "Code", "a"), "a/Code");

    workspace
        .save_artifact("moving_a_page_leaves_links_in_code_that_lists_quotes_and_line_breaks_hold");
    assert_eq!(
        workspace.read("a/Code.md"),
        CODE.replace("[real](Other.md)", "[real](../Other.md)")
    );
}

#[test]
fn notion_import_fences_code_and_inline_code_that_hold_backticks() {
    let workspace = TestWorkspace::new();
    let out = tempfile::TempDir::new().expect("zip dir");
    let zip = out.path().join("export.zip");
    let body = r#"<pre class="code"><code>```js
x
````
y</code></pre><p>Use <code>a`b</code>, <code>`tick</code> and <code> pad </code></p>"#;
    write_zip(
        &zip,
        &[(
            format!("Page {NOTION_PAGE_ID}.html"),
            notion_page("Page", body).into_bytes(),
        )],
    );

    import_notion(&workspace, &[zip]);

    assert_eq!(
        workspace.read("Page.md"),
        "# Page\n\n`````\n```js\nx\n````\ny\n`````\n\nUse ``a`b``, `` `tick `` and `  pad  `"
    );
}

#[test]
fn only_non_executable_files_in_assets_can_be_opened() {
    let workspace = TestWorkspace::new();
    workspace.write("assets/report.pdf", "pdf");
    workspace.write("assets/setup.EXE", "exe");
    workspace.write("assets/run.command", "sh");
    workspace.write("Note.md", "# Note\n");
    workspace.write("other/assets/x.pdf", "pdf");
    let root = workspace.root();
    let check = |rel: &str| {
        crate::commands::assets::openable_asset(root, &root.join(rel).to_string_lossy())
    };

    let real_root = root.canonicalize().expect("canonical root");
    assert_eq!(
        check("assets/report.pdf"),
        Ok(real_root.join("assets/report.pdf"))
    );
    for rel in [
        "assets/setup.EXE",
        "assets/run.command",
        "Note.md",
        "other/assets/x.pdf",
        "assets/../Note.md",
        "assets/missing.pdf",
    ] {
        assert!(check(rel).is_err(), "{rel}");
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::symlink;
        let outside = tempfile::TempDir::new().expect("outside dir");
        std::fs::write(outside.path().join("secret.pdf"), "pdf").expect("write outside file");
        symlink("run.command", root.join("assets/disguised.pdf")).expect("symlink to executable");
        symlink(
            outside.path().join("secret.pdf"),
            root.join("assets/out.pdf"),
        )
        .expect("symlink outside");
        assert!(check("assets/disguised.pdf").is_err());
        assert!(check("assets/out.pdf").is_err());

        let linked = TestWorkspace::new();
        symlink(outside.path(), linked.root().join("assets")).expect("symlink assets folder");
        let path = linked.root().join("assets/secret.pdf");
        assert_eq!(
            crate::commands::assets::openable_asset(linked.root(), &path.to_string_lossy()),
            Ok(outside
                .path()
                .canonicalize()
                .expect("canonical outside")
                .join("secret.pdf"))
        );
    }
}

#[test]
fn get_page_info_reports_the_file_birth_time_when_the_platform_has_one() {
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    let now = || {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("after the epoch")
            .as_secs() as i64
    };
    let workspace = TestWorkspace::new();
    let before = now();
    workspace.write("Projects/Plan.md", "# Plan\n");
    let after = now();
    std::fs::File::options()
        .write(true)
        .open(workspace.root().join("Projects/Plan.md"))
        .and_then(|f| f.set_modified(SystemTime::now() + Duration::from_secs(86_400)))
        .expect("touch the file");

    let info = run(crate::commands::pages::get_page_info(
        "Projects/Plan".to_string(),
        workspace.state(),
    ))
    .expect("get_page_info");

    if cfg!(any(target_os = "macos", target_os = "windows")) {
        assert!(info.created.is_some());
    }
    if let Some(created) = info.created {
        assert!((before..=after).contains(&created), "{created}");
    }
    assert!(run(crate::commands::pages::get_page_info(
        "Missing".to_string(),
        workspace.state()
    ))
    .is_err());
    assert!(run(crate::commands::pages::get_page_info(
        "../Outside".to_string(),
        workspace.state()
    ))
    .is_err());
}

#[test]
fn reload_settings_takes_in_pins_written_on_disk_and_skips_a_partial_file() {
    let workspace = TestWorkspace::new();
    let state = workspace.state();
    let pins = || {
        state
            .settings
            .read()
            .expect("settings")
            .pinned_page_ids
            .clone()
    };
    state.settings.write().expect("settings").pinned_page_ids = Some(vec!["Old".into()]);

    let written = crate::settings::Settings {
        pinned_page_ids: Some(vec!["New".into()]),
        ..Default::default()
    };
    let written = serde_json::to_string_pretty(&written).expect("settings json");
    workspace.write(".aether/settings.json", &written);
    assert!(crate::settings::reload(&state.settings, workspace.root()));
    assert_eq!(pins(), Some(vec!["New".to_string()]));

    assert!(!crate::settings::reload(&state.settings, workspace.root()));

    workspace.write(".aether/settings.json", &written[..written.len() / 2]);
    assert!(!crate::settings::reload(&state.settings, workspace.root()));
    assert_eq!(pins(), Some(vec!["New".to_string()]));
    workspace
        .save_artifact("reload_settings_takes_in_pins_written_on_disk_and_skips_a_partial_file");
}

#[test]
fn an_agent_request_id_is_read_from_the_arguments_only_when_valid() {
    use crate::agent_git::request_id;
    use crate::vault::new_id;
    let id = new_id();
    let args = |rest: &[&str]| -> Vec<String> {
        ["Aether"]
            .iter()
            .chain(rest)
            .map(|a| a.to_string())
            .collect()
    };

    assert_eq!(
        request_id(&args(&["--agent-request", &id])),
        Some(id.as_str())
    );
    assert_eq!(request_id(&args(&["--agent-request"])), None);
    assert_eq!(
        request_id(&args(&["--agent-request", "../../config"])),
        None
    );
    assert_eq!(
        request_id(&args(&["--agent-request", &id.to_uppercase()[..31]])),
        None
    );
    assert_eq!(request_id(&args(&["/workspace", &id])), None);
}

#[test]
fn an_agent_request_runs_once_from_a_folder_only_this_user_can_read() {
    use crate::agent_git::{self, Action, Outcome, Reply, Request};
    let mailbox = tempfile::TempDir::new().expect("mailbox");
    let id = crate::vault::new_id();
    let request = Request {
        workspace: "/workspace".into(),
        action: Action::Sync,
        message: None,
    };
    let request_file = agent_git::request_file(mailbox.path(), &id);
    agent_git::write_json(&request_file, &request).expect("write request");

    let mut ran = Vec::new();
    let first = agent_git::serve(mailbox.path(), &id, |r| {
        ran.push(r.action);
        Reply::error("ran")
    });
    let again = agent_git::serve(mailbox.path(), &id, |r| {
        ran.push(r.action);
        Reply::error("ran again")
    });

    assert_eq!(ran, [Action::Sync]);
    assert_eq!(first.message, "ran");
    assert_eq!(again.outcome, Outcome::Error);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(request_file.parent().expect("requests"))
            .expect("metadata")
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o700);
    }
}

#[test]
fn mailbox_files_older_than_the_limit_are_pruned() {
    use crate::agent_git::{self, Reply};
    use std::time::{Duration, SystemTime};
    let mailbox = tempfile::TempDir::new().expect("mailbox");
    let old = agent_git::request_file(mailbox.path(), &crate::vault::new_id());
    let fresh = agent_git::reply_file(mailbox.path(), &crate::vault::new_id());
    agent_git::write_json(&old, &Reply::error("old")).expect("write old");
    agent_git::write_json(&fresh, &Reply::error("fresh")).expect("write fresh");
    let two_hours_ago = SystemTime::now() - Duration::from_secs(7200);
    std::fs::File::options()
        .write(true)
        .open(&old)
        .and_then(|f| f.set_modified(two_hours_ago))
        .expect("age the old file");

    agent_git::prune(mailbox.path(), Duration::from_secs(3600));

    assert!(!old.exists());
    assert!(fresh.exists());
}

#[test]
fn an_agent_request_is_refused_when_git_is_turned_off_for_the_folder() {
    use crate::agent_git::{Action, Outcome, Request};
    let workspace = TestWorkspace::new();
    workspace
        .state()
        .settings
        .write()
        .expect("settings")
        .git_enabled = Some(false);
    let request = Request {
        workspace: workspace.root().to_path_buf(),
        action: Action::Commit,
        message: None,
    };

    let reply = crate::commands::git::run_agent_request(&workspace.state(), &request);

    assert_eq!(reply.outcome, Outcome::Error, "{reply:?}");
    assert!(reply.message.contains("turned off"), "{}", reply.message);
}

#[test]
fn a_new_page_from_a_name_template_keeps_its_name_on_the_first_save() {
    let workspace = TestWorkspace::new();
    workspace
        .state()
        .settings
        .write()
        .expect("settings")
        .default_page_name = Some("{date}".to_string());
    let created = run(crate::commands::pages::create_page(
        None,
        None,
        workspace.state(),
    ))
    .expect("create_page");
    let saved = save(&workspace, &created.id, &created.content).expect("save_page");

    workspace.save_artifact("a_new_page_from_a_name_template_keeps_its_name_on_the_first_save");
    assert_eq!(saved.id, created.id, "{}", created.content);
}

#[test]
fn search_finds_private_text_and_writes_no_file() {
    let workspace = TestWorkspace::new();
    workspace.write("Secret.md", "# Secret\n\nsecret-balance-4242\n");
    workspace.mark_private(&["Secret"]);
    let before = workspace.tree();

    index_workspace(&workspace);

    assert_eq!(search(&workspace, "secret-balance-4242"), ["Secret"]);
    assert_eq!(workspace.tree(), before);
}

#[test]
fn opening_another_workspace_points_search_at_its_pages() {
    let first = TestWorkspace::new();
    first.write("Old.md", "# Old\n\nzebra\n");
    let second = TestWorkspace::new();
    second.write("New.md", "# New\n\nzebra\n");
    let state = first.state();

    crate::search::open(&state.search_index, first.root(), &[]).expect("open the first index");
    crate::search::open(&state.search_index, second.root(), &[]).expect("open the second index");

    assert_eq!(search(&first, "zebra"), ["New"]);
}

#[test]
fn a_workspace_named_like_an_ignored_folder_lists_its_pages() {
    let parent = tempfile::TempDir::new().expect("parent dir");
    let root = parent.path().join("build");
    std::fs::create_dir(&root).expect("workspace dir");
    std::fs::write(root.join("Plan.md"), "# Plan\n").expect("page");

    let ignored = crate::paths::default_ignored_dirs();
    assert!(ignored.contains(&"build".to_string()));
    let ids: Vec<String> = crate::pages::list(&root, &ignored)
        .into_iter()
        .map(|p| p.id)
        .collect();
    assert_eq!(ids, ["Plan"]);
}

#[test]
fn reading_settings_writes_nothing() {
    let workspace = TestWorkspace::new();
    crate::commands::settings::get_settings(workspace.state());
    assert!(workspace.tree().is_empty());
    assert!(!workspace.root().join(".aether").exists());
}

#[test]
fn patching_settings_changes_only_the_fields_sent_and_null_clears_one() {
    let workspace = TestWorkspace::new();
    let patch = |json: serde_json::Value| {
        let serde_json::Value::Object(patch) = json else {
            panic!("a patch is an object");
        };
        crate::commands::settings::patch_settings(patch, workspace.state())
    };
    patch(serde_json::json!({ "ollamaModel": "llama3", "interfaceZoom": 1.25 })).expect("patch");
    let settings = patch(serde_json::json!({ "ollamaModel": null })).expect("patch");

    workspace.save_artifact("patching_settings_changes_only_the_fields_sent_and_null_clears_one");
    let zoom = serde_json::json!(1.25);
    assert_eq!(settings.other.get("ollamaModel"), None);
    assert_eq!(settings.other.get("interfaceZoom"), Some(&zoom));
    let on_disk = crate::settings::load(workspace.root());
    assert_eq!(on_disk.other.get("interfaceZoom"), Some(&zoom));
    assert_eq!(on_disk.other.get("ollamaModel"), None);
    assert!(patch(serde_json::json!({ "pinnedPageIds": "Home" })).is_err());
    assert_eq!(
        crate::settings::load(workspace.root())
            .other
            .get("interfaceZoom"),
        Some(&zoom)
    );
}

#[test]
fn pinning_appends_once_and_unpinning_keeps_the_order() {
    let workspace = TestWorkspace::new();
    let set = |id: &str, pinned: bool| {
        crate::commands::settings::set_page_pinned(id.to_string(), pinned, workspace.state())
            .expect("set_page_pinned")
            .pinned_page_ids
            .unwrap_or_default()
    };
    set("A", true);
    set("B", true);
    set("C", true);
    assert_eq!(set("A", true), ["A", "B", "C"]);
    assert_eq!(set("B", false), ["A", "C"]);
    assert_eq!(pinned(&workspace), ["A", "C"]);
}

fn set_order(workspace: &TestWorkspace, ids: &[&str]) {
    crate::commands::settings::set_page_order(
        ids.iter().map(|id| id.to_string()).collect(),
        workspace.state(),
    )
    .expect("set_page_order");
}

fn order(workspace: &TestWorkspace) -> Vec<(String, u32)> {
    crate::settings::load(workspace.root())
        .page_order
        .unwrap_or_default()
        .into_iter()
        .collect()
}

fn ranks(pairs: &[(&str, u32)]) -> Vec<(String, u32)> {
    pairs
        .iter()
        .map(|(id, rank)| (id.to_string(), *rank))
        .collect()
}

#[test]
fn ordering_a_level_ranks_its_pages_and_keeps_other_levels() {
    let workspace = TestWorkspace::new();
    set_order(&workspace, &["P/y", "P/x"]);
    set_order(&workspace, &["B", "A"]);
    set_order(&workspace, &["A", "B"]);

    workspace.save_artifact("ordering_a_level_ranks_its_pages_and_keeps_other_levels");
    assert_eq!(
        order(&workspace),
        ranks(&[("A", 0), ("B", 1), ("P/x", 1), ("P/y", 0)])
    );
}

#[test]
fn page_order_follows_renames_and_a_page_that_changes_parent_loses_its_rank() {
    let workspace = TestWorkspace::new();
    workspace.write("A.md", "# A\n");
    workspace.write("B.md", "# B\n");
    workspace.write("P.md", "# P\n");
    workspace.write("P/x.md", "# x\n");
    workspace.write("P/y.md", "# y\n");
    set_order(&workspace, &["B", "A", "P"]);
    set_order(&workspace, &["P/y", "P/x"]);

    save(&workspace, "B", "# Bee\n").expect("rename");
    move_page(&workspace, "P", "A");

    workspace
        .save_artifact("page_order_follows_renames_and_a_page_that_changes_parent_loses_its_rank");
    assert_eq!(
        order(&workspace),
        ranks(&[("A", 1), ("A/P/x", 1), ("A/P/y", 0), ("Bee", 0)])
    );
}

#[test]
fn deleting_a_page_drops_its_rank_and_its_sub_pages_ranks() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n");
    workspace.write("Page/Child.md", "# Child\n");
    workspace.write("Pages.md", "# Pages\n");
    set_order(&workspace, &["Pages", "Page"]);
    set_order(&workspace, &["Page/Child"]);

    delete(&workspace, "Page");

    assert_eq!(order(&workspace), ranks(&[("Pages", 0)]));
}

#[test]
fn private_pages_rank_on_this_device_and_stay_out_of_the_settings_file() {
    let workspace = TestWorkspace::new();
    workspace.write("Secret.md", "# Secret\n");
    workspace.write("Later.md", "# Later\n");
    workspace.write("Open.md", "# Open\n");
    workspace.mark_private(&["Secret"]);
    set_order(&workspace, &["Secret", "Later", "Open"]);
    run(crate::commands::vault::vault_set_private(
        vec!["Later".to_string()],
        true,
        workspace.state(),
    ))
    .expect("mark Later private");

    workspace.save_artifact("private_pages_rank_on_this_device_and_stay_out_of_the_settings_file");
    let committed = workspace.read(".aether/settings.json");
    assert!(!committed.contains("Secret"), "{committed}");
    assert!(!committed.contains("Later"), "{committed}");
    assert!(committed.contains("Open"), "{committed}");
    assert_eq!(
        order(&workspace),
        ranks(&[("Later", 1), ("Open", 2), ("Secret", 0)])
    );
}

#[test]
fn deleting_a_page_unpins_it_and_its_sub_pages() {
    let workspace = TestWorkspace::new();
    workspace.write("Page.md", "# Page\n");
    workspace.write("Page/Child.md", "# Child\n");
    workspace.write("Pages.md", "# Pages\n");
    workspace.pin(&["Pages", "Page/Child", "Page"]);

    delete(&workspace, "Page");

    workspace.save_artifact("deleting_a_page_unpins_it_and_its_sub_pages");
    assert_eq!(pinned(&workspace), ["Pages"]);
}

#[test]
fn duplicating_a_page_copies_it_next_to_it_without_its_sub_pages() {
    let workspace = TestWorkspace::new();
    workspace.write("a/Plan.md", "---\ntags: x\n---\n# Plan\n\nbody\n");
    workspace.write("a/Plan/Child.md", "# Child\n");
    workspace.write("a.md", "# a\n");

    let copy = run(crate::commands::pages::duplicate_page(
        "a/Plan".to_string(),
        workspace.state(),
    ))
    .expect("duplicate_page");
    let again = run(crate::commands::pages::duplicate_page(
        "a/Plan".to_string(),
        workspace.state(),
    ))
    .expect("duplicate_page");

    workspace.save_artifact("duplicating_a_page_copies_it_next_to_it_without_its_sub_pages");
    assert_eq!(copy.id, "a/Plan (Copy)");
    assert_eq!(copy.title, "Plan (Copy)");
    assert_eq!(again.id, "a/Plan (Copy)-1");
    assert_eq!(
        workspace.read("a/Plan (Copy).md"),
        "---\ntags: x\n---\n# Plan (Copy)\n\nbody\n"
    );
    let saved =
        save(&workspace, &again.id, &workspace.read("a/Plan (Copy)-1.md")).expect("save_page");
    assert_eq!(saved.id, again.id);
    assert!(!workspace.root().join("a/Plan (Copy)").exists());
}

#[test]
fn git_commands_fail_with_a_sentence_when_no_workspace_is_open() {
    let workspace = TestWorkspace::new();
    *workspace.state().workspace.write().expect("workspace") = None;
    let open_first = Err("Open a workspace first.".to_string());
    assert_eq!(
        run(crate::commands::git::git_sync(workspace.state())).map(|_| false),
        open_first
    );
    assert_eq!(
        run(crate::commands::git::git_get_status(workspace.state())).map(|s| s.is_repo),
        open_first
    );
}

#[test]
fn ai_edits_refuse_private_pages_however_they_are_reached() {
    let workspace = TestWorkspace::new();
    workspace.write("Public.md", "# Public\n");
    workspace.write("Finance.md", "# Finance\n");
    workspace.write("Finance/Plan.md", "# Plan\n");
    workspace.write("Bare/Secret.md", "# Secret\n");
    workspace.mark_private(&["Finance", "Bare"]);
    #[cfg(unix)]
    std::os::unix::fs::symlink(
        workspace.root().join("Finance.md"),
        workspace.root().join("Link.md"),
    )
    .unwrap();
    let state = workspace.state();
    let check = |id: &str| crate::commands::ai::page_file(&state, id);

    assert!(check("Public").is_ok());
    for id in [
        "Finance",
        "Finance/Plan",
        "Bare/Secret",
        "Link",
        "finance/PLAN",
    ] {
        assert!(check(id).is_err(), "{id} reached the AI");
    }
}

#[test]
fn git_is_read_the_same_whatever_language_the_system_speaks() {
    let workspace = TestWorkspace::new();
    git_cli(workspace.root(), &["init", "-q"]);
    git_cli(workspace.root(), &["config", "user.name", "Desk"]);
    git_cli(
        workspace.root(),
        &["config", "user.email", "desk@example.com"],
    );
    std::env::set_var("LC_ALL", "de_DE.UTF-8");

    let result = crate::git::commit_all(workspace.root(), "Empty", || Ok(()));

    std::env::remove_var("LC_ALL");
    assert!(result.success, "{:?}", result.error);
    assert_eq!(result.message.as_deref(), Some("Nothing to commit"));
}

fn git_cli(dir: &std::path::Path, args: &[&str]) -> String {
    let out = std::process::Command::new("git")
        .args(["-c", "user.name=Desk", "-c", "user.email=desk@example.com"])
        .args(args)
        .current_dir(dir)
        .output()
        .expect("run git");
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).into_owned()
}

fn bare_remote() -> (tempfile::TempDir, String) {
    let dir = tempfile::TempDir::new().expect("remote dir");
    git_cli(
        dir.path(),
        &["init", "-q", "--bare", "-b", "main", "notes.git"],
    );
    let url = dir.path().join("notes.git").to_string_lossy().into_owned();
    (dir, url)
}

fn phone() -> crate::git::libgit::Author {
    crate::git::libgit::Author {
        name: "Phone".to_string(),
        email: "phone@example.com".to_string(),
    }
}

fn clone_into(workspace: &TestWorkspace, url: &str) -> Result<(), String> {
    let state = workspace.state();
    crate::git::libgit::clone(
        url,
        workspace.root(),
        "secret-token",
        &phone(),
        state.key_store.as_ref(),
    )
}

#[test]
fn cloning_an_empty_remote_starts_main_and_its_first_push_tracks_it() {
    use tauri::async_runtime::block_on;
    let (remote_dir, url) = bare_remote();
    let workspace = TestWorkspace::with_libgit();

    let cloned = clone_into(&workspace, &url);
    let head = workspace.read(".git/HEAD");
    let removable = crate::git::sync::check_removable(workspace.root(), &[]);
    let nothing_yet = block_on(crate::commands::git::git_push_with_upstream(
        workspace.state(),
    ))
    .expect("git_push_with_upstream");
    workspace.write("Plans.md", "# Plans\n");
    let committed = block_on(crate::commands::git::git_commit(
        "Add plans".to_string(),
        workspace.state(),
    ))
    .expect("git_commit");
    let pushed = block_on(crate::commands::git::git_push_with_upstream(
        workspace.state(),
    ))
    .expect("git_push_with_upstream");
    let status =
        block_on(crate::commands::git::git_get_status(workspace.state())).expect("git_get_status");
    let remote_log = git_cli(
        &remote_dir.path().join("notes.git"),
        &["log", "--format=%an <%ae> %s", "main"],
    );

    crate::test_support::save_text_artifact(
        "cloning_an_empty_remote_starts_main_and_its_first_push_tracks_it",
        &format!("HEAD: {head}status: {status:?}\nremote log:\n{remote_log}"),
    );
    assert_eq!(cloned, Ok(()));
    assert_eq!(head, "ref: refs/heads/main\n");
    assert_eq!(removable, Ok(()), "an empty clone has nothing to lose");
    assert!(nothing_yet.success, "{:?}", nothing_yet.error);
    assert_eq!(
        workspace
            .state()
            .key_store
            .get(crate::git::libgit::TOKEN_ID),
        Ok(Some("secret-token".to_string()))
    );
    assert!(committed.success, "{:?}", committed.error);
    assert!(pushed.success, "{:?}", pushed.error);
    assert!(status.has_upstream);
    assert_eq!((status.ahead_count, status.behind_count), (0, 0));
    assert_eq!(remote_log, "Phone <phone@example.com> Add plans\n");
}

#[test]
fn cloning_an_empty_remote_leaves_no_master_branch_config() {
    let (_remote_dir, url) = bare_remote();
    let workspace = TestWorkspace::with_libgit();

    let cloned = clone_into(&workspace, &url);
    let config = git2::Config::open(&workspace.root().join(".git/config")).expect("config");

    crate::test_support::save_text_artifact(
        "cloning_an_empty_remote_leaves_no_master_branch_config",
        &workspace.read(".git/config"),
    );
    assert_eq!(cloned, Ok(()));
    for key in ["branch.master.remote", "branch.master.merge"] {
        assert!(config.get_string(key).is_err(), "{key} is set");
    }
}

#[test]
fn cloning_a_remote_checks_out_its_pages_and_tracks_its_branch() {
    let (_remote_dir, url) = bare_remote();
    let desk = TestWorkspace::new();
    git_cli(desk.root(), &["init", "-q", "-b", "main"]);
    desk.write("Home.md", "# Home\n\nfrom the desk\n");
    git_cli(desk.root(), &["add", "-A"]);
    git_cli(desk.root(), &["commit", "-q", "-m", "Home"]);
    git_cli(desk.root(), &["push", "-q", &url, "main"]);
    let workspace = TestWorkspace::with_libgit();

    let cloned = clone_into(&workspace, &url);
    let status = crate::git::get_status(workspace.root());
    let author = crate::git::libgit::author(workspace.root());

    workspace.save_artifact("cloning_a_remote_checks_out_its_pages_and_tracks_its_branch");
    assert_eq!(cloned, Ok(()));
    assert_eq!(workspace.read("Home.md"), "# Home\n\nfrom the desk\n");
    assert_eq!(status.current_branch.as_deref(), Some("main"));
    assert!(status.has_upstream);
    assert_eq!(
        (
            status.ahead_count,
            status.behind_count,
            status.changed_count
        ),
        (0, 0, 0)
    );
    assert_eq!(author, Some(phone()));
}

#[test]
fn cloning_refuses_a_folder_that_is_not_empty() {
    let (_remote_dir, url) = bare_remote();
    let workspace = TestWorkspace::with_libgit();
    workspace.write("Notes.md", "# Notes\n");

    let cloned = clone_into(&workspace, &url);

    assert_eq!(
        cloned,
        Err(crate::git::libgit::FOLDER_NOT_EMPTY.to_string())
    );
    assert_eq!(workspace.tree(), ["Notes.md"]);
    assert_eq!(
        workspace
            .state()
            .key_store
            .get(crate::git::libgit::TOKEN_ID),
        Ok(None)
    );
}

#[test]
fn a_pull_refused_by_a_fast_forward_only_setting_says_how_to_allow_it() {
    let (_remote_dir, url) = bare_remote();
    let desk = TestWorkspace::new();
    let laptop = TestWorkspace::new();
    git_cli(desk.root(), &["init", "-q", "-b", "main"]);
    git_cli(desk.root(), &["commit", "-q", "--allow-empty", "-m", "one"]);
    git_cli(desk.root(), &["remote", "add", "origin", &url]);
    git_cli(desk.root(), &["push", "-q", "-u", "origin", "main"]);
    git_cli(laptop.root(), &["clone", "-q", &url, "."]);
    git_cli(desk.root(), &["commit", "-q", "--allow-empty", "-m", "two"]);
    git_cli(desk.root(), &["push", "-q"]);
    git_cli(
        laptop.root(),
        &["commit", "-q", "--allow-empty", "-m", "three"],
    );
    git_cli(laptop.root(), &["config", "pull.ff", "only"]);

    let state = laptop.state();
    let pulled = crate::git::pull(laptop.root(), false, state.key_store.as_ref());

    crate::test_support::save_text_artifact(
        "a_pull_refused_by_a_fast_forward_only_setting_says_how_to_allow_it",
        &format!("{pulled:?}"),
    );
    assert_eq!(
        pulled,
        Err("Could not sync: your Git settings allow only fast-forward pulls. Run git config pull.ff true in the workspace folder, then sync again.".to_string())
    );
}

#[test]
fn tampered_swapped_or_foreign_blobs_fail_to_open() {
    let key = crate::vault::Key::generate();
    let blob = crate::vault::seal(&key, "files/abc", b"secret");
    let mut tampered = blob.clone();
    let last = tampered.len() - 1;
    tampered[last] ^= 1;

    crate::test_support::save_text_artifact(
        "tampered_swapped_or_foreign_blobs_fail_to_open",
        &format!("blob {blob:02x?}\ntampered {tampered:02x?}"),
    );
    assert!(crate::vault::open(&key, "files/abc", &tampered).is_err());
    assert!(crate::vault::open(&key, "files/xyz", &blob).is_err());
    assert!(crate::vault::open(&crate::vault::Key::generate(), "files/abc", &blob).is_err());
    assert!(crate::vault::open(&key, "files/abc", &blob[..10]).is_err());
}

#[test]
fn the_app_folders_are_named_by_the_bundle_identifier() {
    let config: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri.conf.json");

    assert_eq!(config["identifier"], crate::app_dirs::IDENTIFIER);
}

#[test]
fn page_writes_wait_for_running_git_work() {
    let workspace = TestWorkspace::new();
    workspace.write("Secret.md", "# Secret\n");
    workspace.write("Old.md", "# Old\n");
    let state = workspace.state();
    let handle = workspace.handle().clone();

    let held = state.git_lock.lock().expect("git lock");
    let waited = std::thread::scope(|s| {
        let save = s.spawn(|| {
            tauri::async_runtime::block_on(crate::commands::pages::save_page(
                handle.clone(),
                "Secret".to_string(),
                "# Diary\n".to_string(),
                state.clone(),
            ))
        });
        let delete = s.spawn(|| {
            tauri::async_runtime::block_on(crate::commands::pages::delete_page(
                "Old".to_string(),
                state.clone(),
            ))
        });
        std::thread::sleep(std::time::Duration::from_millis(500));
        let waited = !save.is_finished() && !delete.is_finished();
        drop(held);
        save.join().expect("save thread").expect("save_page");
        delete.join().expect("delete thread").expect("delete_page");
        waited
    });

    assert!(waited, "a page write ran while git work held the lock");
    assert_eq!(workspace.tree(), ["Diary.md"]);
}

#[test]
fn a_folder_from_a_second_launch_reaches_the_window_only_once_it_listens() {
    use std::sync::{Arc, Mutex};
    use tauri::Listener;
    let workspace = TestWorkspace::new();
    let emitted = Arc::new(Mutex::new(Vec::<String>::new()));
    let sink = emitted.clone();
    workspace
        .handle()
        .listen_any("set-workspace", move |event| {
            sink.lock()
                .expect("events")
                .push(event.payload().to_string())
        });
    workspace.write("not-a-folder", "");
    let unusable = workspace.root().join("not-a-folder/Other");

    crate::workspace::open_from_launch(workspace.handle(), &workspace.state(), &unusable);
    assert!(
        emitted.lock().expect("events").is_empty(),
        "the folder was sent to a window that was not listening yet"
    );

    let shown = crate::commands::workspace::main_window_ready(workspace.state());
    assert_eq!(
        shown.workspace,
        Some(workspace.root().to_string_lossy().into_owned())
    );
    let other = tempfile::TempDir::new().expect("other folder");
    crate::workspace::open_from_launch(workspace.handle(), &workspace.state(), other.path());
    assert_eq!(
        *emitted.lock().expect("events"),
        [serde_json::to_string(&other.path().to_string_lossy()).expect("json")]
    );
    assert_eq!(
        workspace.state().require_workspace().expect("workspace"),
        workspace.root()
    );
}

#[test]
fn a_move_reports_the_pages_whose_links_could_not_be_updated() {
    use std::sync::{Arc, Mutex};
    use tauri::Listener;
    let workspace = TestWorkspace::new();
    workspace.write("Trip.md", "# Trip\n");
    workspace.write("Index.md", "# Index\n\n[Trip](Trip.md)\n");
    workspace.write("Other.md", "# Other\n\n[Trip](Trip.md)\n");
    workspace.write("Archive.md", "# Archive\n");
    let emitted = Arc::new(Mutex::new(Vec::<String>::new()));
    let sink = emitted.clone();
    workspace
        .handle()
        .listen_any("links-not-updated", move |event| {
            sink.lock()
                .expect("events")
                .push(event.payload().to_string())
        });
    let index = workspace.root().join("Index.md");
    let set_readonly = |readonly: bool| {
        let mut permissions = std::fs::metadata(&index).expect("index").permissions();
        permissions.set_readonly(readonly);
        std::fs::set_permissions(&index, permissions).expect("set permissions");
    };

    set_readonly(true);
    let moved = move_page(&workspace, "Trip", "Archive");
    set_readonly(false);

    workspace.save_artifact("a_move_reports_the_pages_whose_links_could_not_be_updated");
    assert_eq!(moved, "Archive/Trip");
    assert_eq!(workspace.read("Index.md"), "# Index\n\n[Trip](Trip.md)\n");
    assert_eq!(
        workspace.read("Other.md"),
        "# Other\n\n[Trip](Archive/Trip.md)\n"
    );
    assert_eq!(*emitted.lock().expect("events"), [r#"["Index"]"#]);
}

#[test]
fn app_git_work_holds_the_workspace_lock_the_cli_waits_on() {
    let workspace = TestWorkspace::new();
    std::fs::create_dir_all(workspace.root().join(".git")).expect("git dir");
    let lock_path = workspace.root().join(".git/aether-lock");

    let taken_by_another = tauri::async_runtime::block_on(crate::commands::git::with_git(
        &workspace.state(),
        move || {
            let other = std::fs::File::options()
                .create(true)
                .truncate(false)
                .write(true)
                .open(&lock_path)
                .expect("open lock");
            other.try_lock().is_err()
        },
    ))
    .expect("with_git");

    assert!(taken_by_another);
}

#[test]
fn the_page_list_matches_the_shared_contract_the_fake_backend_checks() {
    #[derive(serde::Deserialize)]
    struct Listed {
        id: String,
        title: String,
        preview: String,
    }
    #[derive(serde::Deserialize)]
    struct Contract {
        files: std::collections::BTreeMap<String, String>,
        pages: Vec<Listed>,
    }
    let contract: Contract =
        serde_json::from_str(include_str!("pages/listed_pages.json")).expect("contract");
    let workspace = TestWorkspace::new();
    for (rel, content) in &contract.files {
        workspace.write(rel, content);
    }

    let ignored = crate::settings::ignored_dirs(workspace.root());
    let mut listed: Vec<(String, String, String)> = crate::pages::list(workspace.root(), &ignored)
        .into_iter()
        .map(|page| (page.id, page.title, page.preview))
        .collect();
    listed.sort();

    let expected: Vec<(String, String, String)> = contract
        .pages
        .into_iter()
        .map(|page| (page.id, page.title, page.preview))
        .collect();
    assert_eq!(listed, expected);
}

#[test]
fn a_page_opened_from_a_launch_reaches_the_window_only_once_it_listens() {
    use std::sync::{Arc, Mutex};
    use tauri::Listener;
    let workspace = TestWorkspace::new();
    let emitted = Arc::new(Mutex::new(Vec::<String>::new()));
    let sink = emitted.clone();
    workspace.handle().listen_any("select-page", move |event| {
        sink.lock()
            .expect("events")
            .push(event.payload().to_string())
    });

    crate::window::select_page(workspace.handle(), "Plan");
    assert!(
        emitted.lock().expect("events").is_empty(),
        "the page was sent to a window that was not listening yet"
    );

    let ready = crate::commands::workspace::main_window_ready(workspace.state());
    assert_eq!(
        ready.workspace,
        Some(workspace.root().to_string_lossy().into_owned())
    );
    assert_eq!(ready.page.as_deref(), Some("Plan"));

    crate::window::select_page(workspace.handle(), "Diary");
    assert_eq!(*emitted.lock().expect("events"), ["\"Diary\""]);
    let again = crate::commands::workspace::main_window_ready(workspace.state());
    assert_eq!(again.page, None);
}

#[test]
fn a_preview_opened_before_the_main_window_loads_is_focused_again_once_it_has() {
    let workspace = TestWorkspace::new();
    crate::window::focus_after_main_loads(workspace.handle(), "preview-a");
    assert_eq!(
        crate::window::main_page_loaded(workspace.handle()).as_deref(),
        Some("preview-a")
    );

    crate::window::focus_after_main_loads(workspace.handle(), "preview-b");
    assert_eq!(crate::window::main_page_loaded(workspace.handle()), None);
}

#[test]
fn settings_files_read_the_way_the_shared_contract_the_fake_backend_checks_says() {
    #[derive(serde::Deserialize)]
    struct Case {
        file: String,
        settings: Option<serde_json::Value>,
    }
    let cases: Vec<Case> =
        serde_json::from_str(include_str!("settings_files.json")).expect("contract");
    for case in cases {
        let workspace = TestWorkspace::new();
        workspace.write(".aether/settings.json", &case.file);
        let read = crate::settings::update(workspace.root(), |_| {})
            .ok()
            .map(|settings| serde_json::to_value(settings).expect("settings json"));
        assert_eq!(read, case.settings, "reading {}", case.file);
    }
}

#[test]
fn new_pages_are_named_the_way_the_shared_contract_the_fake_backend_checks_says() {
    #[derive(serde::Deserialize)]
    struct Case {
        files: std::collections::BTreeMap<String, String>,
        parent: Option<String>,
        title: Option<String>,
        result: serde_json::Value,
    }
    let cases: Vec<Case> =
        serde_json::from_str(include_str!("pages/new_page_names.json")).expect("contract");
    for case in cases {
        let workspace = TestWorkspace::new();
        for (rel, content) in &case.files {
            workspace.write(rel, content);
        }
        let ignored = crate::settings::ignored_dirs(workspace.root());
        let (root, parent) = (workspace.root(), case.parent.as_deref());
        let created = match &case.title {
            Some(title) => crate::pages::create_titled(root, &ignored, parent, title),
            None => crate::pages::create_from_template(root, &ignored, parent, None),
        };
        let result = match created {
            Ok(page) => serde_json::json!({ "id": page.id, "title": page.title }),
            Err(e) => serde_json::json!({ "error": e.to_string() }),
        };
        assert_eq!(result, case.result, "creating in {:?}", case.parent);
    }
}

#[test]
fn a_page_picked_from_search_ranks_first_for_that_query_and_keeps_its_history_through_a_rename() {
    use crate::commands::pages::{rank_pages, record_page_open, save_page};
    let workspace = TestWorkspace::new();
    workspace.write("Daily notes.md", "# Daily notes\n");
    workspace.write("Design notes.md", "# Design notes\n");
    workspace.write("Dinner notes.md", "# Dinner notes\n");
    let handle = || workspace.handle().clone();
    let ranked = |query: &str| -> Vec<String> {
        run(rank_pages(handle(), query.into(), 10, workspace.state()))
            .expect("rank_pages")
            .into_iter()
            .map(|page| page.id)
            .collect()
    };
    let before = ranked("dn");

    run(record_page_open(
        handle(),
        "Dinner notes".into(),
        Some("dn".into()),
    ))
    .expect("record");
    let after = ranked("dn");
    run(save_page(
        handle(),
        "Dinner notes".into(),
        "# Supper notes\n".into(),
        workspace.state(),
    ))
    .expect("rename");
    run(crate::commands::pages::list_pages(
        handle(),
        workspace.state(),
    ))
    .expect("list");
    let recent = ranked("");

    assert_ne!(before[0], "Dinner notes");
    assert_eq!(after[0], "Dinner notes");
    assert_eq!(recent, ["Supper notes"]);
}

#[test]
fn a_plain_save_returns_the_new_preview_and_search_ranking_shows_it_without_listing_again() {
    use crate::commands::pages::{list_pages, rank_pages, save_page};
    let workspace = TestWorkspace::new();
    workspace.write("Plan.md", "# Plan\n\nOld words\n");
    let handle = || workspace.handle().clone();
    run(list_pages(handle(), workspace.state())).expect("list");

    let saved = run(save_page(
        handle(),
        "Plan".into(),
        "# Plan\n\nNew words\n".into(),
        workspace.state(),
    ))
    .expect("save");
    let ranked = run(rank_pages(handle(), "plan".into(), 10, workspace.state())).expect("rank");

    assert_eq!(saved.preview, "New words");
    assert_eq!(ranked[0].preview, "New words");
}
