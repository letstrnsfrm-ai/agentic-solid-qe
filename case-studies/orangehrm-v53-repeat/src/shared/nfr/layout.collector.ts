import type { Page } from '@playwright/test';
import type { NfrSeverity } from './nfr.types';

export interface LayoutAuditPolicy {
  readonly checkHorizontalOverflow: boolean;
  readonly maxOverflowPx: number;
  readonly checkBrokenImages: boolean;
  readonly allowBrokenImagePatterns?: readonly string[];
}

export interface BrokenImageInfo {
  readonly src: string;
  readonly alt: string;
}

export interface LayoutSnapshot {
  readonly url: string;
  readonly viewportWidth: number;
  readonly scrollWidth: number;
  readonly imagesChecked: number;
  readonly brokenImages: readonly BrokenImageInfo[];
}

export interface LayoutFinding {
  readonly category: 'horizontal-overflow' | 'broken-image';
  readonly severity: NfrSeverity;
  readonly message: string;
  readonly detail?: string;
}

export interface LayoutAuditReport {
  readonly url: string;
  readonly viewportWidth: number;
  readonly scrollWidth: number;
  readonly overflowPx: number;
  readonly imagesChecked: number;
  readonly brokenImages: readonly BrokenImageInfo[];
  readonly hardFailures: readonly LayoutFinding[];
  readonly warnings: readonly LayoutFinding[];
  readonly summary: string;
}

function matchesAnyPattern(value: string, patterns: readonly string[] | undefined): boolean {
  if (!patterns || patterns.length === 0) return false;
  return patterns.some((raw) => {
    try {
      return new RegExp(raw, 'i').test(value);
    } catch {
      return value.includes(raw);
    }
  });
}

/**
 * Pure Layout & Responsive Health Collector (SRP — zero dependencies, zero expect()).
 * Detects horizontal overflow and broken visible images (naturalWidth === 0 or incomplete).
 */
export class LayoutCollector {
  async capture(page: Page): Promise<LayoutSnapshot> {
    const url = page.url();
    const raw = await page.evaluate(() => {
      const docEl = document.documentElement;
      const viewportWidth = docEl?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 0) || 0;
      const scrollWidth = docEl?.scrollWidth ?? viewportWidth;
      const imgs = Array.from(document.querySelectorAll('img'));
      const brokenImages: Array<{ src: string; alt: string }> = [];

      for (const img of imgs) {
        const hiddenByStyle =
          typeof getComputedStyle === 'function' && getComputedStyle(img)?.display === 'none';
        if (hiddenByStyle || img.hasAttribute('hidden')) continue;
        if (!img.complete || img.naturalWidth === 0) {
          brokenImages.push({
            src: img.currentSrc || img.getAttribute('src') || '(no-src)',
            alt: img.alt || '',
          });
        }
      }

      return { viewportWidth, scrollWidth, imagesChecked: imgs.length, brokenImages };
    });

    return { url, ...raw };
  }

  evaluate(snapshot: LayoutSnapshot, policy: LayoutAuditPolicy): LayoutAuditReport {
    const overflowPx = Math.max(0, snapshot.scrollWidth - snapshot.viewportWidth);
    const hardFailures: LayoutFinding[] = [];
    const warnings: LayoutFinding[] = [];

    if (policy.checkHorizontalOverflow && overflowPx > policy.maxOverflowPx) {
      hardFailures.push({
        category: 'horizontal-overflow',
        severity: 'hard-fail',
        message: `Horizontal overflow of ${overflowPx}px exceeds allowed ${policy.maxOverflowPx}px (scrollWidth=${snapshot.scrollWidth}, viewportWidth=${snapshot.viewportWidth}).`,
        detail: `${snapshot.scrollWidth}px > ${snapshot.viewportWidth}px`,
      });
    }

    const filteredBroken = policy.checkBrokenImages
      ? snapshot.brokenImages.filter((img) => !matchesAnyPattern(img.src, policy.allowBrokenImagePatterns))
      : [];

    for (const img of filteredBroken.slice(0, 20)) {
      hardFailures.push({
        category: 'broken-image',
        severity: 'hard-fail',
        message: `Broken image detected: ${img.src}${img.alt ? ` (alt="${img.alt}")` : ''}.`,
        detail: img.src,
      });
    }

    const summary =
      hardFailures.length === 0 && warnings.length === 0
        ? `[layout] Clean (overflow=${overflowPx}px, ${snapshot.imagesChecked} images checked, 0 broken).`
        : `[layout] ${hardFailures.length} hard failure(s), ${warnings.length} warning(s): ${hardFailures
            .slice(0, 3)
            .map((f) => f.category)
            .join(', ')}`;

    return {
      url: snapshot.url,
      viewportWidth: snapshot.viewportWidth,
      scrollWidth: snapshot.scrollWidth,
      overflowPx,
      imagesChecked: snapshot.imagesChecked,
      brokenImages: filteredBroken,
      hardFailures,
      warnings,
      summary,
    };
  }

  async audit(page: Page, policy: LayoutAuditPolicy): Promise<LayoutAuditReport> {
    return this.evaluate(await this.capture(page), policy);
  }
}
