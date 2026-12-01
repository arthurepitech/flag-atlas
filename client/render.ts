// Any module can ask for a redraw. The router registers itself here at startup: importing it
// directly would make every screen depend on the router, which depends on every screen.
let renderer: () => void = () => {};

export function setRenderer(fn: () => void): void {
  renderer = fn;
}

export function render(): void {
  renderer();
}
