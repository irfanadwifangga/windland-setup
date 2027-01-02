import { useEffect, useRef, useState } from 'react';
import { spawnScript } from '../shared/scripts';

/** A file that a row stands for. */
export interface RowFile {
  id: string;
  name: string;
  /** What sort of file it is (shared/fileKinds.ts). */
  kind: string;
}

/** What files look like: their id to a data: address. */
export type Pictures = Record<string, string>;

/** While you type, each pause is a new search: ask only for what stays on screen. */
const WAIT_MS = 120;

/** Windows has a picture of it. */
export const isPicture = ({ kind }: RowFile) => kind === 'image' || kind === 'video';
/** Or may have one: for a PDF that depends on the program you read them with (helper/src/pictures.rs). */
export const mayHavePicture = (file: RowFile) => isPicture(file) || /\.pdf$/i.test(file.name);

/**
 * What the photos, videos and PDFs in the list look like. `lists` says which ones to ask for, each
 * the words after `windland launcher pictures` ("downloads", "files 6a7067"). They come one by
 * one, and stay known until the launcher closes. `holds`: other files are in a list once this
 * changes, so it is asked again.
 */
export function usePictures(lists: string[], isOpen: boolean, holds = ''): Pictures {
  const [pictures, setPictures] = useState<Pictures>({});
  const asked = useRef(new Set<string>());
  const held = useRef(holds);

  useEffect(() => {
    if (isOpen) return;
    asked.current.clear();
    setPictures({});
  }, [isOpen]);

  const wanted = lists.join('\n');
  useEffect(() => {
    if (held.current !== holds) asked.current.clear();
    held.current = holds;
    if (!wanted) return;
    const running: (() => unknown)[] = [];
    let current = true;
    const id = window.setTimeout(() => {
      for (const list of wanted.split('\n')) {
        if (asked.current.has(list)) continue;
        asked.current.add(list);
        let isDone = false;
        const show = (line: { ok: boolean; id?: string; url?: string }) => {
          const { id, url } = line;
          if (id && url) setPictures(known => ({ ...known, [id]: url }));
        };
        void spawnScript('launcher', ['pictures', ...list.split(' ')], show, () => (isDone = true))
          .then(({ kill }) => {
            const stop = () => {
              if (isDone) return;
              asked.current.delete(list); // not all of them have come
              return Promise.resolve(kill()).catch(() => {});
            };
            if (current) running.push(stop);
            else void stop();
          })
          .catch(() => asked.current.delete(list));
      }
    }, WAIT_MS);
    return () => {
      current = false;
      window.clearTimeout(id);
      for (const stop of running) void stop();
    };
  }, [wanted, holds]);

  return pictures;
}
