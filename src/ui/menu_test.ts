import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {Menu, isMenuItemVisible} from './menu.js';

interface MockClassList {
  add(...tokens: string[]): void;
  remove(...tokens: string[]): void;
  contains(token: string): boolean;
  toggle(token: string, force?: boolean): boolean;
}

class MockElement {
  id = '';
  tabIndex = 0;
  hidden = false;
  disabled = false;
  parentElement: MockElement | null = null;
  children: MockElement[] = [];
  computedStyle: {display: string; visibility: string} = {
    display: 'block',
    visibility: 'visible',
  };
  private readonly classes = new Set<string>();
  private readonly listeners = new Map<string, Array<(e: unknown) => void>>();

  constructor(
    readonly ownerDocument: MockDocument,
    options?: {
      id?: string;
      classes?: string[];
      hidden?: boolean;
      disabled?: boolean;
      display?: string;
      visibility?: string;
    },
  ) {
    if (options?.id) this.id = options.id;
    options?.classes?.forEach(c => this.classes.add(c));
    if (options?.hidden) this.hidden = options.hidden;
    if (options?.disabled) this.disabled = options.disabled;
    if (options?.display) this.computedStyle.display = options.display;
    if (options?.visibility) {
      this.computedStyle.visibility = options.visibility;
    }
  }

  get classList(): MockClassList {
    return {
      add: (...tokens: string[]) => tokens.forEach(t => this.classes.add(t)),
      remove: (...tokens: string[]) =>
        tokens.forEach(t => this.classes.delete(t)),
      contains: (token: string) => this.classes.has(token),
      toggle: (token: string, force?: boolean) => {
        const next = force ?? !this.classes.has(token);
        if (next) this.classes.add(token);
        else this.classes.delete(token);
        return next;
      },
    };
  }

  appendChild(child: MockElement): MockElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  contains(other: MockElement | null): boolean {
    for (let node = other; node; node = node.parentElement) {
      if (node === this) return true;
    }
    return false;
  }

  matches(selector: string): boolean {
    return selector
      .split(',')
      .map(s => s.trim())
      .some(part => {
        if (part === '[hidden]') return this.hidden;
        if (part.startsWith('.')) return this.classes.has(part.slice(1));
        return false;
      });
  }

  closest(selector: string): MockElement | null {
    if (this.matches(selector)) return this;
    return this.parentElement?.closest(selector) ?? null;
  }

  addEventListener(type: string, fn: (e: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  dispatchKey(
    key: string,
    opts?: {shiftKey?: boolean},
  ): {defaultPrevented: boolean; propagationStopped: boolean} {
    const event = {
      key,
      shiftKey: Boolean(opts?.shiftKey),
      target: this,
      defaultPrevented: false,
      propagationStopped: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this.propagationStopped = true;
      },
    };
    this.bubbleKey(event);
    return event;
  }

  private bubbleKey(event: {propagationStopped: boolean}): void {
    for (const fn of this.listeners.get('keydown') ?? []) {
      fn(event);
    }
    if (!event.propagationStopped) {
      this.parentElement?.bubbleKey(event);
    }
  }

  private isRendered(): boolean {
    if (this.computedStyle.display === 'none' || this.hidden) {
      return false;
    }
    return this.parentElement?.isRendered() ?? true;
  }

  focus(): void {
    // Match real browser behavior: calling focus() on display:none fails silently.
    if (!this.isRendered()) {
      return;
    }
    this.ownerDocument.activeElement = this;
  }

  blur(): void {
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
    }
  }
}

class MockDocument {
  readonly body: MockElement;
  activeElement: MockElement;
  readonly defaultView = {
    getComputedStyle: (el: MockElement) => el.computedStyle,
  };

  constructor() {
    this.body = new MockElement(this);
    this.activeElement = this.body;
  }
}

function asHtml(el: MockElement): HTMLElement {
  return el as unknown as HTMLElement;
}

function asButton(el: MockElement): HTMLButtonElement {
  return el as unknown as HTMLButtonElement;
}

