/**
 * Like Promise.all(items.map(fn)), but with at most limit calls to fn in flight at once
 * @template T, R
 * @param {T[]} items Items to process
 * @param {number} limit Maximum number of calls to fn running at the same time
 * @param {(item: T) => Promise<R>} fn Async function to call for each item
 * @returns {Promise<R[]>} The results, in the same order as items
 */
export const mapWithConcurrency = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = new Array(items.length)
  let nextIndex = 0

  /**
   * Repeatedly takes the next unprocessed item and stores its result, until no items remain
   * @returns {Promise<void>} Resolves when there are no items left to take
   */
  const worker = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const index = nextIndex++
      results[index] = await fn(items[index])
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))

  return results
}
