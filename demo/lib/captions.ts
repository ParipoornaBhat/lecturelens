import type { Page } from "@playwright/test";

/**
 * Injects a floating caption bar overlay at the bottom center of the page.
 */
export async function initCaptions(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (document.getElementById("demo-caption-styles")) return;

    const style = document.createElement("style");
    style.id = "demo-caption-styles";
    style.innerHTML = `
      #demo-caption-container {
        position: fixed;
        bottom: 36px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 2147483645;
        pointer-events: none;
        max-width: 85%;
        transition: opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1), transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
        opacity: 0;
      }

      #demo-caption-container.demo-caption-visible {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }

      #demo-caption-container.demo-caption-hidden {
        opacity: 0;
        transform: translateX(-50%) translateY(12px);
      }

      .demo-caption-pill {
        display: flex;
        align-items: center;
        gap: 12px;
        background: rgba(15, 23, 42, 0.88);
        border: 1px solid rgba(255, 255, 255, 0.18);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        padding: 12px 24px;
        border-radius: 9999px;
        box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.3);
      }

      .demo-caption-indicator {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: #38bdf8;
        box-shadow: 0 0 10px #38bdf8;
        flex-shrink: 0;
        animation: demo-pulse-anim 2s infinite ease-in-out;
      }

      @keyframes demo-pulse-anim {
        0%, 100% { opacity: 0.5; transform: scale(0.9); }
        50% { opacity: 1; transform: scale(1.15); }
      }

      .demo-caption-text {
        color: #ffffff;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 17px;
        font-weight: 500;
        line-height: 1.4;
        letter-spacing: 0.01em;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
      }
    `;
    document.head.appendChild(style);

    if (!document.getElementById("demo-caption-container")) {
      const container = document.createElement("div");
      container.id = "demo-caption-container";
      container.className = "demo-caption-hidden";
      container.innerHTML = `
        <div class="demo-caption-pill">
          <div class="demo-caption-indicator"></div>
          <div id="demo-caption-label" class="demo-caption-text"></div>
        </div>
      `;
      document.body.appendChild(container);
    }
  });
}

/**
 * Updates the caption bar text with a smooth transition.
 */
export async function setCaption(page: Page, text: string): Promise<void> {
  await initCaptions(page);

  await page.evaluate((text) => {
    const container = document.getElementById("demo-caption-container");
    const label = document.getElementById("demo-caption-label");
    if (!container || !label) return;

    label.textContent = text;
    container.classList.remove("demo-caption-hidden");
    container.classList.add("demo-caption-visible");
  }, text);
}

/**
 * Hides the caption bar.
 */
export async function hideCaption(page: Page): Promise<void> {
  await page.evaluate(() => {
    const container = document.getElementById("demo-caption-container");
    if (!container) return;
    container.classList.remove("demo-caption-visible");
    container.classList.add("demo-caption-hidden");
  });
}
