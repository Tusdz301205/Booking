// Fetch with the authenticated transport; never expose a private content URL as
// a public link. The short-lived object URL exists only after the scope check.
export async function downloadPrivatePdf(fetchContent, isCurrent, filename, browser = globalThis) {
  const blob = await fetchContent();
  if (!isCurrent()) return false;
  const url = browser.URL.createObjectURL(blob);
  let anchor;
  try {
    anchor = browser.document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    browser.document.body.appendChild(anchor);
    anchor.click();
    return true;
  } finally {
    anchor?.remove();
    browser.setTimeout(() => browser.URL.revokeObjectURL(url), 0);
  }
}
