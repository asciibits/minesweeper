/** Hides a dropdown menu and blurs focus if it was inside the menu. */
export function hide(menu: HTMLElement): void {
  menu.classList.remove('active');
  const active = menu.ownerDocument?.activeElement;
  if (active && menu.contains(active)) {
    (active as HTMLElement).blur();
  }
}

/** Shows a dropdown menu. */
export function show(menu: HTMLElement): void {
  menu.classList.add('active');
}

/** Returns whether a dropdown menu or popup element is currently active. */
export function isVisible(element: HTMLElement): boolean {
  return element.classList.contains('active');
}

const FOLD_BODY_CLASS_NAMES = [
  'settings_fold_body',
  'advanced_criteria_body',
] as const;

function isFoldBody(node: HTMLElement): boolean {
  return FOLD_BODY_CLASS_NAMES.some(cls => node.classList.contains(cls));
}

/**
 * Determines whether a menu control is currently visible and eligible for
 * keyboard tab navigation.
 *
 * Checks disabled/hidden attributes, collapsed fold sections, Practice-only
 * controls, and computed CSS `display`/`visibility` up to `.menu_content` so
 * CSS-hidden wrappers (like `.practice_mode_notice`) never trap focus.
 */
export function isMenuItemVisible(el: HTMLElement | null | undefined): boolean {
  if (!el) {
    return false;
  }
  if ((el as HTMLInputElement).disabled) {
    return false;
  }
  if (el.hidden || el.closest?.('[hidden]')) {
    return false;
  }
  const body = el.ownerDocument?.body;
  if (
    body &&
    !body.classList.contains('practice-mode') &&
    (el.classList.contains('practice_exit_btn') ||
      el.closest?.('.practice_mode_notice'))
  ) {
    return false;
  }
  const foldBody = el.closest?.('.settings_fold_body, .advanced_criteria_body');
  if (foldBody) {
    const foldSection = foldBody.closest(
      '.settings_fold_section, .advanced_criteria_section',
    );
    if (foldSection && !foldSection.classList.contains('expanded')) {
      return false;
    }
  }
  const win = el.ownerDocument?.defaultView;
  if (win?.getComputedStyle) {
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      if (node.classList.contains('menu_content')) {
        break;
      }
      const style = win.getComputedStyle(node);
      if (style.display === 'none') {
        return false;
      }
      // Skip visibility checks on fold bodies because they animate visibility
      // from hidden to visible when expanded; collapsed sections are caught above.
      if (style.visibility === 'hidden' && !isFoldBody(node)) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Manages open/close state and roving `tabIndex` / `Tab` / `Escape` navigation
 * for a dropdown menu and its pulldown trigger button.
 */
export class Menu {
  private onToggle?: (keyboard: boolean) => void;
  private onClose?: () => void;

  constructor(
    private readonly menu: HTMLElement,
    private readonly menuButton: HTMLButtonElement,
    private readonly menuGroups: HTMLElement[][],
  ) {
    this.menu.addEventListener('keydown', e => this.handleKeyEvent(e));
    this.menuButton.addEventListener('keydown', e => {
      if (this.isOpen() && e.key === 'Escape') {
        this.close();
        this.menuButton.focus();
        e.preventDefault();
        e.stopPropagation();
      }
    });
    this.menu.addEventListener('change', () => {
      if (this.isOpen()) {
        this.ensureState();
      }
    });
    this.menuButton.addEventListener('click', e => {
      if (e.defaultPrevented) return;
      if (e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return;
      if (this.onToggle) {
        this.onToggle(false);
      } else if (this.isOpen()) {
        this.close();
      } else {
        this.open(false);
      }
    });
  }

  setOnToggle(callback: (keyboard: boolean) => void): void {
    this.onToggle = callback;
  }

  setOnClose(callback: () => void): void {
    this.onClose = callback;
  }

  isOpen(): boolean {
    return isVisible(this.menu);
  }

  open(focusFirst = false): void {
    if (this.isOpen()) return;
    show(this.menu);
    this.ensureState();
    if (focusFirst) {
      this.getTabbableElements()[1]?.focus();
    }
  }

  close(notify = true): void {
    if (!this.isOpen()) return;
    hide(this.menu);
    this.ensureState();
    if (notify) {
      this.onClose?.();
    }
  }

  getTabbableElements(): HTMLElement[] {
    const list: HTMLElement[] = [this.menuButton];
    for (const group of this.menuGroups) {
      for (const item of group) {
        if (isMenuItemVisible(item)) {
          list.push(item);
        }
      }
    }
    return list;
  }

  private handleKeyEvent(e: KeyboardEvent): void {
    if (!this.isOpen() || e.defaultPrevented) return;
    if (e.key === 'Escape') {
      this.close();
      this.menuButton.focus();
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    if (e.key === 'Tab') {
      const tabbable = this.getTabbableElements();
      const current = (this.menu.ownerDocument?.activeElement ??
        e.target) as HTMLElement;
      let currentIndex = tabbable.indexOf(current);
      if (currentIndex === -1) {
        currentIndex = tabbable.findIndex(el => el.contains(current));
      }

      if (currentIndex !== -1) {
        if (e.shiftKey) {
          if (currentIndex > 0) {
            tabbable[currentIndex - 1].focus();
            e.preventDefault();
          } else {
            this.close();
          }
        } else {
          if (currentIndex < tabbable.length - 1) {
            tabbable[currentIndex + 1].focus();
            e.preventDefault();
          } else {
            this.close();
          }
        }
      }
    }
  }

  ensureState(): void {
    this.menuButton.tabIndex = 0;
    const allItems = this.menuGroups.flatMap(g => g);
    if (!this.isOpen()) {
      allItems.forEach(e => {
        if (e) e.tabIndex = -1;
      });
      return;
    }

    for (const group of this.menuGroups) {
      for (const item of group) {
        if (item) {
          item.tabIndex = isMenuItemVisible(item) ? 0 : -1;
        }
      }
    }
  }
}
