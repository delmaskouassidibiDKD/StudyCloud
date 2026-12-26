/**
 * Moteur pur de réparation et assainissement LaTeX / KaTeX (zéro dépendance React/CSS, testable en Node).
 * Corrige les corruptions fréquentes des LLMs et du parsing JSON :
 * - Caractères de contrôle JSON (\x0c -> \f, \x08 -> \b, \t devant ext/imes/heta/au/an -> \t, \x0b -> \v, \r devant ight/ho -> \r)
 * - Vecteurs et accents collés (\vecV_N -> \vec{V}_N, \vecI_1 -> \vec{I}_1, vecV'_R -> \vec{V}'_R, vecI_N -> \vec{I}_N)
 * - Unités cassées (\textV -> \text{V}, 230/\text{V} ou \dfrac{230}{textV} -> 230\text{ V}, \angle -20^\circ \ V -> \angle -20^\circ \text{ V})
 * - Formules électrotechniques / mathématiques orphelines hors délimiteurs $...$
 */

export function isMathToken(token: string): boolean {
  const t = token.trim();
  if (!t) return false;
  // Ne JAMAIS convertir \text{...}, \mathrm{...}, \mathbf{...} ou textV/textA en numérateur/dénominateur de fraction
  if (/^\\?(?:text|mathrm|mathbf)\b/i.test(t) || /^text[A-Za-zΩµ°]+$/i.test(t)) return false;
  if (/^\d+(?:\.\d+)?(?:\^\d+)?$/.test(t)) return true;
  if (/^\\[a-zA-Z]+(?:_[0-9a-zA-Z]+)?$/.test(t)) return true;
  if (/^[a-zA-Z](?:_[0-9a-zA-Z]+|\d+)?$/.test(t)) return true;
  if (/^(?:[0-9a-zA-Z_\\^]+)$/.test(t)) {
    const commonWords = /^(?:series|parallel|serie|parallele|input|output|feedback|filter|filtre|gain|signal|circuit|ground|masse|and|or|et|ou|in|out|to|from|for|pour|avec|sans|dans|sur|soit|donc|comme|page|fig|figure|step|etape|part|partie|case|cas|true|false|yes|no|min|max|all|low|high|band|stop|pass|notch|trap|mode|type|left|right|gauche|droite|the|this|that|with|without|between|about|maybe|suggests|removes|removing|leaving|replaces|replacing|inductor|capacitor|resistor|impedance|resistance|transfer|function|frequency|pulsation|tension|courant|ampli|op-amp|aop)$/i;
    if (commonWords.test(t)) return false;
    if (t.length >= 4 && !/[0-9_\\^]/.test(t)) return false;
    return true;
  }
  return false;
}

