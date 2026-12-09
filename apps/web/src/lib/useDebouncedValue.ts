import { useEffect, useState } from "react";

export function settleAfter<T>(value: T, ms: number, settle: (value: T) => void) {
  const timer = setTimeout(() => settle(value), ms);
  return () => clearTimeout(timer);
}

export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => settleAfter(value, ms, setSettled), [value, ms]);
  return settled;
}
