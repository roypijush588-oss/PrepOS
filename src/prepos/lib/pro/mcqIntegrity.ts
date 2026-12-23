/**
 * Shared MCQ integrity, numeral-consistency, and answer/explanation alignment helpers.
 * Pure TypeScript (no DOM or Node APIs) so both server validators and client UI reuse one source of truth.
 */

const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BENGALI_DIGIT_RE = /[০-৯]/g;
const ASCII_DIGIT_RE = /[0-9]/;
const LATEX_MATH_SIGNAL_RE = /\$|\\(?:frac|dfrac|tfrac|cfrac|sqrt|times|div|pm|mp|neq|leq|geq|implies|iff|cdot|theta|alpha|beta|gamma|delta|pi|sigma|lambda|infty|sin|cos|tan|cot|sec|csc|log|ln|text|left|right)\b/;

export function bengaliDigitsToAscii(input: string): string {
  if (!input) return input;
  return input.replace(BENGALI_DIGIT_RE, (ch) => {
    const idx = BENGALI_DIGITS.indexOf(ch);
    return idx >= 0 ? String(idx) : ch;
  });
}

export function hasBengaliDigits(input: string): boolean {
  return /[০-৯]/.test(input);
}

export function hasAsciiDigits(input: string): boolean {
  return ASCII_DIGIT_RE.test(input);
}

/**
 * Ensures consistent numerals across a single MCQ (question, options, answer, explanation).
 * If any part uses English/ASCII digits (0-9) or LaTeX math (which renders ASCII digits),
 * converts Bengali digits (০-৯) to ASCII digits across the entire MCQ so the UI never
 * switches mid-question from English numerals (e.g. "3, 5, 12") to Bengali ("২, ৩, ৪, ৫").
 */
export function normalizeMcqBundleNumerals<
  T extends {
    text: string;
    options?: string[];
    answer: string;
    explanation?: string;
  },
>(item: T): T {
  const combined = [
    item.text,
    ...(item.options ?? []),
    item.answer,
    item.explanation ?? '',
  ].join('\n');

  const usesBengali = hasBengaliDigits(combined);
  if (!usesBengali) {
    return item;
  }

  const usesAsciiOrLatex = hasAsciiDigits(combined) || LATEX_MATH_SIGNAL_RE.test(combined);
  if (!usesAsciiOrLatex) {
    return item;
  }

  return {
    ...item,
    text: bengaliDigitsToAscii(item.text),
    ...(item.options ? { options: item.options.map((opt) => bengaliDigitsToAscii(opt)) } : {}),
    answer: bengaliDigitsToAscii(item.answer),
    ...(typeof item.explanation === 'string'
      ? { explanation: bengaliDigitsToAscii(item.explanation) }
      : {}),
  };
}

/**
 * Normalizes an option/answer/expression for robust equivalence matching across:
 * - option letter prefixes ("A. ", "B) ")
 * - math delimiters ($...$, \(...\))
 * - simple LaTeX fractions (\frac{5}{4} -> 5/4)
 * - Bengali vs English digits (৩ -> 3)
 * - spacing around math operators and colons ("5 : 4" -> "5:4")
 */
