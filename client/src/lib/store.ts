/** Tiny global stores: data refresh counter, toast message, and the router's navigate(). */
import { useSyncExternalStore } from "react";

function createStore<T>(initial: T) {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set(v: T) {
      value = v;
      subs.forEach((s) => s());
    },
    subscribe(fn: () => void) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

/** Bumped after every successful write: all mounted views refetch (what revalidatePath did). */
export const refreshStore = createStore(0);
export const refresh = () => refreshStore.set(refreshStore.get() + 1);
export const useRefreshCount = () => useSyncExternalStore(refreshStore.subscribe, refreshStore.get);

export interface Toast {
  id: number;
  msg: string;
  tone: "green" | "red";
}
export const toastStore = createStore<Toast | null>(null);
export function toast(msg: string, tone: Toast["tone"] = "green") {
  toastStore.set({ id: Date.now(), msg, tone });
}
export const useToast = () => useSyncExternalStore(toastStore.subscribe, toastStore.get);

let navigateFn: ((to: string) => void) | null = null;
export const setNavigate = (fn: (to: string) => void) => {
  navigateFn = fn;
};
export const go = (to: string) => (navigateFn ? navigateFn(to) : location.assign(to));
