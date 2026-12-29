import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'

// A long list read 50 rows at a time. The server answers { rows, total, more, totals }: the totals are over
// everything that matches, not only what is on the screen.
export function usePages(queryKey, load) {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.more ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  })
  const pages = query.data?.pages || []
  const seen = new Set()
  // Something added meanwhile moves rows to the next page: show each row once.
  const rows = pages.flatMap((p) => p.rows).filter((r) => !seen.has(r._id) && seen.add(r._id))
  const last = pages.at(-1)
  return { query, rows, total: last?.total ?? 0, totals: last?.totals || {}, first: pages[0] || null }
}