export function normalizeMathExpressionForComparison(value: string): string {
  if (!value) return '';
  let out = bengaliDigitsToAscii(value)
    .replace(/^(?:option\s+)?\(?[A-Da-d]\)?[.)]\s+/i, '')
    .replace(/\\\(|\\\)|\\\[|\\\]/g, '')
    .replace(/\$/g, '')
    .replace(/\\(?:d|t|c)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2')
    .replace(/\\text\s*\{([^{}]+)\}/g, '$1')
    .replace(/\\left|\\right/g, '')
    .replace(/\\(?:cdot|times)/g, '*')
    .replace(/\\div/g, '/')
    .replace(/\\implies/g, '=>')
    .replace(/\\neq/g, '!=')
    .replace(/\\leq/g, '<=')
    .replace(/\\geq/g, '>=')
    .replace(/\\,/g, ' ')
    .replace(/\s*([:/=+\-*])\s*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  // Strip trailing sentence punctuation often captured from explanations
  out = out.replace(/[।.,;!?]+$/g, '').trim();
  return out;
}

/**
 * Matches a raw MCQ answer string against 4 options, handling exact strings,
 * letter prefixes ("A", "B.", "Option C"), LaTeX/whitespace variance, and Bengali/English digits.
 */
export function reconcileMcqOptionAnswer(options: string[], rawAnswer: string): string | null {
  if (!Array.isArray(options) || options.length < 2) return null;
  const trimmedAnswer = String(rawAnswer ?? '').trim();
  if (!trimmedAnswer) return null;

  // 1. Exact match
  const exact = options.find((opt) => opt.trim() === trimmedAnswer);
  if (exact !== undefined) return exact.trim();

  // 2. Option letter indicator ("A", "B.", "(C)", "Option D")
  const letterMatch = trimmedAnswer.match(/^(?:option\s+)?\(?([A-Da-d])\)?(?:[.)])?$/i);
  if (letterMatch) {
    const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) {
      return options[idx].trim();
    }
  }

  // 3. Letter prefix with body ("B. 5 : 4") — verify body matches the option text
  const prefixedMatch = trimmedAnswer.match(/^(?:option\s+)?\(?([A-Da-d])\)?[.)]\s+(.+)$/i);
  if (prefixedMatch) {
    const idx = prefixedMatch[1].toUpperCase().charCodeAt(0) - 65;
    const bodyNorm = normalizeMathExpressionForComparison(prefixedMatch[2]);
    if (idx >= 0 && idx < options.length) {
      const optNorm = normalizeMathExpressionForComparison(options[idx]);
      if (bodyNorm && optNorm && bodyNorm === optNorm) {
        return options[idx].trim();
      }
    }
    // If body matches a different option verbatim, trust the body match
    if (bodyNorm) {
      const bodyOption = options.find(
        (opt) => normalizeMathExpressionForComparison(opt) === bodyNorm
      );
      if (bodyOption) return bodyOption.trim();
    }
  }

  // 4. Normalized expression equality (handles $...$, \frac, spacing, Bengali↔English digits)
  const ansNorm = normalizeMathExpressionForComparison(trimmedAnswer);
  if (!ansNorm) return null;

  const matched = options.find(
    (opt) => normalizeMathExpressionForComparison(opt) === ansNorm
  );
  return matched ? matched.trim() : null;
}

