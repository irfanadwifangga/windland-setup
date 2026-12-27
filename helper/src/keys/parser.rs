use serde::Serialize;

#[derive(Serialize)]
pub struct Section {
    pub title: String,
    pub items: Vec<Item>,
}

#[derive(Serialize)]
pub struct Item {
    pub keys: Vec<String>,
    pub commands: Vec<String>,
}

pub fn parse(yaml: &str) -> Vec<Section> {
    // start with a default group for items that have no header
    let mut sections = vec![Section {
        title: "Lainnya".to_string(),
        items: Vec::new(),
    }];
    let mut inside = false;

    for line in yaml.lines() {
        if line.starts_with("keybindings:") {
            inside = true;
            continue;
        }
        if !inside {
            continue;
        }
        if !line.is_empty() && !line.starts_with(' ') {
            break;
        }

        let text = line.trim();
        if let Some(title) = section_title(text) {
            sections.push(Section {
                title,
                items: Vec::new(),
            });
        } else if let Some(rest) = text.strip_prefix("- commands:") {
            if let Some(section) = sections.last_mut() {
                section.items.push(Item {
                    keys: Vec::new(),
                    commands: list_of(rest),
                });
            }
        } else if let Some(rest) = text.strip_prefix("bindings:")
            && let Some(section) = sections.last_mut()
            && let Some(item) = section.items.last_mut()
        {
            item.keys = list_of(rest);
        }
    }

    // drop items without keys, then drop empty sections
    for section in &mut sections {
        section.items.retain(|item| !item.keys.is_empty());
    }
    sections.retain(|section| !section.items.is_empty());

    sections
}

fn section_title(text: &str) -> Option<String> {
    // text = "# --- Apps ---"
    if let Some(rest) = text.strip_prefix("# ---")
        && let Some((title, _)) = rest.split_once("---")
    {
        return Some(title.trim().to_string());
    }
    None // not a header
}

fn list_of(text: &str) -> Vec<String> {
    text.split(['\'', '"'])
        .skip(1)
        .step_by(2)
        .map(|part| part.to_string())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_sections() {
        let yaml = r#"
keybindings:
  # --- Apps ---
  - commands: ['close']
    bindings: ['alt+q']
"#;

        let sections = parse(yaml);
        assert_eq!(sections.len(), 1);
        assert_eq!(sections[0].title, "Apps");
        assert_eq!(sections[0].items[0].keys, vec!["alt+q"]);
    }

    #[test]
    fn reads_quoted_values() {
        assert_eq!(list_of("['alt+h', 'alt+left']"), vec!["alt+h", "alt+left"]);
        assert_eq!(list_of(r#"["alt+q"]"#), vec!["alt+q"]);
    }

    #[test]
    fn reads_section_title() {
        assert_eq!(section_title("# --- Apps ---"), Some("Apps".to_string()));
        assert_eq!(section_title("# just a comment"), None);
    }
}
