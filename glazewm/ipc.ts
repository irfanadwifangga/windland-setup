// Tiny GlazeWM IPC client for the scripts in this folder (zoom.ts, retile.ts).
// GlazeWM answers on ws://localhost:6123; each reply echoes the message it answers.

export type Rect = { x: number; y: number; width: number; height: number };
export type Node = Rect & {
  id: string;
  type: string;
  scaleFactor?: number;
  processName?: string;
  className?: string;
  title?: string;
  hasFocus?: boolean;
  state?: { type: string };
  children?: Node[];
};

export type Send = (message: string) => Promise<any>;

export function connect(url = 'ws://localhost:6123'): Promise<Send> {
  // Never linger as a hidden process if GlazeWM does not answer.
  setTimeout(() => process.exit(1), 3000);

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const waiting = new Map<string, { done: (data: any) => void; fail: (error: Error) => void }>();

    socket.onmessage = (event) => {
      const reply = JSON.parse(String(event.data));
      if (reply.messageType !== 'client_response') return;
      const pending = waiting.get(reply.clientMessage);
      if (!pending) return;
      waiting.delete(reply.clientMessage);
      if (reply.error) pending.fail(new Error(reply.error));
      else pending.done(reply.data);
    };
    socket.onerror = () => reject(new Error('Cannot reach GlazeWM IPC.'));
    socket.onopen = () =>
      resolve(
        (message) =>
          new Promise((done, fail) => {
            waiting.set(message, { done, fail });
            socket.send(message);
          }),
      );
  });
}

export function contains(node: Node, id: string): boolean {
  return node.id === id || (node.children ?? []).some((child) => contains(child, id));
}

/** Every window under a node (windows can sit inside split containers). */
export function windowsIn(node: Node): Node[] {
  if (node.type === 'window') return [node];
  return (node.children ?? []).flatMap(windowsIn);
}
