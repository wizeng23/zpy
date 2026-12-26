/*
 * put a dot on the tab's icon when it's our turn
 */
export function set_turn_icon(our_turn: boolean) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const href = `/static/png/favicon/tractor${our_turn ? '-turn' : ''}.png`;

  if (link !== null && link.getAttribute('href') !== href) {
    link.setAttribute('href', href);
  }
}
