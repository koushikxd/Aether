use super::{shown_title, text::plain_line};
use crate::page_cache::Stamp;
use crate::paths::{leaf_of, page_file, page_files};
use crate::relink::{links, LinkTo};
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

const LISTED: usize = 200;
const SHOWN_BEFORE_LINK: usize = 40;
const SHOWN_LINE: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Backlink {
    pub id: String,
    pub title: String,
    pub line: String,
}

#[derive(Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Backlinks {
    pub total: usize,
    pub pages: Vec<Backlink>,
}

struct LinkLine {
    to: LinkTo,
    line: String,
}

struct LinkingPage {
    stamp: Stamp,
    title: String,
    links: Vec<LinkLine>,
}

#[derive(Default)]
pub struct LinkIndex {
    pages: HashMap<String, LinkingPage>,
}

impl LinkIndex {
    fn refresh(&mut self, root: &Path, ignored: &[String]) {
        let mut fresh = HashMap::with_capacity(self.pages.len());
        for (id, entry) in page_files(root, ignored) {
            let Ok(metadata) = entry.metadata() else {
                continue;
            };
            let stamp = Stamp::of(&metadata);
            let page = match self.pages.remove(&id) {
                Some(known) if known.stamp == stamp => known,
                _ => {
                    let Ok(markdown) = std::fs::read_to_string(entry.path()) else {
                        continue;
                    };
                    LinkingPage {
                        stamp,
                        title: shown_title(&markdown),
                        links: link_lines(&markdown, &page_file(&id)),
                    }
                }
            };
            fresh.insert(id, page);
        }
        self.pages = fresh;
    }
}

fn link_lines(markdown: &str, page_path: &str) -> Vec<LinkLine> {
    links(markdown, page_path)
        .into_iter()
        .map(|link| {
            let start = markdown[..link.at.start].rfind('\n').map_or(0, |i| i + 1);
            let end = markdown[link.at.start..]
                .find('\n')
                .map_or(markdown.len(), |i| link.at.start + i);
            LinkLine {
                to: link.to,
                line: line_around(
                    &plain_line(&markdown[start..end]),
                    &plain_line(&markdown[link.at]),
                ),
            }
        })
        .collect()
}

fn line_around(line: &str, link: &str) -> String {
    let link_start = line.find(link).unwrap_or(0);
    let start = line[..link_start]
        .char_indices()
        .rev()
        .nth(SHOWN_BEFORE_LINK)
        .map_or(0, |(near, _)| {
            line[near..link_start]
                .find(' ')
                .map_or(near, |space| near + space + 1)
        });
    let shown = line[start..].chars().take(SHOWN_LINE);
    if start == 0 {
        shown.collect()
    } else {
        std::iter::once('…').chain(shown).collect()
    }
}