export function repairCommonLatexTypos(input: string, insideMath = false): string {
  if (!input || typeof input !== 'string') return '';
  let res = input;

  // 1. Récupération des séquences d'échappement avalées par JSON.parse (avant tout autre traitement)
  res = res
    .replace(/[\x0c\u000c]/g, '\\f')
    .replace(/[\x08\u0008]/g, '\\b')
    .replace(/\t(?=(?:ext|imes|heta|au|an|ilde|riangle|op)\b|ext\{|ext[A-Z])/g, '\\t')
    .replace(/[\x0b\u000b](?=(?:ec|arepsilon|arphi|artheta|dots|ert))/g, '\\v')
    .replace(/\r(?!\n)(?=(?:ight|ho|angle|ceil|floor|m\b))/g, '\\r');

  // 2. Réparer les commandes \vec, \hat, \bar, \tilde, \dot, \overline, \underline collées à une lettre
  res = res
    .replace(/\\vec([A-Za-z])(?![a-z])/g, '\\vec{$1}')
    .replace(/\\(hat|bar|tilde|dot|ddot|overline|underline)([A-Z])(?![a-z])/g, '\\$1{$2}')
    // Réparer vecV'_R, vecI_N, vecU_1 privés de leur antislash (majuscule juste après "vec")
    .replace(/(?<!\\)\bvec([A-Z])(['’]?(?:_(?:\{[^{}]+\}|[0-9a-zA-Z]+))?)(?![a-z])/g, '\\vec{$1}$2')
    // Réparer \textV, \textA, \textHz, \textkV -> \text{V}, \text{A}...
    .replace(/\\text([A-ZΩµ°]{1,4})\b/g, '\\text{$1}')
    // Réparer les fractions absurdes créées sur une unité : \dfrac{230}{textV}, \frac{230}{\text{V}} -> 230\text{ V}
    .replace(
      /\\d?frac\{\s*(\d+(?:[.,]\d+)?)\s*\}\{\s*(?:\\?text\{?\s*)?(V|A|W|Hz|kHz|MHz|kV|mV|mA|kW|MW|VA|kVA|var|kvar|dB|s|ms|rad|Ω|\\Omega)\s*\}?\s*\}/g,
      '$1\\text{ $2}'
    )
    // Réparer 230/\text{V}, 230/textV -> 230\text{ V}
    .replace(
      /(\d+(?:[.,]\d+)?)\s*\/\s*(?:\\text\{?\s*|\btext)(V|A|W|Hz|kHz|MHz|kV|mV|mA|kW|MW|VA|kVA|var|kvar|dB)\}?/g,
      '$1\\text{ $2}'
    )
    // Réparer les espaces échappés devant une unité physique (\ V, \ A, \ W, \ Hz...) -> \text{ V}
    .replace(
      /\\\s+(V|A|W|Hz|kHz|MHz|kV|mV|mA|kW|MW|VA|kVA|var|kvar|dB|s|ms|rad|Ω)(?![a-zA-Z])/g,
      '\\text{ $1}'
    );

  // 3. Réparer textV / textA nu, piège '%' commentaire KaTeX, et parenthèses de prose française collées dans le mode math
  if (insideMath) {
    res = res
      .replace(/(?<!\\)\btext(V|A|W|Hz|kHz|MHz|kV|mV|mA|kW|MW|VA|kVA|var|kvar|dB)\b/g, '\\text{ $1}')
      .replace(/(?<!\\)\bangle\b/g, '\\angle')
      .replace(/(?<!\\)\bcirc\b/g, '\\circ')
      // Empêcher les indices illégaux KaTeX issus de polices PDF legacy (_% commentaire, _' prime en indice, _( nu)
      .replace(/(?<!\\)_%/g, '_1')
      .replace(/(?<!\\)_'/g, '_2')
      .replace(/(?<!\\)_\((?=\s*[=,)\\]|$)/g, '_3')
      .replace(/(?<!\\)%/g, '\\%')
      // Réparer les notes explicatives françaises piégées entre parenthèses dans $...$ (ex: (valable seulement avec neutre connecté))
      .replace(/\(\s*([a-zA-ZÀ-ÿ]{3,}(?:\s+[a-zA-ZÀ-ÿ'’]{2,}){1,})\s*\)/g, '\\text{ ($1)}');
  } else {
    res = res
      .replace(
        /(\d+(?:[.,]\d+)?)\s*\btext(V|A|W|Hz|kHz|MHz|kV|mV|mA|kW|MW|VA|kVA|var|kvar|dB)\b/g,
        '$1\\text{ $2}'
      )
      .replace(/(?<!\\)_%/g, '_1')
      .replace(/(?<!\\)_'/g, '_2')
      .replace(/(?<!\\)_\((?=\s*[=,)\\]|$)/g, '_3');
  }

  return res;
}

export function containsNaturalLanguageProse(line: string): boolean {
  if (!line || typeof line !== 'string') return false;
  const stripped = line
    .replace(/\\(?:dfrac|frac|sqrt|boxed|underline|overline|vec|overrightarrow|hat|widehat|bar|tilde|angle|circ|omega|alpha|beta|gamma|delta|epsilon|varepsilon|theta|lambda|mu|pi|rho|sigma|tau|phi|varphi|psi|eta|Omega|Delta|times|approx|infty|pm|to|Rightarrow|leftarrow|Leftarrow|quad|qquad|left|right|sum|int|prod|lim|cdot|text|mathrm|mathbf|cos|sin|tan)\b/gi, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[$_{}^=+\-*/()\[\]0-9.:,;?!|~<>'’]/g, ' ');
  const words = stripped.match(/[a-zA-ZÀ-ÿ]{3,}/g) || [];
  const mathKeywords = new Set(['max', 'min', 'cos', 'sin', 'tan', 'log', 'exp', 'sup', 'inf', 'lim', 'det', 'arg', 'var', 'kvar', 'kva', 'mhz', 'khz']);
  const proseWords = (words as string[]).filter(w => !mathKeywords.has(w.toLowerCase()));
  return proseWords.length >= 2;
}

export function stripAiReasoningScratchpad(text: string): string {
  if (!text || typeof text !== 'string') return '';
  let cleaned = text;

  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  cleaned = cleaned.replace(/<thought>[\s\S]*?<\/thought>/gi, '').trim();
  cleaned = cleaned.replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, '').trim();

  cleaned = cleaned.replace(/<think>[\s\S]*$/gi, '').trim();
  cleaned = cleaned.replace(/<thought>[\s\S]*$/gi, '').trim();
  cleaned = cleaned.replace(/<reasoning>[\s\S]*$/gi, '').trim();

  const reasoningMonologuePatterns = [
    /^(?:[\s\S]*?\b(?:Let['’]s think|Waitcheck|The figure caption|doesn['’]t indicate|We need infer|retire la self['’]? ambiguous|Thisisaband-stop|Actually in the original circuit)\b[\s\S]*?\n\n)/i,
    /^(?:(?:out and feedback branches|Standard active first-order|The figure caption text)[\s\S]*?\n\n)/i,
  ];

  for (const pat of reasoningMonologuePatterns) {
    if (pat.test(cleaned)) {
      cleaned = cleaned.replace(pat, '').trim();
    }
  }

  const frenchOrHeadingIdx = cleaned.search(/(?:\n\s*|^)(?:#{1,3}\s+|(?:\*\*|__)?(?:Question|Exercice|[EÉ]tape|Partie|Démonstration|Calcul|Analyse|Pour|Dans|Soit|On|Le|La|Les|D'après|Notons|Considérons)\b)/i);
  if (frenchOrHeadingIdx > 0 && frenchOrHeadingIdx < 1500) {
    const preamble = cleaned.slice(0, frenchOrHeadingIdx);
    if (/\b(?:think|wait|circuit|maybe|suggests|removes|removing|leaving|replaces|sistor|op-amp|inverting|feedback|series|parallel|branch|figure|caption|infer)\b/i.test(preamble) &&
        !/\b(?:bonjour|voici|étudiant|question|résolution|exercice)\b/i.test(preamble)) {
      cleaned = cleaned.slice(frenchOrHeadingIdx).trim();
    }
  }

  return cleaned;
}

export function convertAsciiMathToLatex(text: string): string {
  if (!text || typeof text !== 'string') return '';
  let res = repairCommonLatexTypos(text, false);

  res = res.replace(/\\frac\b/g, '\\dfrac');

  res = res
    .replace(/(?<!\\)\bunderline([A-Za-z])(?:_([0-9a-zA-Z]+))?/g, '\\underline{$1}$2')
    .replace(/(?<!\\)\bunderline\{/g, '\\underline{')
    .replace(/(?<!\\)\bdfrac\b/g, '\\dfrac')
    .replace(/(?<!\\)\bleft\(/g, '\\left(')
    .replace(/(?<!\\)\bright\)/g, '\\right)')
    .replace(/(?<!\\)\bmathrm\{/g, '\\mathrm{')
    .replace(/(?<!\\)\binfty\b/g, '\\infty')
    .replace(/(?<!\\)\bomega_0\b/g, '\\omega_0')
    .replace(/(?<!\\)\bomega\b/g, '\\omega')
    .replace(/(?<!\\)\bDelta\s*([a-zA-Z])/g, '\\Delta $1');

  res = res.replace(/\\dfrac\{([^{}]+)\}\{\\dfrac\}\{([^{}]+)\}/g, '\\dfrac{$1}{$2}');

  res = res
    .replace(/π/g, '\\pi')
    .replace(/ω_0|ω0|ω₀/g, '\\omega_0')
    .replace(/ω/g, '\\omega')
    .replace(/(?<=[0-9\s])kΩ\b/gi, '\\text{ k}\\Omega')
    .replace(/(?<=[0-9\s])MΩ\b/gi, '\\text{ M}\\Omega')
    .replace(/Ω/g, '\\Omega')
    .replace(/µ/g, '\\mu')
    .replace(/≠/g, '\\neq')
    .replace(/≈/g, '\\approx')
    .replace(/≤/g, '\\le')
    .replace(/≥/g, '\\ge');

  res = res
    .replace(/√\(([^)]+)\)/g, '\\sqrt{$1}')
    .replace(/√([a-zA-Z0-9_]+)/g, '\\sqrt{$1}')
    .replace(/\bsqrt\(([^)]+)\)/gi, '\\sqrt{$1}')
    .replace(/(?<!\\)\bsqrt\{/g, '\\sqrt{');

  res = res
    .replace(/w0/g, '\\omega_0')
    .replace(/w_0/g, '\\omega_0')
    .replace(/\bf0\b/g, 'f_0')
    .replace(/\bf_0\b/g, 'f_0')
    .replace(/\bQ0\b/g, 'Q_0')
    .replace(/\bQ_0\b/g, 'Q_0')
    .replace(/\bA0\b/g, 'A_0')
    .replace(/\bA_0\b/g, 'A_0')
    .replace(/\bR1\b/g, 'R_1')
    .replace(/\bR2\b/g, 'R_2')
    .replace(/\bC1\b/g, 'C_1')
    .replace(/\bC2\b/g, 'C_2');

  res = res
    .replace(/jw\b/g, 'j\\omega')
    .replace(/\bj\s*w\b/g, 'j\\omega')
    .replace(/\bw\s*\/\s*\\omega_0/g, '\\dfrac{\\omega}{\\omega_0}')
    .replace(/\\omega_0\s*\/\s*w\b/g, '\\dfrac{\\omega_0}{\\omega}');

  res = res.replace(/\\sqrt\{([A-Za-z0-9_\\]+)\s*\/\s*([A-Za-z0-9_\\]+)\}/g, (match, n, d) => {
    if (!isMathToken(n) || !isMathToken(d)) return match;
    return `\\sqrt{\\dfrac{${n}}{${d}}}`;
  });

  res = res.replace(/([A-Za-z0-9_\\\s^+\-*]+?)\s*\/\s*\[([^\]]+)\]/g, (match, n, d) => {
    if (!isMathToken(n)) return match;
    return `\\dfrac{${n}}{${d}}`;
  });
  res = res.replace(/([A-Za-z0-9_\\\s^+\-*]+?)\s*\/\s*\(([^()]+)\)/g, (match, n, d) => {
    if (!isMathToken(n)) return match;
    return `\\dfrac{${n}}{${d}}`;
  });

  for (let i = 0; i < 3; i++) {
    res = res.replace(/\(([^()]+)\)\s*\/\s*\(([^()]+)\)/g, '\\dfrac{$1}{$2}');
    res = res.replace(/\(([^()]+)\)\s*\/\s*([0-9a-zA-Z_\\]+)/g, (match, n, d) => {
      if (!isMathToken(d)) return match;
      return `\\dfrac{${n}}{${d}}`;
    });
    res = res.replace(/([0-9a-zA-Z_\\]+)\s*\/\s*\(([^()]+)\)/g, (match, n, d) => {
      if (!isMathToken(n)) return match;
      return `\\dfrac{${n}}{${d}}`;
    });
  }

  res = res.replace(/([0-9a-zA-Z_\\]+)\s*\/\s*(\\sqrt\{[^}]+\})/g, (match, n, d) => {
    if (!isMathToken(n)) return match;
    return `\\dfrac{${n}}{${d}}`;
  });

  const nonFractionSlashPairs = /^(?:IP\/IK|IK\/IP|AC\/DC|DC\/AC|BT\/HT|HT\/BT|MT\/BT|HTA\/BT|HTB\/HTA|ON\/OFF|OFF\/ON|UI\/UX|UX\/UI|BF\/HF|HF\/BF|CA\/CC|CC\/CA|TT\/TN|TN\/TT|V\/F|F\/V|E\/S|S\/E|I\/O|O\/I|Q\/R|N\/A|H\/F|M\/F|A\/B|O\/N|R\/W|km\/h|m\/s|m\/min|tr\/min|rad\/s|Wh\/kg|kWh\/an|L\/min|g\/mol|mol\/L|J\/kg|N\/m|V\/m|A\/m|dB\/dec|dB\/oct)$/i;
  const valueWithUnitRe = /^\d+(?:[.,]\d+)?(?:V|kV|mV|A|mA|W|kW|MW|Hz|kHz|MHz|VA|kVA|Ah|mAh|mm|cm|km|kg|ms|min|Go|Mo|Ko|To|dB)$/i;
  res = res.replace(/([0-9a-zA-Z_\\^]+)\s*\/\s*([0-9a-zA-Z_\\^]+)/g, (match, n, d) => {
    const compact = `${n}/${d}`;
    if (
      match.includes('http') ||
      nonFractionSlashPairs.test(compact) ||
      (/^[A-Z]{2,4}$/.test(n) && /^[A-Z]{2,4}$/.test(d)) ||
      (valueWithUnitRe.test(n) && valueWithUnitRe.test(d)) ||
      (/^\d{2,4}$/.test(n) && valueWithUnitRe.test(d)) ||
      (/\d{2,4}\/\d{1,3}/.test(match) && !/[a-zA-Z_\\]/.test(match))
    ) {
      return match;
    }
    if (!isMathToken(n) || !isMathToken(d)) {
      return match;
    }
    return `\\dfrac{${n}}{${d}}`;
  });

  res = res.replace(/²/g, '^2').replace(/³/g, '^3');
  res = res.replace(/\[\s*(\\dfrac\{[^{}]+\}\{[^{}]+\})\s*\]/g, '$1');
  res = res.replace(/\\dfrac\{([^{}]+)\}\{\\dfrac\}\{([^{}]+)\}/g, '\\dfrac{$1}{$2}');

  return res;
}

function healMathLine(rawLine: string, inlineMode: boolean): string {
  let line = rawLine.trim();
  if (!line) return '';

  const seemsMath = /[=+\-*/^√π]|\\(?:d?frac|sqrt|omega|alpha|beta|pi|boxed|vec|angle|circ|overline|underline)|(?:\b(?:w0|f0|Q0|A0|R1|R2|Cp)\b)/.test(line);
  if (seemsMath) {
    line = convertAsciiMathToLatex(line);
  }

  const hasLatexCmds = /\\(?:d?frac|sqrt|boxed|underline|overline|vec|overrightarrow|hat|widehat|bar|tilde|angle|circ|omega|alpha|beta|gamma|delta|epsilon|varepsilon|theta|lambda|mu|pi|rho|sigma|tau|phi|varphi|psi|eta|Omega|Delta|times|approx|infty|pm|to|Rightarrow|leftarrow|Leftarrow|quad|qquad|left|right|sum|int|prod|lim|cdot|text|mathrm|mathbf)\b/i.test(line);

  if (!hasLatexCmds) return line;

  const hasProse = containsNaturalLanguageProse(line);

  const isEntireEquationLine = !hasProse && (
    /^\\(?:boxed|underline|overline|vec|overrightarrow|hat|bar|d?frac|sqrt)/.test(line) ||
    /^[A-Za-z0-9\(\)\,\s\\_']+\s*=\s*[^=]+$/.test(line) ||
    /^[\$\s]*[A-Za-z0-9\(\)\,\s\\_']+(=|\\approx|\\to|\\Rightarrow)/.test(line)
  );

  if (isEntireEquationLine) {
    let cleanEq = line.replace(/(?<!\\)\$/g, '').trim();

    cleanEq = cleanEq
      .replace(/\\text\{\s*k\s*\\?\s*Omega\s*\}/gi, '\\text{k}\\Omega')
      .replace(/k\s*\\Omega/gi, '\\text{k}\\Omega');

    let openBraces = (cleanEq.match(/\{/g) || []).length;
    let closeBraces = (cleanEq.match(/\}/g) || []).length;
    while (closeBraces > openBraces && cleanEq.endsWith('}')) {
      cleanEq = cleanEq.slice(0, -1);
      closeBraces--;
    }
    if (openBraces > closeBraces) {
      cleanEq += '}'.repeat(openBraces - closeBraces);
    }

    return inlineMode ? `$${cleanEq}$` : `$$${cleanEq}$$`;
  }

  if (!line.includes('$')) {
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0 && colonIdx < line.length - 2) {
      const prefix = line.substring(0, colonIdx + 1);
      const remainder = line.substring(colonIdx + 1).trim();
      const remainderHasLatex = /\\(?:d?frac|sqrt|boxed|underline|overline|vec|angle|circ|omega|alpha|beta|pi|Delta|infty|left|right)\b|(?:\b(?:w0|f0|Q0|A0|R1|R2)\b)/i.test(remainder);
      if (remainderHasLatex && !containsNaturalLanguageProse(remainder)) {
        return `${prefix} $${remainder}$`;
      }
    }
    if (!hasProse) {
      if (
        /^[A-Za-z\(\)\,\s\\']+=/.test(line) ||
        /^\\(?:d?frac|sqrt|boxed|left|right|underline|overline|vec|hat|bar)/.test(line) ||
        /\\(?:d?frac|sqrt|boxed|underline|overline|vec|angle|circ|omega|alpha|beta|pi|Delta|infty)\b/.test(line)
      ) {
        return inlineMode ? `$${line}$` : `$$${line}$$`;
      }
    }
  }

  return line;
}

function wrapOrphanSymbolsAndFixDollars(text: string): string {
  if (!text || typeof text !== 'string') return '';
  let res = text
    .replace(/\n\s*:\s*\n/g, ' : ')
    .replace(/^[ \t]*:[ \t]*$/gm, '')
    .replace(/^[ \t]*:[ \t]+/gm, '')
    .replace(/\${2,}\s*\${2,}/g, '$$')
    .replace(/\${3,}/g, '$$');

  res = res.replace(/\\(omega|Omega|tau|alpha|beta|pi|Delta|theta|mu)\s+_([0-9a-zA-Z]+)/g, '\\$1_$2');

  const lines = res.split('\n');
  res = lines.map(line => {
    if (!line.includes('$')) return line;
    const singleMatches = line.replace(/\$\$/g, '').match(/\$/g);
    const singleCount = singleMatches ? singleMatches.length : 0;
    if (singleCount % 2 !== 0) {
      const colonEqMatch = line.match(/^(.*?:)\s*([A-Za-z0-9_\\[\]\(\)\s=+\-*/^,.;~|]+?)\$$/);
      if (colonEqMatch) {
        return `${colonEqMatch[1]} $ ${colonEqMatch[2].trim()} $`;
      }
      const eqMatch = line.match(/^(.*?=\s*)([^=]+)\$$/);
      if (eqMatch) {
        return `${eqMatch[1]} $ ${eqMatch[2].trim()} $`;
      }
      return line.replace(/\$/, '');
    }
    return line;
  }).join('\n');

  // 3a. Envelopper les équations scientifiques & électrotechniques orphelines dans la prose (ex: \vec{V}_N = 60 \angle -20^\circ \text{ V})
  res = res.replace(
    /(?<!\$)(?:\\(?:vec|underline|overline|hat|bar|tilde|overrightarrow)\{[^{}]+\}(?:['’]+)?(?:_(?:\{[^{}]+\}|[0-9a-zA-Z]+))?|\\Delta\s*[A-Za-z]|[A-Za-z][A-Za-z0-9_|']*(?:\([^()\n]{1,12}\))?)\s*=\s*(?:[^.,;\n$](?!\s+(?:et|ou|si|car|donc|avec|pour|dans|sur|en|de|du|des|la|le|les|un|une|qui|que|où)\b))*?\\(?:d?frac|sqrt|omega|Omega|pi|approx|times|Delta|log|exp|cdot|angle|circ|vec|text|mathrm|pm|le|ge|neq)(?:[^.,;\n$](?!\s+(?:et|ou|si|car|donc|avec|pour|dans|sur|en|de|du|des|la|le|les|un|une|qui|que|où)\b))*/g,
    (match) => {
      const trimmed = match.trim().replace(/[.,;:\s]+$/, '');
      const trailing = match.slice(match.indexOf(trimmed) + trimmed.length);
      if (trimmed.includes('$') || trimmed.length < 5) return match;
      return `$${trimmed}$${trailing}`;
    }
  );

  // 3b. Envelopper les quantités numériques avec \text{...} orphelines (ex: (230\text{ V}) -> ($230\text{ V}$))
  res = res.replace(
    /(?<!\$|\w)(-?\d+(?:[.,]\d+)?\s*\\text\{\s*[A-Za-zΩµ°/%]{1,8}\s*\})(?!\$)/g,
    '$$$1$'
  );

  return res;
}

function extractBalancedLatexCommand(str: string, startIdx: number): { fullMatch: string; endIdx: number } | null {
  const cmdMatch = str.slice(startIdx).match(/^\\(?:d?frac|sqrt|boxed|underline|overline|vec|overrightarrow|hat|widehat|bar|tilde|text|mathrm|mathbf)\b/);
  if (!cmdMatch) {
    const symbolMatch = str.slice(startIdx).match(/^\\(?:omega|Omega|tau|pi|Delta|theta|alpha|beta|gamma|lambda|mu|rho|sigma|phi|varphi|psi|eta|infty|approx|pm|times|cdot|angle|circ)(?:['’]+)?(?:_(?:\{[^{}]+\}|[0-9a-zA-Z]+)|\^(?:\{[^{}]+\}|[0-9a-zA-Z]+))*\b/);
    if (symbolMatch) {
      return { fullMatch: symbolMatch[0], endIdx: startIdx + symbolMatch[0].length };
    }
    return null;
  }
  const cmd = cmdMatch[0];
  let idx = startIdx + cmd.length;
  const expectedArgs = cmd.includes('frac') ? 2 : 1;
  const args: string[] = [];

  while (args.length < expectedArgs && idx < str.length) {
    while (idx < str.length && str[idx] !== '{' && /\s/.test(str[idx])) {
      idx++;
    }
    if (str[idx] !== '{') break;

    const openIdx = idx;
    let depth = 0;
    while (idx < str.length) {
      if (str[idx] === '{') depth++;
      else if (str[idx] === '}') {
        depth--;
        if (depth === 0) {
          args.push(str.slice(openIdx, idx + 1));
          idx++;
          break;
        }
      }
      idx++;
    }
  }

  if (args.length === expectedArgs) {
    const suffixMatch = str.slice(idx).match(/^(?:['’]+|_(?:\{[^{}]+\}|[0-9a-zA-Z]+)|\^(?:\{[^{}]+\}|[0-9a-zA-Z]+))+/);
    if (suffixMatch) {
      idx += suffixMatch[0].length;
    }
    return { fullMatch: str.slice(startIdx, idx), endIdx: idx };
  }
  return null;
}

function wrapOrphanLatexInDollars(text: string): string {
  if (!text || !text.includes('\\')) return text;

  let result = '';
  let i = 0;
  let inSingleDollar = false;
  let inDoubleDollar = false;

  while (i < text.length) {
    if (text.startsWith('$$', i)) {
      inDoubleDollar = !inDoubleDollar;
      result += '$$';
      i += 2;
      continue;
    }
    if (text[i] === '$' && !inDoubleDollar) {
      inSingleDollar = !inSingleDollar;
      result += '$';
      i++;
      continue;
    }

    if (inSingleDollar || inDoubleDollar) {
      result += text[i];
      i++;
      continue;
    }

    if (text[i] === '\\') {
      const balanced = extractBalancedLatexCommand(text, i);
      if (balanced) {
        result += `$${balanced.fullMatch}$`;
        i = balanced.endIdx;
        continue;
      }
    }

    result += text[i];
    i++;
  }

  return result;
}

export function sanitizeLatexInput(rawText: string, inlineMode: boolean): string {
  if (!rawText || typeof rawText !== 'string') return '';

  // 0. Réparation globale des corruptions JSON / LaTeX AVANT extraction des blocs $...$
  const mathPlaceholders: string[] = [];
  let protectedText = repairCommonLatexTypos(rawText, false)
    .replace(/\${2,}\s*\${2,}/g, '$$')
    .replace(/\${3,}/g, '$$')
    .replace(/\\\[([\s\S]*?)\\\]/g, '$$$$$1$$$$')
    .replace(/\\\(([\s\S]*?)\\\)/g, '$$$1$$');

  protectedText = protectedText.replace(/\$\$([\s\S]+?)\$\$/g, (_match, mathContent) => {
    const cleanMath = repairCommonLatexTypos(String(mathContent).replace(/(?<!\\)\$/g, '').trim(), true);
    const token = `__STUDYCLOUD_PROTECTED_BLOCK_${mathPlaceholders.length}__`;
    mathPlaceholders.push(`$$${cleanMath}$$`);
    return token;
  });

  protectedText = protectedText.replace(/\$([^\$\n\r]+?)\$/g, (_match, mathContent) => {
    const cleanMath = repairCommonLatexTypos(String(mathContent).replace(/(?<!\\)\$/g, '').trim(), true);
    const token = `__STUDYCLOUD_PROTECTED_INLINE_${mathPlaceholders.length}__`;
    mathPlaceholders.push(`$${cleanMath}$`);
    return token;
  });

  let sanitized = wrapOrphanSymbolsAndFixDollars(protectedText)
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

  const lines = sanitized.split('\n');
  sanitized = lines.map(l => healMathLine(l, inlineMode)).join('\n');

  sanitized = sanitized
    .replace(/\\text\{\s*\\d?frac\{([^{}]+)\}\{([^{}]+)\}\s*\}/gi, '\\text{ $1/$2 }')
    .replace(/\\text\{\s*([^{}\\]*)\\d?frac\{([^{}]+)\}\{([^{}]+)\}([^{}\\]*)\s*\}/gi, '\\text{ $1 $2/$3 $4 }')
    .replace(/\\text\{([a-zA-Z0-9\s,\/]+)(?=\s*(?:\$|\\approx|\\le|\\ge|=|\n|$))/g, '\\text{$1}');

  sanitized = sanitized
    .replace(/\\text\{([^{}]*)\}\s*\\?\$+(\\?Omega|\bOmega\b)/gi, '\\text{$1 }\\Omega')
    .replace(/\\text\{([^{}]*)\\?\$+(\\?Omega|\bOmega\b)\}/gi, '\\text{$1 }\\Omega')
    .replace(/\\text\{([^{}]*)\\?\$+([^{}]*)\}/gi, '\\text{$1$2}')
    .replace(/([0-9]+)\s*k\s*\\?\$+(\\?Omega|\bOmega\b)/gi, '$1 \\text{ k}\\Omega')
    .replace(/([a-zA-Z0-9])\s*\\?\$+(\\?Omega|\bOmega\b)/gi, '$1 \\Omega')
    .replace(/\\\$+(\\?Omega|\bOmega\b)/gi, '\\Omega')
    .replace(/\bk\s*\\?\$+(\\?Omega)\$?/gi, '\\text{k }\\Omega')
    .replace(/\\k\\Omega\b/gi, '\\text{k}\\Omega');

  sanitized = wrapOrphanLatexInDollars(sanitized);

  mathPlaceholders.forEach((mathBlock, pIdx) => {
    sanitized = sanitized
      .replace(`__STUDYCLOUD_PROTECTED_BLOCK_${pIdx}__`, mathBlock)
      .replace(`__STUDYCLOUD_PROTECTED_INLINE_${pIdx}__`, mathBlock);
  });

  return sanitized;
}

export function latexToReadableUnicode(latex: string): string {
  if (!latex || typeof latex !== 'string') return '';
  return repairCommonLatexTypos(latex, true)
    .replace(/(?<!\\)\$/g, '')
    .replace(/\\vec\{([^{}]+)\}/g, '$1⃗')
    .replace(/\\overrightarrow\{([^{}]+)\}/g, '$1⃗')
    .replace(/\\overline\{([^{}]+)\}/g, '$1̄')
    .replace(/\\underline\{([^{}]+)\}/g, '$1')
    .replace(/\\text\{([^{}]+)\}/g, '$1')
    .replace(/\\mathrm\{([^{}]+)\}/g, '$1')
    .replace(/\\mathbf\{([^{}]+)\}/g, '$1')
    .replace(/\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1) / ($2)')
    .replace(/\\sqrt\{([^{}]+)\}/g, '√($1)')
    .replace(/\\angle\b/g, '∠')
    .replace(/\^\\circ\b/g, '°')
    .replace(/\\circ\b/g, '°')
    .replace(/\\times\b/g, '×')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\le(?:q)?\b/g, '≤')
    .replace(/\\ge(?:q)?\b/g, '≥')
    .replace(/\\neq\b/g, '≠')
    .replace(/\\to\b/g, '→')
    .replace(/\\Rightarrow\b/g, '⇒')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\omega_0\b/g, 'ω₀')
    .replace(/\\omega\b/g, 'ω')
    .replace(/\\Omega_0\b/g, 'Ω₀')
    .replace(/\\Omega\b/g, 'Ω')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\Delta\b/g, 'Δ')
    .replace(/\\tau\b/g, 'τ')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\gamma\b/g, 'γ')
    .replace(/\\theta\b/g, 'θ')
    .replace(/\\varphi\b|\\phi\b/g, 'φ')
    .replace(/\\mu\b/g, 'μ')
    .replace(/\\lambda\b/g, 'λ')
    .replace(/\\sigma\b/g, 'σ')
    .replace(/\\quad|\\qquad/g, ' ')
    .replace(/\\left\(|\\right\)/g, '')
    .replace(/\\left\[|\\right\]/g, '')
    .replace(/\\([a-zA-Z]+)/g, '$1')
    .replace(/\{([^{}]+)\}/g, '$1')
    .trim();
}
