// Review summary + sorting for the property page. Inputs are the real
// review rows already fetched with the property (hidden ones filtered
// out by the caller); nothing here invents ratings.

export function summarizeReviews(reviews = []) {
  const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let total = 0;
  for (const review of reviews) {
    const rating = Number(review?.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) continue;
    distribution[rating] += 1;
    total += rating;
  }
  const count = Object.values(distribution).reduce((a, b) => a + b, 0);
  return {
    count,
    average: count ? Math.round((total / count) * 10) / 10 : 0,
    distribution,
  };
}

export const REVIEW_SORTS = [
  { id: 'newest', label: 'Newest first' },
  { id: 'highest', label: 'Highest rated' },
  { id: 'lowest', label: 'Lowest rated' },
];

export function sortReviews(reviews = [], mode = 'newest') {
  const byDateDesc = (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0);
  const rows = [...reviews];
  if (mode === 'highest') rows.sort((a, b) => (Number(b.rating) - Number(a.rating)) || byDateDesc(a, b));
  else if (mode === 'lowest') rows.sort((a, b) => (Number(a.rating) - Number(b.rating)) || byDateDesc(a, b));
  else rows.sort(byDateDesc);
  return rows;
}
