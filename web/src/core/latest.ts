// keepLatest keeps the last value a load gave, to show at once while a new one is loaded, and
// shares the load that is running instead of starting another (Storage, ADR-0065).

export interface Latest<T> {
  readonly last: T | undefined; // the last value loaded, until a new one is
  refresh(): Promise<T>; // loads anew, or joins the load running; a failure keeps the last
}

export function keepLatest<T>(load: () => Promise<T>): Latest<T> {
  let last: T | undefined;
  let running: Promise<T> | null = null;
  return {
    get last() { return last; },
    refresh() {
      running ??= load().then((value) => { last = value; return value; }).finally(() => { running = null; });
      return running;
    },
  };
}
