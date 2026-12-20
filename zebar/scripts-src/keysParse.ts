/** Line parser for the `keybindings:` block of the GlazeWM config (used by keys.ts and the preview). */
export type Item = { keys: string[]; commands: string[] };
export type Section = { title: string; items: Item[] };

/** `['a', 'b c']` → ['a', 'b c'] (single- or double-quoted YAML flow list). */
function listOf(text: string): string[] {
  const values: string[] = [];
  for (const match of text.matchAll(/'((?:[^']|'')*)'|"((?:[^"\\]|\\.)*)"/g)) {
    values.push(match[1] !== undefined ? match[1].replace(/''/g, "'") : match[2]);
  }
  return values;
}

export function parse(yaml: string): Section[] {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex(line => /^keybindings:\s*$/.test(line));
  if (start < 0) return [];

  const sections: Section[] = [];
  let section: Section = { title: 'Lainnya', items: [] };
  let item: Item | null = null;

  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break; // next top-level key
    const header = line.match(/^\s*#\s*---\s*(.+?)\s*---/);
    if (header) {
      if (section.items.length) sections.push(section);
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
    if (bindings && item) item.keys = listOf(bindings[1]);
  }
  if (section.items.length) sections.push(section);
  return sections.map(s => ({ ...s, items: s.items.filter(i => i.keys.length) }));
}