const SELF_CONTRADICTION_PATTERNS: RegExp[] = [
  // Bengali self-correction / missing-option / fake-answer admissions
  /বিকল্প(?:ে|গুলিতে|টিতে)?\s*(?:নেই|নয়|পাওয়া\s*যায়নি|অনুপস্থিত)/,
  /অপশন(?:ে|গুলিতে|টিতে)?\s*(?:নেই|নয়|পাওয়া\s*যায়নি|অনুপস্থিত)/,
  /(?:বিকল্প|অপশন)\s*(?:সংশোধন|ভুল|ত্রুটিপূর্ণ|সঠিক\s*নয়)/,
  /প্রশ্ন(?:টি|ে)?\s*(?:ভুল|ত্রুটিপূর্ণ|সঠিক\s*নয়|অসম্পূর্ণ)/,
  /এখানে\s*ভুল/,
  /ধরা\s*যাক\s*(?:বিকল্প|অপশন)/,
  /অন্য\s*কিছু\s*হয়/,
  /সঠিক\s*ধরা\s*হলো/,
  /(?:মিলানোর|মেলানোর)\s*জন্য/,
  /পুনঃপরীক্ষা/,
  /(?:^|[\s,(।])ভুল\s*,/,
  /(?:^|[\s,(।])যাই\s*হোক\s*,/,
  /(?:^|[\s,(।])আচ্ছা\s*,/,
  /বিকল্প\s*ভুল\s*বা/,
  // English self-correction / missing-option / fake-answer admissions
  /\bnot\s+(?:in|among|present in)\s+the\s+(?:given\s+)?options\b/i,
  /\bnone\s+of\s+the\s+(?:given\s+)?options\s+match\b/i,
  /\bclosest\s+(?:available\s+)?option\b/i,
  /\btypo\s+in\s+(?:the\s+)?(?:question|options?)\b/i,
  /\bassuming\s+(?:the\s+)?(?:question|options?)\b/i,
  /\b(?:question|option)\s+(?:is\s+)?incorrect\b/i,
  /\banswer\s+mismatch\b/i,
  /\boption\s+mismatch\b/i,
  /\bwait\s*,/i,
  /\bactually\s*,\s*(?:the\s+)?(?:correct|right|real)\s+answer\b/i,
  /\blet['’]?s\s+recheck\b/i,
  /\bfor\s+matching\s+the\s+options?\b/i,
];

const COMPACT_NUMERIC_CLAIM_RE = /^-?\d+(?:\.\d+)?(?:\s*[:/]\s*-?\d+(?:\.\d+)?)?$/;

function splitClaimAlternatives(rawClaim: string): string[] {
  const cleaned = rawClaim
    .replace(/^\s*(?:হলো|হল|হবে|হয়|is|=|:)\s*/i, '')
    .replace(/\s*(?:হবে|হয়|হলো|হল|আসছে|আসে)\s*$/i, '')
    .replace(/[।.,;!?)]+$/g, '')
    .trim();
  if (!cleaned) return [];

  // Split expressions like "5/4 বা 5 : 4" or "5/4 or 5:4"
  const parts = cleaned
    .split(/\s+(?:বা|অথবা|or)\s+/i)
    .map((p) => p.replace(/[।.,;!?)]+$/g, '').trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [cleaned];
}

function extractExplicitFinalAnswerClaims(explanation: string): string[] {
  if (!explanation) return [];
  const text = bengaliDigitsToAscii(explanation).trim();
  const patterns: RegExp[] = [
    // Explicit "সঠিক উত্তর ..."
    /সঠিক\s*উত্তর(?:\s*(?:টি|হলো|হল|হবে|হয়|[:=]))+\s*([^\n।;]+)/g,
    /সঠিক\s*উত্তর\s+([$\d\\a-zA-Z:/+\-.^() ]{1,40}?)(?=[।.\n;,]|$)/g,
    // Bengali result phrasing at sentence end ("উত্তরপদটি 3 হবে", "অনুপাতটি হলো 5/4 বা 5 : 4")
    /(?:উত্তরটি|উত্তরপদটি|পূর্বপদটি|অনুপাতটি|সংখ্যাটি|নির্ণেয়\s*(?:মান|উত্তর|অনুপাত|সংখ্যা))\s*(?:হলো|হল|হবে|হয়|=|:)\s*([^\n।;]+?)(?:\s*(?:হবে|হয়|হলো|হল))?(?=[।.\n;]|$)/g,
    /(?:উত্তরটি|উত্তরপদটি|পূর্বপদটি|অনুপাতটি|সংখ্যাটি|নির্ণেয়\s*(?:মান|উত্তর|অনুপাত|সংখ্যা))\s+([^\n।;=]{1,36}?)\s+(?:হবে|হয়|হলো|হল)(?=[।.\n;]|$)/g,
    // English final answer phrasing
    /(?:the\s+)?(?:correct|final)\s+answer\s*(?:is|=|:)\s*([^\n.;]+)/gi,
    /(?:^|[.!?\n]\s*)answer\s*(?:is|=|:)\s*([^\n.;]+)/gi,
  ];

  const found: Array<{ index: number; values: string[] }> = [];
  for (const re of patterns) {
    re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const candidate = match[1]?.trim();
      if (!candidate) continue;
      // Ignore long narrative clauses
      if (candidate.length > 64) continue;
      const values = splitClaimAlternatives(candidate);
      if (values.length > 0) {
        found.push({ index: match.index, values });
      }
    }
  }

  if (found.length === 0) return [];
  // Prefer the concluding claim closest to the end of the explanation
  found.sort((a, b) => a.index - b.index);
  return found[found.length - 1].values;
}

export interface McqIntegrityReport {
  isValid: boolean;
  reason: string | null;
  isCorruptedExplanation: boolean;
  mismatchedOption?: string;
  claimedAnswer?: string;
}

/**
 * Inspects an MCQ's options, answer, and explanation to catch:
 * 1. Declared answer missing from the 4 options
 * 2. Self-contradicting / rambling / fake-answer admissions in explanation
 * 3. Explanation concluding a different option than `answer`
 * 4. Explanation concluding a numeric value/ratio that is not in ANY option
 */
export function detectMcqExplanationIssues(params: {
  text: string;
  options: string[];
  answer: string;
  explanation: string;
}): McqIntegrityReport {
  const { options, answer, explanation } = params;

  if (!Array.isArray(options) || options.length !== 4) {
    return {
      isValid: false,
      reason: 'MCQ must have exactly 4 options.',
      isCorruptedExplanation: false,
    };
  }

  const matchedAnswer = reconcileMcqOptionAnswer(options, answer);
  if (!matchedAnswer) {
    return {
      isValid: false,
      reason: `Declared answer "${answer}" does not match any of the 4 options.`,
      isCorruptedExplanation: false,
    };
  }

  const trimmedExplanation = (explanation ?? '').trim();
  if (!trimmedExplanation) {
    return {
      isValid: true,
      reason: null,
      isCorruptedExplanation: false,
    };
  }

  // 1. Detect explicit self-contradiction / rambling / "option missing" text
  for (const pattern of SELF_CONTRADICTION_PATTERNS) {
    if (pattern.test(trimmedExplanation)) {
      return {
        isValid: false,
        reason: 'Explanation admits an error, mismatch, or missing option.',
        isCorruptedExplanation: true,
      };
    }
  }

  // 2. Detect excessive stream-of-consciousness backtracking (multiple ellipses + long text)
  const ellipsisCount = (trimmedExplanation.match(/\.{3}|…/g) ?? []).length;
  if (ellipsisCount >= 2 && trimmedExplanation.length > 260) {
    return {
      isValid: false,
      reason: 'Explanation contains rambling self-corrections.',
      isCorruptedExplanation: true,
    };
  }

  // 3. Compare explicit concluding answer claim in explanation against declared answer & options
  const claims = extractExplicitFinalAnswerClaims(trimmedExplanation);
  if (claims.length > 0) {
    const answerNorm = normalizeMathExpressionForComparison(matchedAnswer);
    const matchesDeclared = claims.some(
      (claim) => normalizeMathExpressionForComparison(claim) === answerNorm
    );

    if (!matchesDeclared) {
      // Check if any claim unambiguously matches a DIFFERENT option
      for (const claim of claims) {
        const claimNorm = normalizeMathExpressionForComparison(claim);
        if (!claimNorm) continue;
        const otherOption = options.find(
          (opt) => normalizeMathExpressionForComparison(opt) === claimNorm
        );
        if (otherOption && normalizeMathExpressionForComparison(otherOption) !== answerNorm) {
          return {
            isValid: false,
            reason: `Explanation concludes "${otherOption}", contradicting marked answer "${matchedAnswer}".`,
            isCorruptedExplanation: true,
            mismatchedOption: otherOption,
            claimedAnswer: claim,
          };
        }
      }

      // Check if a clean compact numeric/fraction/ratio claim isn't in ANY of the 4 options
      const allOptionsNorm = new Set(
        options.map((opt) => normalizeMathExpressionForComparison(opt))
      );
      const compactNumericClaims = claims
        .map((c) => normalizeMathExpressionForComparison(c))
        .filter((norm) => COMPACT_NUMERIC_CLAIM_RE.test(norm));

      if (
        compactNumericClaims.length > 0 &&
        compactNumericClaims.every((norm) => !allOptionsNorm.has(norm))
      ) {
        return {
          isValid: false,
          reason: `Explanation concludes "${compactNumericClaims[0]}", which is not among the 4 options.`,
          isCorruptedExplanation: true,
          claimedAnswer: compactNumericClaims[0],
        };
      }
    }
  }

  return {
    isValid: true,
    reason: null,
    isCorruptedExplanation: false,
  };
}

/**
 * Returns true if the MCQ likely requires mathematical or quantitative verification
 * (contains digits, ratios, LaTeX, fractions, equations, or algebra variables).
 */
export function isQuantitativeMcq(item: {
  text: string;
  options?: string[];
}): boolean {
  const combined = bengaliDigitsToAscii([item.text, ...(item.options ?? [])].join(' '));
  if (/\\(?:frac|dfrac|tfrac|sqrt|times|div|pm|neq|leq|geq|sin|cos|tan|log|sum|int)\b/.test(combined)) {
    return true;
  }
  if (/\d+\s*:\s*\d+|\d+\s*\/\s*\d+|[=+\-*/^]/.test(combined)) {
    return true;
  }
  // Has at least 2 numeric tokens or algebra letters x/y/a/b/c alongside Bengali/English prompt
  const numbers = combined.match(/\d+/g);
  if (numbers && numbers.length >= 2) {
    return true;
  }
  return false;
}
