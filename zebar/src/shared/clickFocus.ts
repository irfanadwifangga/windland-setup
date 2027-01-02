/**
 * A click on a button leaves the keyboard focus where it was. Otherwise the button has it when a
 * panel opens and the window is activated, and shows the keyboard's outline for a moment.
 * Tab still moves the focus, with the outline.
 */
export function keepFocusOnClicks() {
  document.addEventListener('mousedown', event => {
    if (event.target instanceof Element && event.target.closest('button')) event.preventDefault();
  });
}
