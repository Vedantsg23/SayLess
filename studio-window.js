// studio-window.js
// Opens the Studio in a window of its own from any page.

/**
 * Opens the Studio as large as the screen allows, in a window of its own. If it
 * is already open it is brought forward without a reload, which would lose the
 * sentence being signed. Phones have no separate windows, so they follow the link.
 */
export function openStudio(address) {
  const url = new URL(address, location.href);
  const size = `popup,left=0,top=0,width=${screen.availWidth},height=${screen.availHeight}`;
  const studio = matchMedia("(pointer: fine)").matches ? window.open("", "sayless-studio", size) : null;
  if (!studio) {
    location.href = url;
    return;
  }
  try {
    if (studio.location.pathname === url.pathname) studio.location.hash = url.hash;
    else studio.location.replace(url);
  } catch {
    studio.location.replace(url);
  }
  studio.focus();
}

document.addEventListener("click", (e) => {
  const link = e.target.closest?.('a[href^="studio.html"]');
  if (!link || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  openStudio(link.getAttribute("href"));
});
