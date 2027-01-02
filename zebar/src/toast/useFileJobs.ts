import { useCallback, useEffect, useRef, useState } from 'react';
import { onFileTask, type FileAbout, type FileTask } from '../shared/files';
import { useLang } from '../shared/i18n';
import { runScript, spawnScript } from '../shared/scripts';
import { onConvertLine, onDriveLine, startJob, type ConvertLine, type DriveLine, type FileJob, type Format } from './fileJob';

/** The newest is on top; older ones than this wait below it in vain. */
const MAX_JOBS = 3;

/**
 * Files on their way to Google Drive, to another folder or to another format, each with a helper of its own. Closing
 * one ends its helper, unless it uploads: that goes on, and its card comes back with the link.
 */
export function useFileJobs() {
  const { lang } = useLang();
  const langRef = useRef(lang);
  langRef.current = lang;
  const [jobs, setJobs] = useState<FileJob[]>([]);
  const helpers = useRef(new Map<number, { stop: () => void }>());
  const keys = useRef(0);

  const change = useCallback((key: number, step: (job: FileJob) => FileJob) => setJobs(all => all.map(job => (job.key === key ? step(job) : job))), []);

  const run = useCallback(
    async <T extends DriveLine | ConvertLine>(key: number, script: 'drive' | 'put' | 'convert', args: string[], onLine: (job: FileJob, line: T) => FileJob) => {
      helpers.current.get(key)?.stop();
      let isStopped = false;
      const handle = { stop: () => (isStopped = true) as unknown as void };
      helpers.current.set(key, handle);
      const hear = (line: T) => !isStopped && change(key, job => onLine(job, line));
      try {
        const child = await spawnScript<T>(script, args, hear);
        if (isStopped) return child.stop();
        handle.stop = () => {
          isStopped = true;
          child.stop();
        };
      } catch (error) {
        hear({ ok: false, error: String(error) } as T);
      }
    },
    [change],
  );

  const sendTo = useCallback((key: number, files: string[], account: string) => run<DriveLine>(key, 'drive', ['send', account, ...files, langRef.current], onDriveLine), [run]);

  const showFormats = useCallback(
    async (key: number, files: string[]) => {
      const answer = await runScript<{ ok: boolean; files?: FileAbout[]; formats?: Format[]; error?: string }>('convert', ['look', ...files]).catch(error => ({ ok: false, error: String(error), files: undefined, formats: undefined }));
      change(key, job => ({
        ...job,
        about: answer.files ?? job.about,
        now: answer.ok ? { step: 'formats', formats: answer.formats ?? [] } : { step: 'error', error: answer.error ?? '' },
      }));
    },
    [change],
  );

  const start = useCallback(
    (task: FileTask) => {
      const key = ++keys.current;
      setJobs(all => [startJob(key, task), ...all].slice(0, MAX_JOBS));
      if (task.kind === 'drive') void sendTo(key, task.files, task.account);
      else if (task.kind === 'put') void run<DriveLine>(key, 'put', [task.how, ...task.files, langRef.current], onDriveLine);
      else void showFormats(key, task.files);
    },
    [sendTo, run, showFormats],
  );
  useEffect(() => onFileTask(start), [start]);

  const close = useCallback(
    (job: FileJob) => {
      if (job.now.step === 'uploading') return change(job.key, job => ({ ...job, isHidden: true }));
      helpers.current.get(job.key)?.stop();
      helpers.current.delete(job.key);
      setJobs(all => all.filter(({ key }) => key !== job.key));
    },
    [change],
  );

  return {
    jobs: jobs.filter(job => !job.isHidden),
    close,
    start,
    /** To this account, when there are several. */
    choose: (job: FileJob, account: string) => void sendTo(job.key, job.files, account),
    convert: (job: FileJob, format: string) => void run<ConvertLine>(job.key, 'convert', ['to', format, ...job.files], onConvertLine),
    showFormats: (job: FileJob) => void showFormats(job.key, job.files),
  };
}

export type FileJobs = ReturnType<typeof useFileJobs>;
