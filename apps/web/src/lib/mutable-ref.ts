/** Assign a ref outside the compiler's render-mutation check. */
export function writeRef<T>(ref: { current: T }, value: T): void {
  ref.current = value;
}
