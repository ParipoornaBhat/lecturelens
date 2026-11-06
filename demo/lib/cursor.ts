import type { Page, Locator } from "@playwright/test";

declare global {
  interface Window {
    __demoCursorPos?: { x: number; y: number };
  }
}

/**
 * Injects a visual cursor and click ring styles into the page DOM.
 * This ensures recorded videos show a smooth mouse pointer and clear click feedback.
 */
export async function initCursor(page: Page): Promise<void> {
  await page.evaluate(`() => {
    if (document.getElementById("demo-cursor-styles")) return;

    const style = document.createElement("style");
    style.id = "demo-cursor-styles";
    style.innerHTML = \`
      #demo-cursor {
        position: fixed;
        top: 0;
        left: 0;
        width: 28px;
        height: 28px;
        pointer-events: none;
        z-index: 2147483647;
        transform: translate3d(100px, 100px, 0);
        transition: none;
        filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.45));
      }

      .demo-click-ripple {
        position: fixed;
        width: 48px;
        height: 48px;
        margin-left: -24px;
        margin-top: -24px;
        border-radius: 50%;
        border: 3px solid #6366f1;
        background: rgba(99, 102, 241, 0.25);
        pointer-events: none;
        z-index: 2147483646;
        animation: demo-ripple-anim 0.65s cubic-bezier(0.1, 0.8, 0.3, 1) forwards;
      }

      @keyframes demo-ripple-anim {
        0% {
          transform: scale(0.2);
          opacity: 1;
        }
        70% {
          opacity: 0.8;
        }
        100% {
          transform: scale(1.8);
          opacity: 0;
        }
      }

      .demo-highlight-ring {
        outline: 3px solid #4f46e5 !important;
        outline-offset: 3px !important;
        box-shadow: 0 0 16px rgba(79, 70, 229, 0.5) !important;
        transition: outline 0.2s ease, box-shadow 0.2s ease !important;
      }
    \`;
    document.head.appendChild(style);

    if (!document.getElementById("demo-cursor")) {
      const cursor = document.createElement("div");
      cursor.id = "demo-cursor";
      cursor.innerHTML = \`
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M4 3L11.5 24L15.5 15.5L24 11.5L4 3Z" fill="#1e1b4b" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>
        </svg>
      \`;
      document.body.appendChild(cursor);
      window.__demoCursorPos = { x: 100, y: 100 };
    }
  }`);
}

/**
 * Moves cursor smoothly from current position to target coordinates using cubic easing.
 */
export async function moveCursor(
  page: Page,
  targetX: number,
  targetY: number,
  durationMs = 700
): Promise<void> {
  await initCursor(page);

  await page.evaluate(
    `({ targetX, targetY, durationMs }) => {
      return new Promise((resolve) => {
        const cursor = document.getElementById("demo-cursor");
        if (!cursor) return resolve();

        const startPos = window.__demoCursorPos || { x: 100, y: 100 };
        const startTime = performance.now();

        const ease = (t) => 1 - Math.pow(1 - t, 3);

        const step = (now) => {
          const elapsed = now - startTime;
          const progress = Math.min(1, elapsed / durationMs);
          const factor = ease(progress);

          const currentX = startPos.x + (targetX - startPos.x) * factor;
          const currentY = startPos.y + (targetY - startPos.y) * factor;

          cursor.style.transform = "translate3d(" + currentX + "px, " + currentY + "px, 0)";

          if (progress < 1) {
            requestAnimationFrame(step);
          } else {
            window.__demoCursorPos = { x: targetX, y: targetY };
            resolve();
          }
        };

        requestAnimationFrame(step);
      });
    }`,
    { targetX, targetY, durationMs }
  );

  // Sync Playwright mouse
  await page.mouse.move(targetX, targetY);
}

/**
 * Triggers a click ripple animation at the current (or specified) position and dispatches click.
 */
export async function clickCursor(
  page: Page,
  x?: number,
  y?: number
): Promise<void> {
  await page.evaluate(
    `({ x, y }) => {
      const pos = window.__demoCursorPos || { x: 100, y: 100 };
      const clickX = x !== undefined ? x : pos.x;
      const clickY = y !== undefined ? y : pos.y;

      const ripple = document.createElement("div");
      ripple.className = "demo-click-ripple";
      ripple.style.left = clickX + "px";
      ripple.style.top = clickY + "px";
      document.body.appendChild(ripple);

      setTimeout(() => {
        ripple.remove();
      }, 700);
    }`,
    { x, y }
  );

  if (x !== undefined && y !== undefined) {
    await page.mouse.click(x, y);
  } else {
    await page.mouse.down();
    await page.waitForTimeout(50);
    await page.mouse.up();
  }
}

/**
 * Resolves locator, smoothly moves cursor to element center, triggers click ring, and clicks.
 */
export async function moveAndClick(
  page: Page,
  target: Locator | string,
  _label?: string
): Promise<void> {
  const locator = typeof target === "string" ? page.locator(target).first() : target.first();
  try {
    await locator.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    await locator.waitFor({ state: "visible", timeout: 5000 });
  } catch {
    await locator.click({ force: true, timeout: 2000 }).catch(() => {});
    return;
  }

  const box = await locator.boundingBox();
  if (!box) {
    await locator.click({ force: true }).catch(() => {});
    return;
  }

  const centerX = Math.round(box.x + box.width / 2);
  const centerY = Math.round(box.y + box.height / 2);

  await moveCursor(page, centerX, centerY, 650);
  await page.waitForTimeout(100);
  await clickCursor(page, centerX, centerY);
  await locator.click({ force: true }).catch(() => {});
}

/**
 * Highlights an element with an animated accent ring to draw attention.
 */
export async function highlightElement(
  page: Page,
  target: Locator | string
): Promise<void> {
  const locator = typeof target === "string" ? page.locator(target).first() : target.first();
  try {
    await locator.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    await locator.waitFor({ state: "visible", timeout: 4000 });
    await locator.evaluate((el) => {
      el.classList.add("demo-highlight-ring");
      setTimeout(() => {
        el.classList.remove("demo-highlight-ring");
      }, 2000);
    });
  } catch {
    // If element is not rendered, continue without hard crash
  }
}
