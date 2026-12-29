import { useEffect, useRef } from "react";

/** Keep a ref on the latest value without writing `ref.current` during render. */
export function useLatestRef<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}
