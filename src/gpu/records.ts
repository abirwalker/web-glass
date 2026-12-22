// Copies the records listed in `order` from `all` into `into`, grown as needed, and returns the filled part.
export function reorder(all: Float32Array, order: readonly number[], words: number, into: { data: Float32Array }): Float32Array {
  if (into.data.length < order.length * words) into.data = new Float32Array(order.length * words * 2);
  order.forEach((index, at) => into.data.set(all.subarray(index * words, (index + 1) * words), at * words));
  return into.data.subarray(0, order.length * words);
}
