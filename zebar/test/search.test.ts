import { describe, expect, test } from 'bun:test';
import { rank } from '../src/launcher/search';

const order = (query: string, usage: Record<string, number> = {}) => {
  const items = [
    { key: 'cmd:clear', title: 'Clear clipboard history', deletes: true },
    { key: 'cmd:list', title: 'Clipboard history' },
  ];
  return rank(items, query, usage).map(row => row.item.key);
};

describe('a command that deletes something', () => {
  test('comes after one that fits as well', () => {
    expect(order('history')).toEqual(['cmd:list', 'cmd:clear']);
    expect(order('clip')).toEqual(['cmd:list', 'cmd:clear']);
  });

  test('does not climb by being used often', () => {
    expect(order('clip', { 'cmd:clear': 20 })).toEqual(['cmd:list', 'cmd:clear']);
  });

  test('is first when its own word is typed', () => {
    expect(order('clear')[0]).toBe('cmd:clear');
  });
});
