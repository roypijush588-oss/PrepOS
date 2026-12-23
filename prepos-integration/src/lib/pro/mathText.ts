/**
 * Utilities for normalizing AI-generated Markdown + LaTeX math text
 * so remark-math + rehype-katex + remark-gfm render formulas, headings, lists, and tables consistently.
 */

import { bengaliDigitsToAscii, normalizeMathExpressionForComparison } from './mcqIntegrity.ts';

const CODE_SEGMENT_RE = /(```[\s\S]*?```|`[^`\n]+`)/g;
const BARE_LATEX_COMMAND_RE =
  /\\(?:d?frac|tfrac|cfrac|sqrt|times|div|pm|mp|neq|leq|geq|approx|equiv|implies|iff|cdot|theta|alpha|beta|gamma|delta|epsilon|phi|psi|omega|pi|sigma|lambda|mu|infty|sum|prod|int|lim|sin|cos|tan|cot|sec|csc|log|ln|binom|text|vec|hat|bar)\b/;

/**
 * Normalizes math delimiters and Markdown block spacing outside code blocks:
 * - Promotes single-line $$ ... $$ blocks onto multiline $$\n...\n$$ blocks so remark-math centers display equations
 * - Converts \[ ... \] -> $$ ... $$
 * - Converts \( ... \) -> $ ... $
 * - Trims inner whitespace inside single $ ... $ spans (remark-math v6 ignores `$ x $`)
 * - Adds safe outer spacing when $...$ touches Unicode letters (e.g., Bengali/Hindi)
 * - Converts Bengali numerals (০-৯) inside math spans to strict ASCII 0-9 digits
 * - Ensures blank lines before headings, lists, and GFM Markdown table blocks
 */
export function normalizeMathText(input: string): string {
  if (!input) return '';

  const segments = input.split(CODE_SEGMENT_RE);
  return segments
    .map((segment, idx) => {
      // Odd indices are fenced or inline code blocks captured by CODE_SEGMENT_RE
      if (idx % 2 === 1) {
        return segment;
      }

      let text = segment
        // Recover single-backslashed LaTeX commands corrupted into control characters
        .replace(/\u000c([a-zA-Z])/g, '\\f$1')
        .replace(/\u0008([a-zA-Z])/g, '\\b$1')
        .replace(/\u000d(ight|ho|angle|ceil|floor|m\b|arrow)/g, '\\r$1')
        .replace(/\t(an|heta|ext|imes|au|o\b|riangle|op|frac|ilde|iny|anh|herefore)/g, '\\t$1');

      // Repair accidental double-backslashed LaTeX commands inside math spans (e.g. \\frac -> \frac)
      text = text.replace(
        /(\$\$[\s\S]*?\$\$|\$(?!\$)[^$\n]+?\$(?!\$))/g,
        (mathSpan) =>
          mathSpan
            .replace(/\n(eq|otin|ot\b|abla|ewline)/g, '\\n$1')
            .replace(
              /(?<!\\)\\\\(d?frac|tfrac|cfrac|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|log|ln|sqrt|theta|alpha|beta|gamma|delta|epsilon|phi|psi|omega|pi|sigma|lambda|mu|pm|mp|times|div|cdot|approx|neq|leq|geq|equiv|implies|iff|text|left|right|sum|prod|int|lim|infty|partial|nabla|vec|hat|bar|binom)\b/g,
              '\\$1'
            )
      );

      // Promote single-line $$ ... $$ display equations onto separate block lines
      // (remark-math v6 parses single-line $$...$$ as inline math rather than centered display math).
      text = text.replace(
        /(?<!\\)\$\$([^\n$][\s\S]*?[^\n$]?)\$\$/g,
        (full, inner: string) => {
          if (inner.includes('\n')) return full;
          const trimmed = inner.trim();
          return trimmed ? `\n\n$$\n${trimmed}\n$$\n\n` : '';
        }
      );

      // Convert \[ ... \] display math to $$ ... $$
      text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_match, inner: string) => {
        const trimmed = inner.trim();
        return trimmed ? `\n$$\n${trimmed}\n$$\n` : '';
      });

      // Convert \( ... \) inline math to $ ... $
      text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_match, inner: string) => {
        const trimmed = inner.trim();
        return trimmed ? `$${trimmed}$` : '';
      });

      // Handle single-dollar inline math spans in one left-to-right pass so a prose gap
      // between two math spans (e.g. "$a$ এবং $b$") is never misread as a math span itself.
      // Trims inner whitespace, enforces ASCII 0-9 digits inside math, preserves currency,
      // and adds outer spacing when touching adjacent Unicode letters/digits.
      text = text.replace(
        /(?<!\\)(?<!\$)\$(?!\$)([^$\n]{1,220}?)(?<!\$)\$(?!\$)/g,
        (full, inner: string, offset: number, source: string) => {
          const trimmed = inner.trim();
          if (!trimmed) return full;
          if (/^\d[\d,.]*\s+[A-Za-z]{2,}\s+/.test(inner)) {
            return full;
          }
          const normalizedInner = bengaliDigitsToAscii(trimmed);
          const before = offset > 0 ? source[offset - 1] : '';
          const after = offset + full.length < source.length ? source[offset + full.length] : '';
          const needsLeadingSpace = before !== '' && /[\p{L}\p{M}\p{N}]/u.test(before);
          const needsTrailingSpace = after !== '' && /[\p{L}\p{M}]/u.test(after);
          return `${needsLeadingSpace ? ' ' : ''}$${normalizedInner}$${needsTrailingSpace ? ' ' : ''}`;
        }
      );

      // Wrap standalone/bare LaTeX math expressions that omitted $...$ delimiters
      // (e.g. MCQ options like "\frac{a+b}{b} = \frac{c+d}{d}").
      if (!text.includes('$') && !text.includes('\n') && BARE_LATEX_COMMAND_RE.test(text)) {
        const trimmedBare = text.trim();
        // Only auto-wrap when the string has no prose letters (allow Bengali digits ০-৯ so they normalize cleanly)
        if (trimmedBare && !/[\u0980-\u09E5\u09F0-\u09FF\u0900-\u097F]/.test(trimmedBare)) {
          text = `$${bengaliDigitsToAscii(trimmedBare)}$`;
        }
      }

      // Enforce strict ASCII 0-9 digits inside display $$...$$ math blocks as well
      text = text.replace(/\$\$[\s\S]*?\$\$/g, (displaySpan) => bengaliDigitsToAscii(displaySpan));

      // Promote standalone single-dollar equation lines in multiline prose (e.g. "standard form:\n$ax^2 + bx + c = 0$\nwhere...")
      // to display math blocks while leaving single-line inline expressions (MCQ options, badges) untouched.
      if (text.includes('\n')) {
        text = text.replace(
          /(^|\n)[ \t]*\$(?!\$)([^$\n]*?(?:=|\\frac|\\sum|\\int|\\approx|\\implies|\\iff)[^$\n]*?)\$(?!\$)[ \t]*(?=\n|$)/g,
          (_full, lead: string, inner: string) => {
            const trimmed = inner.trim();
            return trimmed ? `${lead}\n$$\n${trimmed}\n$$\n\n` : lead;
          }
        );

        // Promote bare standalone "Milestone N: Title" lines (no Markdown heading marker) into clean ### headings
        text = text.replace(
          /(^|\n)(Milestone \d+\s*:[^\n.!?]{3,90})(?=\n|$)/g,
          (_full, lead: string, heading: string) => `${lead}\n### ${heading.trim()}\n\n`
        );
      }

      // Ensure a blank line before Markdown headings when immediately following a non-heading text line
      text = text.replace(
        /([^\n])\n(#{1,4}[ \t]+\S)/g,
        '$1\n\n$2'
      );

      // Ensure a blank line before the start of a Markdown bullet/numbered list when preceded by a non-list line
      text = text.replace(
        /(^|\n)(?![ \t]*(?:[-*+]|\d+[.)])[ \t])([^\n]+)\n([ \t]*(?:[-*]|\d+[.)])[ \t]+\S)/g,
        '$1$2\n\n$3'
      );

      // Ensure a blank line immediately before a GFM table if directly preceded by a non-table line
      text = text.replace(
        /([^\n|][^\n]*)\n(\|[^\n]+\|\n\|[\s:|-]+\|)/g,
        '$1\n\n$2'
      );

      // Collapse 3+ consecutive newlines down to 2
      text = text.replace(/\n{3,}/g, '\n\n');

      return text;
    })
    .join('');
}

/**
 * Normalizes an answer/option comparison string so LaTeX whitespace or prefix letters
 * ("A. ", "B) ") do not break equality checks across Practice / Question Bank / Exam Booster.
 */
export function normalizeComparableAnswer(value: string): string {
  return bengaliDigitsToAscii(normalizeMathExpressionForComparison(value));
}
