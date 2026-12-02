import type { AccessibilityImpact } from './nfr.types';

export interface FallbackDomScanOptions {
  readonly includeSelector?: string;
  readonly excludeSelectors?: readonly string[];
}

export interface FallbackA11yFinding {
  readonly id: string;
  readonly impact: AccessibilityImpact;
  readonly help: string;
  readonly targets: readonly string[];
  readonly nodesCount: number;
}

/**
 * Self-contained browser-side DOM accessibility fallback scanner (zero dependencies, zero expect()).
 * All helpers live inside collectFallbackDomViolations so page.evaluate() serializes cleanly.
 */
export function collectFallbackDomViolations(options: FallbackDomScanOptions = {}): FallbackA11yFinding[] {
  const out: FallbackA11yFinding[] = [];
  const root: ParentNode = (options.includeSelector ? document.querySelector(options.includeSelector) : null) ?? document;
  const excludes = options.excludeSelectors ?? [];

  const isExcluded = (el: Element): boolean =>
    excludes.some((sel) => {
      try { return Boolean(el.closest(sel)); } catch { return false; }
    });

  const isHidden = (el: Element): boolean => {
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true' || (typeof el.closest === 'function' && Boolean(el.closest('[hidden], [aria-hidden="true"]')))) return true;
    if (typeof getComputedStyle === 'function') {
      const style = getComputedStyle(el);
      if (style?.display === 'none' || style?.visibility === 'hidden') return true;
    }
    return false;
  };

  const visible = (selector: string): Element[] =>
    Array.from(root.querySelectorAll(selector)).filter((el) => !isHidden(el) && !isExcluded(el));

  const describeEl = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    const id = el.getAttribute('id')?.trim();
    if (id) return `${tag}#${id}`;
    const name = el.getAttribute('name')?.trim();
    if (name) return `${tag}[name="${name}"]`;
    const cls = (el.getAttribute('class') ?? '').trim().split(/\s+/).filter(Boolean)[0];
    return cls ? `${tag}.${cls}` : tag;
  };

  const getLabelledByText = (el: Element): string => {
    const ids = (el.getAttribute('aria-labelledby') ?? '').trim().split(/\s+/).filter(Boolean);
    return ids.map((id) => document.getElementById(id)?.textContent?.trim() ?? '').filter(Boolean).join(' ');
  };

  const hasAccessibleName = (el: Element): boolean => {
    if (el.getAttribute('aria-label')?.trim()) return true;
    if (getLabelledByText(el)) return true;
    if ((el.textContent ?? '').trim()) return true;
    if (el.getAttribute('title')?.trim()) return true;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') ?? '').toLowerCase();
    if (tag === 'input' && (type === 'button' || type === 'submit' || type === 'reset') && el.getAttribute('value')?.trim()) {
      return true;
    }
    const imgWithAlt = Array.from(el.querySelectorAll('img')).some((img) => Boolean(img.getAttribute('alt')?.trim()));
    if (imgWithAlt) return true;
    return Array.from(el.querySelectorAll('svg title')).some((t) => Boolean(t.textContent?.trim()));
  };

  const pushRule = (id: string, impact: AccessibilityImpact, help: string, nodes: Element[]) => {
    if (nodes.length === 0) return;
    out.push({ id, impact, help, targets: nodes.slice(0, 5).map(describeEl), nodesCount: nodes.length });
  };

  if (!document.documentElement?.getAttribute('lang')?.trim()) {
    out.push({ id: 'html-has-lang', impact: 'serious', help: '<html> element must have a lang attribute', targets: ['html'], nodesCount: 1 });
  }
  if (!document.title?.trim()) {
    out.push({ id: 'document-title', impact: 'serious', help: 'Document must have a non-empty <title>', targets: ['title'], nodesCount: 1 });
  }

  const imgsNoAlt = visible('img').filter((img) => {
    const role = (img.getAttribute('role') ?? '').toLowerCase();
    return role !== 'presentation' && role !== 'none' && !img.hasAttribute('alt');
  });
  pushRule('image-alt', 'critical', 'Images must have alternate text', imgsNoAlt);

  const labels = Array.from(document.querySelectorAll('label'));
  const formFields = visible(
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea'
  );
  const unlabeledFields = formFields.filter((el) => {
    if (el.getAttribute('aria-label')?.trim() || getLabelledByText(el) || el.getAttribute('title')?.trim()) return false;
    if (el.closest('label')?.textContent?.trim()) return false;
    const id = el.getAttribute('id')?.trim();
    if (id && labels.some((lbl) => lbl.getAttribute('for') === id && Boolean(lbl.textContent?.trim()))) return false;
    return true;
  });
  pushRule('label', 'critical', 'Form elements must have associated labels', unlabeledFields);

  const unnamedButtons = visible('button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"]')
    .filter((el) => !hasAccessibleName(el));
  pushRule('button-name', 'critical', 'Buttons must have discernible text', unnamedButtons);

  const unnamedLinks = visible('a[href], [role="link"]').filter((el) => !hasAccessibleName(el));
  pushRule('link-name', 'serious', 'Links must have discernible text', unnamedLinks);

  const headings = visible('h1, h2, h3, h4, h5, h6, [role="heading"][aria-level]');
  const headingLevels = headings
    .map((el) => {
      const m = /^h([1-6])$/i.exec(el.tagName);
      const lvl = m ? Number(m[1]) : Number(el.getAttribute('aria-level'));
      return { el, lvl };
    })
    .filter((h) => Number.isInteger(h.lvl) && h.lvl >= 1 && h.lvl <= 6);

  if (!headingLevels.some((h) => h.lvl === 1)) {
    out.push({ id: 'page-has-heading-one', impact: 'moderate', help: 'Page should contain a level-one heading', targets: ['body'], nodesCount: 1 });
  }
  const skippedHeadings: Element[] = [];
  let prevLevel = 0;
  for (const h of headingLevels) {
    if (prevLevel > 0 && h.lvl > prevLevel + 1) skippedHeadings.push(h.el);
    prevLevel = h.lvl;
  }
  pushRule('heading-order', 'moderate', 'Heading levels should only increase by one', skippedHeadings);

  if (!('matches' in root && typeof root.matches === 'function' && root.matches('main, [role="main"]')) && visible('main, [role="main"]').length === 0) {
    out.push({ id: 'landmark-one-main', impact: 'moderate', help: 'Document should have one main landmark', targets: ['body'], nodesCount: 1 });
  }

  const interactiveRoles = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem']);
  const nonFocusable = visible('div, span, li, p, section, article, img').filter((el) => {
    const role = (el.getAttribute('role') ?? '').toLowerCase();
    const interactive = el.hasAttribute('onclick') || interactiveRoles.has(role);
    if (!interactive || el.getAttribute('aria-disabled') === 'true') return false;
    if (el.closest('a[href], button')) return false;
    const rawTab = el.getAttribute('tabindex');
    return rawTab === null || rawTab.trim() === '' || Number.isNaN(Number(rawTab));
  });
  pushRule('interactive-focusable', 'serious', 'Interactive non-native elements must be keyboard focusable via tabindex', nonFocusable);

  const positiveTabindex = visible('[tabindex]').filter((el) => Number(el.getAttribute('tabindex')) > 0);
  pushRule('tabindex', 'serious', 'Elements should not have tabindex greater than zero', positiveTabindex);

  return out;
}
