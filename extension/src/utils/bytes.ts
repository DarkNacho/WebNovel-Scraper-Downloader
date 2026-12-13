/**
 * The bytes of a buffer a browser API returned, as an array of our own.
 *
 * In Firefox, content scripts run apart from the page, and buffers that
 * fetch(), Blob or canvas return there can belong to the page's side.
 * Reading them works, but slice(), subarray() and similar fail with
 * "Permission denied to access property "constructor"". A copy made with
 * set() belongs to the content script and works everywhere.
 */
export function ownBytes(buffer: ArrayBuffer): Uint8Array {
  const source = new Uint8Array(buffer);
  const copy = new Uint8Array(source.length);
  copy.set(source);
  return copy;
}
