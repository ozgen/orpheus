export function iconButton(
  action: string,
  icon:
    | 'copy'
    | 'done'
    | 'rename'
    | 'delete'
    | 'pause'
    | 'resume'
    | 'up'
    | 'down'
    | 'retry'
    | 'steer'
    | 'more'
    | 'grip' = 'copy',
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quiet icon-button';
  button.title = action;
  button.setAttribute('aria-label', action);
  button.addEventListener('mousedown', (event) => event.preventDefault());
  setButtonIcon(button, icon);
  return button;
}

export function setButtonIcon(
  button: HTMLButtonElement,
  icon:
    | 'copy'
    | 'done'
    | 'rename'
    | 'delete'
    | 'pause'
    | 'resume'
    | 'up'
    | 'down'
    | 'retry'
    | 'steer'
    | 'more'
    | 'grip',
): void {
  const glyph = document.createElement('span');
  glyph.className = `content-icon icon-${icon}`;
  glyph.setAttribute('aria-hidden', 'true');
  button.replaceChildren(glyph);
}
