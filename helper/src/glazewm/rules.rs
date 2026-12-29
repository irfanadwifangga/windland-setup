//! The `set-floating` window rules from config.yaml, so retile can tell "floats because of a
//! rule" (WezTerm, Steam, ...) from "floated by hand".
//!
//! A small line parser for the shape used in this repo, not a YAML parser:
//!   - commands: ["set-floating --centered"]
//!     match:
//!       - window_process: { equals: "CalculatorApp" }
//!       - window_title: { regex: "^Task Manager$" }
//!         window_class: { ... }     <- no dash: same matcher, all checks must pass
//!
//! Single and double quotes both work. (The Bun version only knew single quotes, so after the
//! config was reformatted to double quotes it silently found no rules at all.)

use regex::Regex;

use super::Node;

#[derive(Debug, Clone, Copy, PartialEq)]
enum Field {
    Process,
    Class,
    Title,
}

#[derive(Debug)]
struct Check {
    field: Field,
    op: Op,
}

#[derive(Debug)]
enum Op {
    Equals(String),
    NotEquals(String),
    Includes(String),
    Regex(Regex),
    NotRegex(Regex),
}

/// Each inner Vec is one matcher: all its checks must pass. Any matcher passing is enough.
#[derive(Debug, Default)]
pub struct FloatingRules {
    matchers: Vec<Vec<Check>>,
}

impl FloatingRules {
    /// Reads config.yaml; a missing or unreadable file means "no rules".
    pub fn load() -> Self {
        std::fs::read_to_string(super::config_path())
            .map(|yaml| Self::parse(&yaml))
            .unwrap_or_default()
    }

    pub fn parse(yaml: &str) -> Self {
        let commands_line = Regex::new(r"^\s*-\s*commands:\s*\[(.*)\]").unwrap();
        let check_line = Regex::new(
            r#"^\s*(-\s+)?(window_process|window_class|window_title):\s*\{\s*(\w+):\s*(?:'([^']*)'|"([^"]*)")\s*\}"#,
        )
        .unwrap();
        let top_level = Regex::new(r"^([a-z_]+):").unwrap();

        let mut matchers: Vec<Vec<Check>> = Vec::new();
        let mut section = String::new();
        let mut floating = false;

        for line in yaml.lines() {
            if let Some(found) = top_level.captures(line) {
                section = found[1].to_string();
            }
            if section != "window_rules" {
                continue;
            }
            if let Some(found) = commands_line.captures(line) {
                floating = found[1].contains("set-floating");
                continue;
            }
            let Some(found) = check_line.captures(line) else { continue };
            if !floating {
                continue;
            }
            let field = match &found[2] {
                "window_process" => Field::Process,
                "window_class" => Field::Class,
                _ => Field::Title,
            };
            // group 4 = single-quoted value, group 5 = double-quoted value
            let value = found.get(4).or(found.get(5)).map_or("", |m| m.as_str());
            let Some(op) = Op::new(&found[3], value) else { continue };
            let check = Check { field, op };

            let starts_new_matcher = found.get(1).is_some() || matchers.is_empty();
            if starts_new_matcher {
                matchers.push(vec![check]);
            } else if let Some(last) = matchers.last_mut() {
                last.push(check);
            }
        }
        FloatingRules { matchers }
    }

    pub fn len(&self) -> usize {
        self.matchers.len()
    }

    pub fn floats_by_rule(&self, window: &Node) -> bool {
        self.matchers.iter().any(|checks| checks.iter().all(|check| check.passes(window)))
    }
}

impl Op {
    /// None for an unknown operator or a regex Rust cannot compile: skip that check's matcher
    /// line rather than guessing.
    fn new(name: &str, value: &str) -> Option<Op> {
        Some(match name {
            "equals" => Op::Equals(value.to_string()),
            "not_equals" => Op::NotEquals(value.to_string()),
            "includes" => Op::Includes(value.to_string()),
            "regex" => Op::Regex(Regex::new(value).ok()?),
            "not_regex" => Op::NotRegex(Regex::new(value).ok()?),
            _ => return None,
        })
    }
}

impl Check {
    fn passes(&self, window: &Node) -> bool {
        let actual = match self.field {
            Field::Process => &window.process_name,
            Field::Class => &window.class_name,
            Field::Title => &window.title,
        };
        let actual = actual.as_deref().unwrap_or("");
        match &self.op {
            Op::Equals(value) => actual == value,
            Op::NotEquals(value) => actual != value,
            Op::Includes(value) => actual.contains(value.as_str()),
            Op::Regex(regex) => regex.is_match(actual),
            Op::NotRegex(regex) => !regex.is_match(actual),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const YAML: &str = r#"
window_rules:
  - commands: ["ignore"]
    match:
      - window_class: { regex: "^(UnityWndClass|UnrealWindow)$" }

  - commands: ["set-floating --centered"]
    match:
      - window_process: { equals: "CalculatorApp" }
      - window_title: { regex: "^Task Manager$" } # comment after
      - window_process: { equals: 'wezterm-gui' }
        window_title: { includes: 'nvim' }

keybindings:
  - commands: ["set-floating"]
    bindings: ["alt+v"]
"#;

    fn window(process: &str, title: &str) -> Node {
        Node {
            kind: "window".into(),
            process_name: Some(process.into()),
            title: Some(title.into()),
            ..Default::default()
        }
    }

    #[test]
    fn reads_only_set_floating_rules() {
        // the ignore rule and the keybinding are not floating rules
        assert_eq!(FloatingRules::parse(YAML).len(), 3);
    }

    #[test]
    fn matches_like_glazewm() {
        let rules = FloatingRules::parse(YAML);
        assert!(rules.floats_by_rule(&window("CalculatorApp", "Calculator")));
        assert!(rules.floats_by_rule(&window("Taskmgr", "Task Manager")));
        // a matcher with two lines needs both
        assert!(rules.floats_by_rule(&window("wezterm-gui", "nvim ~")));
        assert!(!rules.floats_by_rule(&window("wezterm-gui", "pwsh")));
        assert!(!rules.floats_by_rule(&window("Notion", "Notes")));
    }
}
