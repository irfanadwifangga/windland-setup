// @bun
// scripts-src/keys.ts
import { existsSync, readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

// scripts-src/keysParse.ts
function listOf(text) {
  const values = [];
  for (const match of text.matchAll(/'((?:[^']|'')*)'|"((?:[^"\\]|\\.)*)"/g)) {
    values.push(match[1] !== undefined ? match[1].replace(/''/g, "'") : match[2]);
  }
  return values;
}
function parse(yaml) {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex((line) => /^keybindings:\s*$/.test(line));
  if (start < 0)
    return [];
  const sections = [];
  let section = { title: "Lainnya", items: [] };
  let item = null;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line))
      break;
    const header = line.match(/^\s*#\s*---\s*(.+?)\s*---/);
    if (header) {
      if (section.items.length)
        sections.push(section);
      section = { title: header[1], items: [] };
      continue;
    }
    const commands = line.match(/^\s*-\s*commands:\s*(\[.*\])/);
    if (commands) {
      item = { keys: [], commands: listOf(commands[1]) };
      section.items.push(item);
      continue;
    }
    const bindings = line.match(/^\s*bindings:\s*(\[.*\])/);
    if (bindings && item)
      item.keys = listOf(bindings[1]);
  }
  if (section.items.length)
    sections.push(section);
  return sections.map((s) => ({ ...s, items: s.items.filter((i) => i.keys.length) }));
}

// scripts-src/keys.ts
function print(value) {
  process.stdout.write(JSON.stringify(value));
  process.exit(0);
}
var path = process.env.WINDLAND_GLAZEWM_CONFIG ?? process.env.GLAZEWM_CONFIG_PATH ?? join(homedir(), ".glzr", "glazewm", "config.yaml");
if (process.argv[2] !== "list")
  print({ ok: false, error: "unknown action" });
if (!existsSync(path))
  print({ ok: false, error: "no-config" });
try {
  print({ ok: true, sections: parse(readFileSync(path, "utf8")) });
} catch (error) {
  print({ ok: false, error: error.message });
}
