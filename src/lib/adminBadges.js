/** Ask AdminLayout to refetch sidebar badge counts after an admin action. */
export function refreshAdminBadges() {
  window.dispatchEvent(new CustomEvent('sf-admin-refresh'));
}
