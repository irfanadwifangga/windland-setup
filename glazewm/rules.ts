// The `set-floating` window rules from config.yaml, so scripts can tell "floats because of a
// rule" (WezTerm, Steam, ...) from "floated by hand". A small line parser for the shape used
// in this repo: `- window_process: { equals|regex|...: '...' }`, more fields on the following
// lines belong to the same matcher (all must match), like GlazeWM itself.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Node } from './ipc';

type Field = 'window_process' | 'window_class' | 'window_title';
type Check = { field: Field; op: string; value: string };
const FIELDS: Record<Field, keyof Node> = {
  window_process: 'processName',
  window_class: 'className',
  window_title: 'title',
};

export function floatingRules(yaml: string): Check[][] {
  const matchers: Check[][] = [];
  let section = '';
  let floating = false;
  for (const line of yaml.split(/\r?\n/)) {
    const top = line.match(/^([a-z_]+):/);
    if (top) section = top[1];
    if (section !== 'window_rules') continue;
    const commands = line.match(/^\s*-\s*commands:\s*\[(.*)\]/);
    if (commands) {
      floating = /'set-floating\b/.test(commands[1]);
      continue;
    }
    const check = line.match(/^(\s*)(-\s+)?(window_process|window_class|window_title):\s*\{\s*(\w+):\s*'([^']*)'\s*\}/);
    if (!check || !floating) continue;
    const entry: Check = { field: check[3] as Field, op: check[4], value: check[5] };
    if (check[2] || matchers.length === 0) matchers.push([entry]);
    else matchers[matchers.length - 1].push(entry);
  }
  return matchers;
}

function passes(win: Node, { field, op, value }: Check) {
  const actual = String(win[FIELDS[field]] ?? '');
  switch (op) {
    case 'equals': return actual === value;
    case 'not_equals': return actual !== value;
    case 'includes': return actual.includes(value);
    case 'regex': return new RegExp(value).test(actual);
    case 'not_regex': return !new RegExp(value).test(actual);
    default: return false;
  }
}

export function loadFloatingRules(): Check[][] {
  const configDir = process.env.GLAZEWM_CONFIG_PATH ? join(process.env.GLAZEWM_CONFIG_PATH, '..') : join(homedir(), '.glzr', 'glazewm');
  try {
    return floatingRules(readFileSync(join(configDir, 'config.yaml'), 'utf8'));
  } catch {
    return [];
  }
}

export const floatsByRule = (win: Node, rules: Check[][]) => rules.some((matcher) => matcher.every((check) => passes(win, check)));
