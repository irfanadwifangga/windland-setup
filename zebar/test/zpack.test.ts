import { expect, test } from 'bun:test';
import pack from '../zpack.json';

/** Zebar refuses every command that zpack.json does not allow, and the browser preview does not notice. */
function allowed(widget: string, command: string) {
  const { shellCommands } = pack.widgets.find(({ name }) => name === widget)!.privileges;
  return shellCommands.some(({ program, argsRegex }) => program === 'windland' && new RegExp(argsRegex).test(command));
}

const ID = '0123456789abcdef';
const COMMANDS = {
  bar: ['shelf list', 'shelf add paths 413a', `shelf remove ${ID}`, `shelf drag ${ID} ${ID}`, 'launcher pictures shelf', 'audio watch AIMP.exe', 'picked paths 413a', 'claude usage', 'claude watch', 'claude show 24816', 'lyrics find 41 42 212', 'windows watch'],
  toast: ['rain now id', 'devices watch', 'devices open E', 'idle seconds', 'launcher copy-text 68747470', `drive share ${ID}`, `result show ${ID}`],
  launcher: ['launcher sent', `launcher sent copy ${ID}`, `launcher sent show ${ID}`, `launcher sent forget ${ID}`, 'launcher downloads'],
};

test.each(Object.entries(COMMANDS))('the %s may run what it needs', (widget, commands) => {
  expect(commands.filter(command => !allowed(widget, command))).toEqual([]);
});

test('and nothing around it', () => {
  expect(['claude show', 'claude show 1 2', 'claude hook', 'claude usage watch', 'shelf drag', 'shelf drag paths 413a', 'shelf add copied', 'launcher pictures downloads'].filter(command => allowed('bar', command))).toEqual([]);
  expect(['rain now id extra', 'devices open E:\\secret', 'devices open', 'sent copy'].filter(command => allowed('toast', command))).toEqual([]);
  expect([`launcher sent copy ${ID} x`, 'launcher sent copy ../../a'].filter(command => allowed('launcher', command))).toEqual([]);
});
