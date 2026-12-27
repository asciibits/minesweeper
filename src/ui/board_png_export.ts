/**
 * Client-side desktop-framed PNG exporter for both Play mode and Board Builder.
 *
 * Always renders:
 *
 * - Full classic bevel board frame with header (mine counter, static emoji,
 *   timer/`---`).
 * - Desktop proportions (independent of mobile mode, overscroll, and zoom).
 * - Never includes the Board Builder / Play toggle icon or animated Lottie
 *   frames.
 * - Ignores `body.paused` blur/hiding so exports from the auto-paused Share menu
 *   are crisp.
 */

export interface BoardPngExportOptions {
  win: Window;
  gridEl: HTMLElement;
  width: number;
  height: number;
  minesText: string;
  timerText: string;
  emojiSrc: string;
  isBuilder: boolean;
  hideHighlights: boolean;
  altProbsActive: boolean;
  probsOverHighlights: boolean;
  /**
   * Optional footer stamp for finished Tournament boards (e.g. `TOURNAMENT ·
   * Attempt #1`).
   */
  tournamentStamp?: string;
}

const imageCache = new Map<string, Promise<HTMLImageElement | undefined>>();

function loadImage(
  win: Window,
  src: string,
): Promise<HTMLImageElement | undefined> {
  const existing = imageCache.get(src);
  if (existing) return existing;
  const promise = new Promise<HTMLImageElement | undefined>(resolve => {
    const img = win.document.createElement('img');
    img.onload = () => resolve(img);
    img.onerror = () => resolve(undefined);
    img.src = src;
  });
  imageCache.set(src, promise);
  return promise;
}

function drawBevelRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  bw: number,
  topLeft: string,
  bottomRight: string,
): void {
  // Top edge
  ctx.fillStyle = topLeft;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w - bw, y + bw);
  ctx.lineTo(x + bw, y + bw);
  ctx.closePath();
  ctx.fill();

  // Left edge
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + bw, y + bw);
  ctx.lineTo(x + bw, y + h - bw);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();

  // Bottom edge
  ctx.fillStyle = bottomRight;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x + bw, y + h - bw);
  ctx.lineTo(x + w - bw, y + h - bw);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();

  // Right edge
  ctx.beginPath();
  ctx.moveTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - bw, y + h - bw);
  ctx.lineTo(x + w - bw, y + bw);
  ctx.closePath();
  ctx.fill();
}

