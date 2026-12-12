import React, { useState } from "react";

const PAGE_SIZE = 25;

// Splits a list into pages: show `shown` in the table and `pager` below it
export default function usePages(items, countText) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);

  const pager = (
    <div className="coord-pages">
      <span>{countText}</span>
      {pages > 1 && (
        <span>
          <button onClick={() => setPage(current - 1)} disabled={current === 0}>Previous</button>
          Page {current + 1} of {pages}
          <button onClick={() => setPage(current + 1)} disabled={current === pages - 1}>Next</button>
        </span>
      )}
    </div>
  );
  return { shown: items.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE), pager, firstPage: () => setPage(0) };
}
