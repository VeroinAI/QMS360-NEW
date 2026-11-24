/** Input rows for Daily Submission; historical payload keys remain untouched. */
export function dailyPendingStatusApplies(entity: string, status: string): boolean {
  return entity === "Client" ? status === "underReview"
    : (entity === "Algihaz" || entity === "Supplier") && ["A", "B", "C", "D", "E"].includes(status);
}