describe('Menu tab navigation', () => {
  function createBoardMenuFixture() {
    const doc = new MockDocument();
    const menuEl = doc.body.appendChild(
      new MockElement(doc, {id: 'board_menu', classes: ['menu']}),
    );
    const pulldown = menuEl.appendChild(
      new MockElement(doc, {
        id: 'board_menu_pulldown',
        classes: ['menu_pulldown'],
      }),
    );
    const content = menuEl.appendChild(
      new MockElement(doc, {classes: ['menu_content']}),
    );
    const practiceNotice = content.appendChild(
      new MockElement(doc, {
        classes: ['practice_mode_notice'],
        display: 'none',
      }),
    );
    const practiceExitBtn = practiceNotice.appendChild(
      new MockElement(doc, {
        id: 'board_practice_exit',
        classes: ['practice_notice_exit_btn'],
      }),
    );
    const expertBtn = content.appendChild(
      new MockElement(doc, {id: 'expert_preset'}),
    );
    const widthInput = content.appendChild(new MockElement(doc, {id: 'width'}));
    const advSection = content.appendChild(
      new MockElement(doc, {classes: ['advanced_criteria_section']}),
    );
    const advToggle = advSection.appendChild(
      new MockElement(doc, {id: 'advanced_criteria_toggle'}),
    );
    const advBody = advSection.appendChild(
      new MockElement(doc, {
        classes: ['advanced_criteria_body'],
        visibility: 'hidden',
      }),
    );
    const multiWorker = advBody.appendChild(
      new MockElement(doc, {id: 'multi_worker_hunt'}),
    );
    const disabledItem = content.appendChild(
      new MockElement(doc, {id: 'disabled_item', disabled: true}),
    );
    const hiddenWrapper = content.appendChild(
      new MockElement(doc, {hidden: true}),
    );
    const hiddenChild = hiddenWrapper.appendChild(
      new MockElement(doc, {id: 'hidden_child'}),
    );
    const resetBtn = content.appendChild(
      new MockElement(doc, {id: 'reset_criteria'}),
    );

    const menu = new Menu(asHtml(menuEl), asButton(pulldown), [
      [asHtml(practiceExitBtn)],
      [asHtml(expertBtn)],
      [asHtml(widthInput)],
      [asHtml(advToggle)],
      [asHtml(multiWorker)],
      [asHtml(disabledItem)],
      [asHtml(hiddenChild)],
      [asHtml(resetBtn)],
    ]);

    return {
      doc,
      menu,
      menuEl,
      pulldown,
      content,
      practiceNotice,
      practiceExitBtn,
      expertBtn,
      widthInput,
      advSection,
      advToggle,
      advBody,
      multiWorker,
      disabledItem,
      hiddenChild,
      resetBtn,
    };
  }

  it('skips CSS-hidden Practice exit button outside Practice Mode on Tab and Shift+Tab', () => {
    const f = createBoardMenuFixture();
    f.menu.open(false);
    f.pulldown.focus();

    expect(f.practiceExitBtn.tabIndex).toBe(-1);
    expect(f.expertBtn.tabIndex).toBe(0);

    // Forward Tab through visible items skips hidden/disabled/collapsed items.
    const visitedForward: string[] = [];
    for (let i = 0; i < 4; i++) {
      f.doc.activeElement.dispatchKey('Tab');
      visitedForward.push(f.doc.activeElement.id);
    }
    expect(visitedForward).toEqual([
      'expert_preset',
      'width',
      'advanced_criteria_toggle',
      'reset_criteria',
    ]);

    // Shift+Tab reverses cleanly without getting trapped on board_practice_exit,
    // and closes the menu when stepping back past the first visible item.
    const visitedBackward: string[] = [];
    for (let i = 0; i < 4; i++) {
      f.doc.activeElement.dispatchKey('Tab', {shiftKey: true});
      visitedBackward.push(f.doc.activeElement.id);
    }
    expect(visitedBackward).toEqual([
      'advanced_criteria_toggle',
      'width',
      'expert_preset',
      'board_menu_pulldown',
    ]);
    expect(f.menu.isOpen()).toBe(false);
  });

  it('focuses the first visible item on keyboard open(true)', () => {
    const f = createBoardMenuFixture();
    f.menu.open(true);
    expect(f.doc.activeElement.id).toBe('expert_preset');
  });

  it('includes board_practice_exit when Practice Mode is active', () => {
    const f = createBoardMenuFixture();
    f.doc.body.classList.add('practice-mode');
    f.practiceNotice.computedStyle.display = 'flex';
    f.menu.open(true);

    expect(f.practiceExitBtn.tabIndex).toBe(0);
    expect(f.doc.activeElement.id).toBe('board_practice_exit');

    f.doc.activeElement.dispatchKey('Tab');
    expect(f.doc.activeElement.id).toBe('expert_preset');
  });

  it('includes fold-body controls once expanded even while visibility transitions', () => {
    const f = createBoardMenuFixture();
    f.menu.open(false);
    expect(f.multiWorker.tabIndex).toBe(-1);

    // Simulate clicking expand before the CSS visibility transition finishes.
    f.advSection.classList.add('expanded');
    f.menu.ensureState();
    expect(f.multiWorker.tabIndex).toBe(0);
    expect(f.menu.getTabbableElements().map(el => el.id)).toContain(
      'multi_worker_hunt',
    );
  });

  it('closes the menu when tabbing past the last item or Shift+Tabbing from trigger', () => {
    const f = createBoardMenuFixture();
    f.menu.open(false);
    f.pulldown.focus();
    f.pulldown.dispatchKey('Tab', {shiftKey: true});
    expect(f.menu.isOpen()).toBe(false);

    f.menu.open(false);
    f.resetBtn.focus();
    f.resetBtn.dispatchKey('Tab');
    expect(f.menu.isOpen()).toBe(false);
  });

  it('skips elements hidden via computed display:none without failing during visibility transitions', () => {
    const doc = new MockDocument();
    const content = doc.body.appendChild(
      new MockElement(doc, {classes: ['menu_content'], visibility: 'hidden'}),
    );
    const hiddenByDisplay = content.appendChild(
      new MockElement(doc, {display: 'none'}),
    );
    const childOfDisplayNone = hiddenByDisplay.appendChild(
      new MockElement(doc),
    );
    const midTransitionItem = content.appendChild(
      new MockElement(doc, {visibility: 'hidden'}),
    );
    const visibleItem = content.appendChild(new MockElement(doc));

    expect(isMenuItemVisible(asHtml(childOfDisplayNone))).toBe(false);
    // Inherited visibility:hidden during CSS open/expand transitions must not
    // prematurely remove valid menu items from Tab navigation.
    expect(isMenuItemVisible(asHtml(midTransitionItem))).toBe(true);
    expect(isMenuItemVisible(asHtml(visibleItem))).toBe(true);
  });
});

