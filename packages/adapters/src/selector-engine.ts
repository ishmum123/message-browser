import type { SelectorDiagnostic, SelectorTier } from '@message-browser/shared';

export interface SelectorCandidate {
  tier: SelectorTier;
  selector: string;
  description?: string;
}

export interface SelectorSpec {
  key: string;
  required?: boolean;
  candidates: readonly SelectorCandidate[];
}

export interface SelectorMatch<T extends Element = Element> {
  element: T;
  tier: SelectorTier;
  selector: string;
}

export interface SelectorAllMatch<T extends Element = Element> {
  elements: T[];
  tier: SelectorTier | null;
  selector: string | null;
}

export interface SelectorDiagnosisResult {
  diagnostics: SelectorDiagnostic[];
  missingRequired: string[];
  degraded: boolean;
}

export class SelectorEngine {
  private readonly defaultRoot?: ParentNode;

  constructor(defaultRoot?: ParentNode) {
    this.defaultRoot = defaultRoot;
  }

  private resolveRoot(root?: ParentNode): ParentNode | null {
    if (root) {
      return root;
    }
    if (this.defaultRoot) {
      return this.defaultRoot;
    }
    if (typeof globalThis.document !== 'undefined') {
      return globalThis.document;
    }
    return null;
  }

  queryOne<T extends Element = Element>(
    spec: SelectorSpec,
    root?: ParentNode,
  ): SelectorMatch<T> | null {
    const target = this.resolveRoot(root);
    if (!target || typeof target.querySelector !== 'function') {
      return null;
    }

    for (const candidate of spec.candidates) {
      try {
        const element = target.querySelector<T>(candidate.selector);
        if (element) {
          return {
            element,
            tier: candidate.tier,
            selector: candidate.selector,
          };
        }
      } catch {
        // Ignore invalid or unsupported CSS selectors (e.g. :has() or case-insensitive flags)
      }
    }

    return null;
  }

  queryAll<T extends Element = Element>(
    spec: SelectorSpec,
    root?: ParentNode,
  ): SelectorAllMatch<T> {
    const target = this.resolveRoot(root);
    if (!target || typeof target.querySelectorAll !== 'function') {
      return { elements: [], tier: null, selector: null };
    }

    for (const candidate of spec.candidates) {
      try {
        const nodes = target.querySelectorAll<T>(candidate.selector);
        if (nodes.length > 0) {
          return {
            elements: Array.from(nodes),
            tier: candidate.tier,
            selector: candidate.selector,
          };
        }
      } catch {
        // Ignore invalid or unsupported CSS selectors
      }
    }

    return { elements: [], tier: null, selector: null };
  }

  diagnose(
    specs: readonly SelectorSpec[],
    root?: ParentNode,
  ): SelectorDiagnosisResult {
    const diagnostics: SelectorDiagnostic[] = [];
    const missingRequired: string[] = [];
    let fellBackToStructural = false;

    for (const spec of specs) {
      const result = this.queryAll(spec, root);
      const matched = result.elements.length > 0;

      diagnostics.push({
        key: spec.key,
        matched,
        tier: result.tier,
        selector: result.selector,
        count: result.elements.length,
      });

      if (!matched && spec.required) {
        missingRequired.push(spec.key);
      }

      if (matched && result.tier === 'structural') {
        const hasSemanticCandidate = spec.candidates.some(
          (candidate) => candidate.tier === 'data' || candidate.tier === 'aria',
        );
        if (hasSemanticCandidate) {
          fellBackToStructural = true;
        }
      }
    }

    return {
      diagnostics,
      missingRequired,
      degraded: missingRequired.length > 0 || fellBackToStructural,
    };
  }
}
