export interface Socket {
  on: (event: string, listener: (...args: unknown[]) => void) => Socket;
  off: (event: string, listener?: (...args: unknown[]) => void) => Socket;
  emit: (event: string, payload?: unknown) => Socket;
  disconnect: () => void;
}

export function io(): Socket {
  return {
    on() {
      return this;
    },
    off() {
      return this;
    },
    emit() {
      return this;
    },
    disconnect() {},
  };
}