pub fn backlinks(root: &Path, ignored: &[String], index: &mut LinkIndex, id: &str) -> Backlinks {
    index.refresh(root, ignored);
    let path = page_file(id);
    let title = index
        .pages
        .get(id)
        .map_or(leaf_of(id), |page| &page.title)
        .to_lowercase();
    let links_here = |link: &&LinkLine| match &link.to {
        LinkTo::Path(to) => *to == path,
        LinkTo::Title(to) => *to == title,
    };
    let mut found: Vec<Backlink> = index
        .pages
        .iter()
        .filter(|(from, _)| *from != id)
        .filter_map(|(from, page)| {
            let link = page.links.iter().find(links_here)?;
            Some(Backlink {
                id: from.clone(),
                title: page.title.clone(),
                line: link.line.clone(),
            })
        })
        .collect();
    found.sort_by_cached_key(|page| (page.title.to_lowercase(), page.id.clone()));
    let total = found.len();
    found.truncate(LISTED);
    Backlinks {
        total,
        pages: found,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TestWorkspace;
    use tauri::async_runtime::block_on;

    fn linking(workspace: &TestWorkspace, id: &str) -> Vec<Backlink> {
        block_on(crate::commands::pages::list_backlinks(
            workspace.handle().clone(),
            id.into(),
            workspace.state(),
        ))
        .expect("list_backlinks")
        .pages
    }

    fn lines(workspace: &TestWorkspace, id: &str) -> Vec<(String, String)> {
        linking(workspace, id)
            .into_iter()
            .map(|link| (link.id, link.line))
            .collect()
    }

    fn ids(workspace: &TestWorkspace, id: &str) -> Vec<String> {
        linking(workspace, id)
            .into_iter()
            .map(|link| link.id)
            .collect()
    }

    fn pair(id: &str, line: &str) -> (String, String) {
        (id.into(), line.into())
    }

    #[test]
    fn markdown_links_and_wikilinks_list_their_page_and_line() {
        let workspace = TestWorkspace::new();
        workspace.write("Work/Road map.md", "# Road **map**\n");
        workspace.write(
            "Alpha.md",
            "# The *alpha*\n\nIntro\n\n- [ ] Read the **[plan](Work/Road%20map.md#next)** today\n",
        );
        workspace.write("Work/Beta.md", "# Beta\n\nSee [[road MAP]] first.\n");
        workspace.write(
            "Work/Gamma.md",
            "# Gamma\n\n[it][ref]\n\n[ref]: <Road map.md>\n",
        );
        workspace.write(
            "Work/Other.md",
            "# Other\n\n[Alpha](../Alpha.md) [[Beta]]\n",
        );

        let found = linking(&workspace, "Work/Road map");

        assert_eq!(
            found,
            [
                Backlink {
                    id: "Work/Beta".into(),
                    title: "Beta".into(),
                    line: "See road MAP first.".into(),
                },
                Backlink {
                    id: "Work/Gamma".into(),
                    title: "Gamma".into(),
                    line: "[it][ref]".into(),
                },
                Backlink {
                    id: "Alpha".into(),
                    title: "The alpha".into(),
                    line: "Read the plan today".into(),
                },
            ]
        );
    }

    #[test]
    fn code_images_web_links_and_the_page_itself_are_not_backlinks() {
        let workspace = TestWorkspace::new();
        workspace.write("Plan.md", "# Plan\n\n[me](Plan.md) [[Plan]]\n");
        workspace.write(
            "Code.md",
            "# Code\n\n`[a](Plan.md)` and `[[Plan]]`\n\n```\n[a](Plan.md)\n[[Plan]]\n```\n",
        );
        workspace.write(
            "Web.md",
            "# Web\n\n![a](Plan.md) [b](https://x.com/Plan.md) [c](/Plan.md) [d](Plan)\n",
        );

        assert_eq!(ids(&workspace, "Plan"), Vec::<String>::new());
    }

    #[test]
    fn a_page_that_links_twice_is_listed_once_with_its_first_line() {
        let workspace = TestWorkspace::new();
        workspace.write("Plan.md", "# Plan\n");
        workspace.write("Home.md", "# Home\n\nfirst [[Plan]]\n\nthen [p](Plan.md)\n");

        assert_eq!(lines(&workspace, "Plan"), [pair("Home", "first Plan")]);
    }

    #[test]
    fn a_long_line_is_cut_to_the_words_around_the_link() {
        let workspace = TestWorkspace::new();
        workspace.write("Plan.md", "# Plan\n");
        let (before, after) = ("früh ".repeat(60), " spät".repeat(60));
        workspace.write(
            "Home.md",
            &format!("# Home\n\n{before}[Plan](Plan.md){after}\n"),
        );

        let found = lines(&workspace, "Plan");

        assert!(found[0].1.starts_with("…früh "), "{found:?}");
        assert!(found[0].1.contains("früh Plan spät"), "{found:?}");
        assert!(found[0].1.chars().count() <= SHOWN_LINE + 1);
    }

    #[test]
    fn a_page_with_very_many_backlinks_lists_the_first_and_counts_all() {
        let workspace = TestWorkspace::new();
        workspace.write("Hub.md", "# Hub\n");
        for n in 0..LISTED + 5 {
            workspace.write(&format!("{n:03}.md"), &format!("# {n:03}\n\n[[Hub]]\n"));
        }

        let found = backlinks(workspace.root(), &[], &mut LinkIndex::default(), "Hub");

        assert_eq!(found.total, LISTED + 5);
        assert_eq!(found.pages.len(), LISTED);
        assert_eq!(found.pages[0].id, "000");
    }

    #[test]
    fn a_bare_page_has_backlinks() {
        let workspace = TestWorkspace::new();
        workspace.write("Area/Note.md", "# Note\n");
        workspace.write("Home.md", "# Home\n\n[[area]]\n");
        workspace.write("Work.md", "# Work\n\n[a](Area.md)\n");

        assert_eq!(ids(&workspace, "Area"), ["Home", "Work"]);
    }

    #[test]
    fn the_list_follows_outside_edits_renames_moves_deletes_and_restores() {
        let workspace = TestWorkspace::new();
        let app = || workspace.handle().clone();
        let state = || workspace.state();
        workspace.write("Plan.md", "# Plan\n");
        workspace.write("Home.md", "# Home\n\n[Plan](Plan.md)\n");
        assert_eq!(lines(&workspace, "Plan"), [pair("Home", "Plan")]);

        std::fs::write(
            workspace.root().join("Home.md"),
            "# Home\n\nnow [Plan](Plan.md)\n",
        )
        .expect("edit outside the app");
        assert_eq!(lines(&workspace, "Plan"), [pair("Home", "now Plan")]);

        block_on(crate::commands::pages::save_page(
            app(),
            "Plan".into(),
            "# Road map\n".into(),
            state(),
        ))
        .expect("rename");
        assert_eq!(
            lines(&workspace, "Road map"),
            [pair("Home", "now Road map")]
        );

        workspace.write("Work.md", "# Work\n");
        block_on(crate::commands::pages::move_page(
            app(),
            "Home".into(),
            "Work".into(),
            state(),
        ))
        .expect("move");
        assert_eq!(ids(&workspace, "Road map"), ["Work/Home"]);

        let key = block_on(crate::commands::pages::delete_page(
            "Work/Home".into(),
            state(),
        ))
        .expect("delete")
        .expect("archive key");
        assert_eq!(ids(&workspace, "Road map"), Vec::<String>::new());

        block_on(crate::commands::pages::restore_archived_page(key, state())).expect("restore");
        assert_eq!(ids(&workspace, "Road map"), ["Work/Home"]);
    }
}
