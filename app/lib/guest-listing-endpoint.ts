// The staging function uses a different slug. Fail closed if its URL is misconfigured.
export function guestListingEndpoint(projectUrl: string, functionName?: string): string {
  const base = projectUrl.replace(/\/$/, "");
  if (functionName === "guest-listing-staging") {
    if (base !== "https://qsnhgnkcqgvgwxghuibi.supabase.co") throw new Error("Невалидна тестова конфигурация.");
    return `${base}/functions/v1/guest-listing-staging`;
  }
  if (functionName && functionName !== "guest-listing") throw new Error("Невалидна конфигурация на обявите.");
  return `${base}/functions/v1/guest-listing`;
}
