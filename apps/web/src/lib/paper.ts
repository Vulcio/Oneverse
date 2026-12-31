/** The paper of where someone is, by their browser's language: Letter in a few countries, else A4. */
export function localPaper(): "a4" | "letter" {
  const region = (globalThis.navigator?.language ?? "").split("-")[1]?.toUpperCase();
  return region && ["US", "CA", "MX", "PH", "CL", "CO", "VE", "GT", "PR"].includes(region) ? "letter" : "a4";
}
