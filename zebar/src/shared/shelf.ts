import { useCallback, useEffect, useRef, useState } from 'react';
import { events, withBus } from './events';
import type { FileAbout, Files } from './files';
import { runScript, spawnScript } from './scripts';

/** A file that lies on the shelf (helper/src/shelf.rs). */
export interface ShelfFile extends FileAbout {
  id: string;
}

const EVENT = 'windland:shelf';

/** In another widget: the helper has put something on the shelf, so the bar has to look again. */
export function shelfHasMore() {
  void events()
    .then(bus => bus?.emit(EVENT))
    .catch(() => {});
}

/** What you took out leaves after this long: until then you can take it somewhere else as well. */
const LEAVES_AFTER_MS = 30_000;
const BAR_HEARS_MS = 200;
/** Photos come one right after the other: look once for a few of them. */
const LOOK_AFTER_MS = 200;

type List = { ok: boolean; files?: ShelfFile[] };
type Line = { ok: false; error: string } | { ok: true; state: 'carried' | 'dropped' | 'back' };

/**
 * The files that you put down on the bar for a moment. `isOpen`: you are looking at them, so none
 * of them leaves.
 */
export function useShelf(isOpen: boolean) {
  const [files, setFiles] = useState<ShelfFile[]>([]);
  /** You have taken them somewhere. */
  const [taken, setTaken] = useState<string[]>([]);
  /** They hang on the mouse. */
  const [carried, setCarried] = useState<string[]>([]);
  const isBack = useRef(false);
  /** Already while the helper starts: the bar may hear of its own files before it hears from the helper. */
  const isCarrying = useRef(false);
  const asked = useRef(0);
  const answered = useRef(0);

  const ask = useCallback(async (...args: string[]) => {
    const turn = ++asked.current;
    const { files } = await runScript<List>('shelf', args).catch((): List => ({ ok: false }));
    // The answer to something that was asked later may have been faster.
    if (files && turn > answered.current) {
      answered.current = turn;
      setFiles(files);
    }
    return files ?? [];
  }, []);

  // At the start, and when you look: one may be gone from where it was.
  useEffect(() => void ask('list'), [isOpen, ask]);
  useEffect(() => {
    let soon = 0;
    const look = () => {
      soon = 0;
      void ask('list');
    };
    const stop = withBus(bus => bus.listen(EVENT, () => void (soon ||= window.setTimeout(look, LOOK_AFTER_MS))));
    return () => {
      stop();
      window.clearTimeout(soon);
    };
  }, [ask]);

  useEffect(() => {
    if (isOpen || taken.length === 0) return;
    const id = window.setTimeout(() => {
      setTaken([]);
      void ask('remove', ...taken);
    }, LEAVES_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [isOpen, taken, ask]);

  const add = useCallback(
    async (files: Files, count: number) => {
      const fresh = (await ask('add', ...files)).slice(0, count).map(file => file.id);
      setTaken(all => all.filter(id => !fresh.includes(id)));
    },
    [ask],
  );

  const remove = useCallback((ids: string[]) => void ask('remove', ...ids), [ask]);

  /** From here on the helper has the mouse, until you let go. */
  const carry = useCallback(
    (ids: string[]) => {
      if (isCarrying.current) return;
      isCarrying.current = true;
      isBack.current = false;
      let isOver = false;
      const end = () => {
        if (isOver) return; // the helper itself stays a little longer
        isOver = true;
        isCarrying.current = false;
        setCarried([]);
        void ask('list'); // somebody may have moved it away
      };
      const hear = (line: Line) => {
        if (line.ok && line.state === 'carried') return setCarried(ids);
        // The bar hears a moment later than the helper that they came down on it.
        if (line.ok && line.state === 'dropped') window.setTimeout(() => !isBack.current && setTaken(all => [...new Set([...all, ...ids])]), BAR_HEARS_MS);
        end();
      };
      void spawnScript<Line>('shelf', ['drag', ...ids], hear, end).catch(end);
    },
    [ask],
  );

  return {
    files,
    taken,
    carried,
    /** `count`: how many there are in `files`. */
    add,
    remove,
    carry,
    isCarrying: useCallback(() => isCarrying.current, []),
    /** They were let go over the bar itself, so nobody has them. */
    putBack: useCallback(() => void (isBack.current = true), []),
  };
}

export type Shelf = ReturnType<typeof useShelf>;