function drawDigitalDisplay(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
): void {
  ctx.fillStyle = '#000000';
  ctx.fillRect(x, y, w, h);

  const chars = text.slice(-3).padStart(3, ' ');
  ctx.fillStyle = '#ff0000';
  ctx.font = `800 ${Math.round(h * 0.88)}px "Big Shoulders Stencil Display", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const slotW = w / 3;
  for (let i = 0; i < 3; i++) {
    ctx.fillText(chars[i], x + slotW * (i + 0.5), y + h * 0.54);
  }
}

export async function exportBoardToPngBlob(
  options: BoardPngExportOptions,
): Promise<Blob> {
  const {
    win,
    gridEl,
    width: cols,
    height: rows,
    minesText,
    timerText,
    emojiSrc,
    isBuilder,
    hideHighlights,
    altProbsActive,
    probsOverHighlights,
    tournamentStamp,
  } = options;
  const doc = win.document;
  const bodyStyles = win.getComputedStyle(doc.body);
  const cssVar = (name: string, fallback: string): string => {
    const val = bodyStyles.getPropertyValue(name).trim();
    return val || fallback;
  };

  // Theme colors matching ui/minestyle.css.
  const boardBg = cssVar('--board-background-color', '#c4c4c4');
  const borderLight = cssVar('--board-border-light', '#feffff');
  const borderDark = cssVar('--board-border-dark', '#7f7f7f');
  const openBg = cssVar('--board-open-cell-color', '#c4c4c4');
  const openGrid = cssVar('--board-open-grid-color', '#8e8e8e');
  const textColor = cssVar('--text-color', '#333333');
  const wrongFlagBg = cssVar('--wrong-flag-bg', '#fe9f9e');
  const bombColor = cssVar('--bomb-color', '#ff0000');
  const nColors: Record<number, string> = {
    1: cssVar('--n1-color', '#0000f6'),
    2: cssVar('--n2-color', '#027601'),
    3: cssVar('--n3-color', '#eb0201'),
    4: cssVar('--n4-color', '#00007f'),
    5: cssVar('--n5-color', '#7f0101'),
    6: cssVar('--n6-color', '#007f7f'),
    7: cssVar('--n7-color', '#000000'),
    8: cssVar('--n8-color', '#6f6f6f'),
  };
  const hlColors: Record<string, string> = {};
  for (let i = 0; i < 8; i++) {
    hlColors[String(i)] = cssVar(`--hl-${i}`, 'rgba(229, 57, 53, 0.38)');
  }
  const resolveHlColor = (raw: string): string => {
    const m = /^var\(--hl-(\d+)\)$/.exec(raw.trim());
    if (m && hlColors[m[1]]) return hlColors[m[1]];
    return raw.trim();
  };

  // Preload custom fonts and static SVG assets in parallel.
  const [emojiImg, mineImg, flagImg] = await Promise.all([
    loadImage(win, emojiSrc),
    loadImage(win, './images/mine.svg'),
    loadImage(win, './images/flag.svg'),
    doc.fonts?.ready.catch(() => undefined),
  ]);

  // Fixed desktop-proportioned layout (independent of mobile mode / overscroll / zoom).
  const scale = 2;
  const cellSize = 32;
  const cellBevel = 4;
  const outerBevel = 5;
  const framePad = 11;
  const headerBevel = 4;
  const headerHeight = 58;
  const headerGap = 11;
  const gridBevel = 6;
  const minInnerW = 216;

  const gridInnerW = cols * cellSize;
  const gridInnerH = rows * cellSize;
  const gridOuterW = gridInnerW + gridBevel * 2;
  const gridOuterH = gridInnerH + gridBevel * 2;
  const innerContentW = Math.max(gridOuterW, minInnerW);
  const stampHeight = tournamentStamp ? 24 : 0;

  const canvasW = innerContentW + framePad * 2 + outerBevel * 2;
  const canvasH =
    outerBevel * 2 +
    framePad +
    headerHeight +
    headerGap +
    gridOuterH +
    framePad +
    stampHeight;

  const canvas = doc.createElement('canvas');
  canvas.width = canvasW * scale;
  canvas.height = canvasH * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create 2D canvas context');
  }
  ctx.scale(scale, scale);

  // Outer raised frame.
  ctx.fillStyle = boardBg;
  ctx.fillRect(0, 0, canvasW, canvasH);
  drawBevelRect(
    ctx,
    0,
    0,
    canvasW,
    canvasH,
    outerBevel,
    borderLight,
    borderDark,
  );

  // Header sunken box (mine counter | static emoji | timer/`---`).
  const headerX = outerBevel + framePad;
  const headerY = outerBevel + framePad;
  const headerW = innerContentW;
  ctx.fillStyle = boardBg;
  ctx.fillRect(headerX, headerY, headerW, headerHeight);
  drawBevelRect(
    ctx,
    headerX,
    headerY,
    headerW,
    headerHeight,
    headerBevel,
    borderDark,
    borderLight,
  );

  const displayH = 40;
  const displayW = 66;
  const displayY = headerY + (headerHeight - displayH) / 2;
  const displayInset = headerBevel + 6;
  drawDigitalDisplay(
    ctx,
    headerX + displayInset,
    displayY,
    displayW,
    displayH,
    minesText,
  );
  drawDigitalDisplay(
    ctx,
    headerX + headerW - displayInset - displayW,
    displayY,
    displayW,
    displayH,
    timerText,
  );

  // Centered static emoji button (no Edit/Play toggle icon).
  const emojiBtnSize = 44;
  const emojiBtnX = headerX + (headerW - emojiBtnSize) / 2;
  const emojiBtnY = headerY + (headerHeight - emojiBtnSize) / 2;
  ctx.fillStyle = boardBg;
  ctx.fillRect(emojiBtnX, emojiBtnY, emojiBtnSize, emojiBtnSize);
  drawBevelRect(
    ctx,
    emojiBtnX,
    emojiBtnY,
    emojiBtnSize,
    emojiBtnSize,
    3,
    borderLight,
    borderDark,
  );
  if (emojiImg) {
    const iconPad = isBuilder ? 6 : 3;
    ctx.drawImage(
      emojiImg,
      emojiBtnX + iconPad,
      emojiBtnY + iconPad,
      emojiBtnSize - iconPad * 2,
      emojiBtnSize - iconPad * 2,
    );
  }

  // Minefield sunken frame (centered if header min width > grid width).
  const gridOuterX = outerBevel + framePad + (innerContentW - gridOuterW) / 2;
  const gridOuterY = headerY + headerHeight + headerGap;
  ctx.fillStyle = boardBg;
  ctx.fillRect(gridOuterX, gridOuterY, gridOuterW, gridOuterH);
  drawBevelRect(
    ctx,
    gridOuterX,
    gridOuterY,
    gridOuterW,
    gridOuterH,
    gridBevel,
    borderDark,
    borderLight,
  );

  const gridX = gridOuterX + gridBevel;
  const gridY = gridOuterY + gridBevel;
  const cells = gridEl.querySelectorAll<HTMLElement>('.cell');

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const idx = row * cols + col;
      const el = cells[idx];
      if (!el) continue;

      const cx = gridX + col * cellSize;
      const cy = gridY + row * cellSize;
      const clz = el.classList;
      const isWall = clz.contains('wall');
      const isOpen = clz.contains('open');
      const isClosed = clz.contains('closed');
      const isMine = clz.contains('mine');
      const isFlagged = clz.contains('flagged');
      const isWrong = clz.contains('wrong');
      const isHintWrong = clz.contains('hint_wrong');
      const isHintSafe = clz.contains('hint_safe');
      const isHintMine = clz.contains('hint_mine');
      const isStartHint = clz.contains('start_hint');
      const isInvalid =
        clz.contains('invalid_cell') ||
        clz.contains('invalid_mine') ||
        clz.contains('invalid_witness');
      const isInvalidWitness = clz.contains('invalid_witness');
      const isTranslucentCount = clz.contains('translucent_count');

      // 1. Base cell surface.
      if (isWall) {
        ctx.fillStyle = '#22262b';
        ctx.fillRect(cx, cy, cellSize, cellSize);
        drawBevelRect(
          ctx,
          cx,
          cy,
          cellSize,
          cellSize,
          cellBevel,
          '#3a4048',
          '#0c0e11',
        );
        continue;
      }

      if (isOpen) {
        ctx.fillStyle = openBg;
        ctx.fillRect(cx, cy, cellSize, cellSize);
        ctx.fillStyle = openGrid;
        ctx.fillRect(cx, cy, cellSize, 1);
        ctx.fillRect(cx, cy, 1, cellSize);
      } else {
        ctx.fillStyle = boardBg;
        ctx.fillRect(cx, cy, cellSize, cellSize);
        drawBevelRect(
          ctx,
          cx,
          cy,
          cellSize,
          cellSize,
          cellBevel,
          borderLight,
          borderDark,
        );
      }

      // 2. Wrong backgrounds.
      if (isMine && isWrong) {
        ctx.fillStyle = bombColor;
        ctx.fillRect(cx, cy, cellSize, cellSize);
      } else if (isFlagged && (isWrong || isHintWrong)) {
        ctx.fillStyle = wrongFlagBg;
        ctx.fillRect(cx, cy, cellSize, cellSize);
      }

      // 3. Classic hint / start tint (unless probsOverHighlights keeps highlights underneath).
      if (!probsOverHighlights && (isHintSafe || isStartHint)) {
        ctx.fillStyle = 'rgba(46, 160, 67, 0.45)';
        ctx.fillRect(cx, cy, cellSize, cellSize);
      } else if (!probsOverHighlights && isHintMine) {
        ctx.fillStyle = 'rgba(248, 81, 73, 0.45)';
        ctx.fillRect(cx, cy, cellSize, cellSize);
      }

      // 4. User highlight overlay (ignored only when hidden or Alt-peeking).
      // Stay inside the beveled border on closed cells to match the live board.
      const hlKind =
        !hideHighlights && !altProbsActive ? el.dataset['hl'] : undefined;
      if (hlKind === 'single' || hlKind === 'dual') {
        const inset = isOpen ? 0 : cellBevel;
        const hx = cx + inset;
        const hy = cy + inset;
        const hw = cellSize - inset * 2;
        const hh = cellSize - inset * 2;
        if (hlKind === 'single') {
          const p = resolveHlColor(el.style.getPropertyValue('--hl-p'));
          if (p) {
            ctx.fillStyle = p;
            ctx.fillRect(hx, hy, hw, hh);
          }
        } else {
          const p = resolveHlColor(el.style.getPropertyValue('--hl-p'));
          const s = resolveHlColor(el.style.getPropertyValue('--hl-s'));
          if (p) {
            ctx.fillStyle = p;
            ctx.beginPath();
            ctx.moveTo(hx, hy);
            ctx.lineTo(hx + hw, hy);
            ctx.lineTo(hx, hy + hh);
            ctx.closePath();
            ctx.fill();
          }
          if (s) {
            ctx.fillStyle = s;
            ctx.beginPath();
            ctx.moveTo(hx + hw, hy);
            ctx.lineTo(hx + hw, hy + hh);
            ctx.lineTo(hx, hy + hh);
            ctx.closePath();
            ctx.fill();
          }
        }
      }

      // 5. Inner colored border when probabilities render over visible highlights.
      if (probsOverHighlights && (isHintSafe || isHintMine)) {
        ctx.strokeStyle = isHintSafe ? '#2ea043' : '#f85149';
        ctx.lineWidth = 2.2;
        ctx.strokeRect(cx + 1.1, cy + 1.1, cellSize - 2.2, cellSize - 2.2);
      }

      // 6. Invalid cell outline (Visible State mode).
      if (isInvalid) {
        ctx.strokeStyle = isInvalidWitness ? '#b31412' : '#d93025';
        ctx.lineWidth = isInvalidWitness ? 3 : 2;
        const inset = ctx.lineWidth / 2;
        ctx.strokeRect(
          cx + inset,
          cy + inset,
          cellSize - ctx.lineWidth,
          cellSize - ctx.lineWidth,
        );
      }

      // 7. Foreground content.
      if (isOpen && !isMine) {
        let num = 0;
        for (let n = 1; n <= 8; n++) {
          if (clz.contains(`n${n}`)) {
            num = n;
            break;
          }
        }
        if (num > 0) {
          ctx.fillStyle = nColors[num] ?? textColor;
          ctx.font = `700 ${Math.round(cellSize * 0.62)}px "Minesweeper", system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(num), cx + cellSize / 2, cy + cellSize / 2 + 1);
        }
      } else {
        if (isTranslucentCount) {
          const count = el.dataset['count'];
          if (count) {
            ctx.save();
            ctx.globalAlpha = isFlagged ? 0.25 : 0.38;
            ctx.fillStyle = textColor;
            ctx.font = `700 ${Math.round(cellSize * 0.48)}px "Minesweeper", system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(count, cx + cellSize / 2, cy + cellSize / 2);
            ctx.restore();
          }
        }
        if (isMine && mineImg) {
          const pad = isBuilder && isClosed ? cellSize * 0.16 : cellSize * 0.1;
          ctx.save();
          if (isBuilder && isClosed) {
            ctx.globalAlpha = isFlagged ? 0.25 : 0.38;
            if ('filter' in ctx) {
              ctx.filter = 'grayscale(1)';
            }
          }
          ctx.drawImage(
            mineImg,
            cx + pad,
            cy + pad,
            cellSize - pad * 2,
            cellSize - pad * 2,
          );
          ctx.restore();
        }
        if (isFlagged && flagImg) {
          const pad = cellSize * 0.1;
          ctx.drawImage(
            flagImg,
            cx + pad,
            cy + pad,
            cellSize - pad * 2,
            cellSize - pad * 2,
          );
        }
      }

      // 8. Probability badge (`0`, `100`, `13`, `50`, etc.).
      const prob = el.dataset['prob'];
      if (prob) {
        ctx.save();
        ctx.font = `700 ${Math.round(cellSize * 0.38)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = cssVar('--text-highlight', '#111111');
        ctx.fillText(prob, cx + cellSize / 2, cy + cellSize / 2 + 0.5);
        ctx.restore();
      }
    }
  }

  if (tournamentStamp) {
    ctx.save();
    ctx.font = `700 12px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = textColor;
    ctx.fillText(
      tournamentStamp,
      canvasW / 2,
      canvasH - outerBevel - stampHeight / 2,
    );
    ctx.restore();
  }

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Canvas PNG export returned an empty blob'));
      }
    }, 'image/png');
  });
}

export function downloadPngBlob(
  doc: Document,
  blob: Blob,
  filename: string,
): void {
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = filename;
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyPngBlobToClipboard(
  win: Window,
  blob: Blob,
): Promise<boolean> {
  const nav = win.navigator;
  const ClipboardItemCtor = (
    win as unknown as {ClipboardItem?: typeof ClipboardItem}
  ).ClipboardItem;
  if (!nav.clipboard?.write || typeof ClipboardItemCtor !== 'function') {
    return false;
  }
  try {
    await nav.clipboard.write([new ClipboardItemCtor({'image/png': blob})]);
    return true;
  } catch {
    return false;
  }
}