describe('HTML & Menu wiring integrity', () => {
  const html = readFileSync(resolve('ui/minesweeper.html'), 'utf8');
  const uiSource = readFileSync(resolve('src/ui/minesweeper_ui.ts'), 'utf8');

  function extractMenuContentBlock(menuId: string): string {
    const startIdx = html.indexOf(`id="${menuId}"`);
    expect(startIdx).toBeGreaterThan(-1);
    const contentIdx = html.indexOf('class="menu_content"', startIdx);
    expect(contentIdx).toBeGreaterThan(-1);
    const afterStart = html.indexOf('>', contentIdx) + 1;
    let depth = 1;
    let pos = afterStart;
    while (depth > 0 && pos < html.length) {
      const nextOpen = html.indexOf('<div', pos);
      const nextClose = html.indexOf('</div>', pos);
      if (nextClose === -1) break;
      if (nextOpen !== -1 && nextOpen < nextClose) {
        depth++;
        pos = nextOpen + 4;
      } else {
        depth--;
        if (depth === 0) {
          return html.slice(afterStart, nextClose);
        }
        pos = nextClose + 6;
      }
    }
    throw new Error(`Could not find end of menu_content for #${menuId}`);
  }

  function extractInteractiveControls(block: string): Array<{
    id: string;
    tabindex: string | undefined;
  }> {
    const controls: Array<{id: string; tabindex: string | undefined}> = [];
    const tagRe = /<(input|select|button)\b([^>]*)>/g;
    let match: RegExpExecArray | null;
    while ((match = tagRe.exec(block)) !== null) {
      const attrs = match[2];
      const idMatch = /\bid="([^"]+)"/.exec(attrs);
      const tabMatch = /\btabindex="([^"]+)"/.exec(attrs);
      if (idMatch) {
        controls.push({id: idMatch[1], tabindex: tabMatch?.[1]});
      }
    }
    return controls;
  }

  it('has no duplicate IDs or duplicate title attributes in minesweeper.html', () => {
    const ids = new Map<string, number>();
    for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
      ids.set(m[1], (ids.get(m[1]) ?? 0) + 1);
    }
    const dupIds = [...ids.entries()].filter(([, count]) => count > 1);
    expect(dupIds).toEqual([]);

    const titles = new Map<string, number>();
    for (const m of html.matchAll(/\btitle="([^"]+)"/g)) {
      titles.set(m[1], (titles.get(m[1]) ?? 0) + 1);
    }
    const dupTitles = [...titles.entries()].filter(([, count]) => count > 1);
    expect(dupTitles).toEqual([]);
  });

  it('starts every control inside menu_content with tabindex="-1"', () => {
    for (const menuId of ['board_menu', 'practice_menu', 'settings_menu']) {
      const controls = extractInteractiveControls(
        extractMenuContentBlock(menuId),
      );
      expect(controls.length).toBeGreaterThan(0);
      for (const control of controls) {
        expect(control.tabindex)
          .withContext(
            `${menuId} -> #${control.id} should start with tabindex="-1"`,
          )
          .toBe('-1');
      }
    }
  });

  it('keeps boardConfigMenu registered controls in sync with #board_menu', () => {
    const block = extractMenuContentBlock('board_menu');
    const htmlIds = extractInteractiveControls(block).map(c => c.id);
    const ctorMatch =
      /const boardConfigMenu = new Menu\([\s\S]*?\n  \]\);/.exec(uiSource);
    expect(ctorMatch).not.toBeNull();
    const menuCtor = ctorMatch![0];
    // Every control in #board_menu should appear in boardConfigMenu via its variable
    // (or difficultyLevelElements for the 7 difficulty selects).
    const varToId = new Map<string, string>();
    for (const m of uiSource.matchAll(
      /const (\w+)\s*=\s*(?:win|window)\.document\.getElementById\(\s*'([^']+)'/g,
    )) {
      varToId.set(m[1], m[2]);
    }
    const registeredIds = new Set<string>();
    for (const [varName, id] of varToId.entries()) {
      if (new RegExp(`\\b${varName}\\b`).test(menuCtor)) {
        registeredIds.add(id);
      }
    }
    const missing = htmlIds.filter(
      id =>
        !id.startsWith('difficulty_level_') &&
        !id.endsWith('_menu_close') &&
        !registeredIds.has(id),
    );
    expect(missing).toEqual([]);
  });
});
