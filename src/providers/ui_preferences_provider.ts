import { observable } from "@legendapp/state";

export const showBalance$ = observable<boolean>(false);

export function toggleShowBalance(): void {
  showBalance$.set((prev) => !prev);
}

export function setShowBalance(visible: boolean): void {
  showBalance$.set(visible);
}
