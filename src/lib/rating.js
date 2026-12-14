// Eligibility for the post-stay rating popup: the tenant must have been
// living at the boarding house for at least 3 days since their move-in date.

export function daysSinceMoveIn(moveInDate, now = new Date()) {
  if (!moveInDate) return -1;
  const moved = new Date(moveInDate);
  if (Number.isNaN(moved.getTime())) return -1;
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.floor((startOf(now) - startOf(moved)) / 86400000);
}

export function hasStayedThreeDays(moveInDate, now = new Date()) {
  return daysSinceMoveIn(moveInDate, now) >= 3;
}
