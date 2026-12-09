import { useEffect, useState } from "react";

/** Hands `value` to `settle` after `ms`, unless the returned cancel runs first. */
export function settleAfter<T>(value: T, ms: number, settle: (value: T) => void) {
  const timer = setTimeout(() => settle(value), ms);
  return () => clearTimeout(timer);
}

/** The latest `value` once it has stopped changing for `ms`. */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => settleAfter(value, ms, setSettled), [value, ms]);
  return settled;
}
