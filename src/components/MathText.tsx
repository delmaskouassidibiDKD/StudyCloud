import React, { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import {
  repairCommonLatexTypos,
  containsNaturalLanguageProse,
  stripAiReasoningScratchpad,
  convertAsciiMathToLatex,
  sanitizeLatexInput,
  latexToReadableUnicode,
} from '../utils/latexRepair';

export {
  repairCommonLatexTypos,
  stripAiReasoningScratchpad,
  convertAsciiMathToLatex,
  sanitizeLatexInput,
  latexToReadableUnicode,
};

interface MathTextProps {
  text?: string;
  content?: string;
  className?: string;
  inline?: boolean;
}

/**
 * Tentative de rendu KaTeX avec réparation automatique si la formule comporte une erreur de syntaxe mineure
 */
export function renderKaTeXSafe(mathExpr: string, displayMode: boolean): string | null {
  let trimmed = repairCommonLatexTypos(mathExpr.trim(), true);
  if (!trimmed) return '';

  // 1. Éliminer impérativement tout dollar résiduel '$' qui se serait glissé À L'INTÉRIEUR de l'expression mathématique
  trimmed = trimmed.replace(/(?<!\\)\$/g, '').trim();

  // 2. Forcer \dfrac pour que la barre horizontale soit toujours bien nette
  trimmed = trimmed.replace(/\\frac\b/g, '\\dfrac');

  // 3. Réparation de l'équilibre des accolades { ... }
  let openBraces = (trimmed.match(/\{/g) || []).length;
  let closeBraces = (trimmed.match(/\}/g) || []).length;
  while (closeBraces > openBraces && trimmed.endsWith('}')) {
    trimmed = trimmed.slice(0, -1);
    closeBraces--;
  }
  if (openBraces > closeBraces) {
    trimmed += '}'.repeat(openBraces - closeBraces);
  }

  try {
    const html = katex.renderToString(trimmed, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
    if (html.includes('katex-error') || html.includes('#cc0000')) {
      const repaired = trimmed
        .replace(/\\underline\{([^{}]+)\}/g, '$1')
        .replace(/\\([a-zA-Z]+)\{/g, (m, cmd) =>
          ['dfrac', 'sqrt', 'text', 'mathrm', 'mathbf', 'boxed', 'vec', 'overline', 'hat', 'bar', 'tilde', 'overrightarrow', 'widehat'].includes(cmd) ? m : `{`
        );
      const secondTry = katex.renderToString(repaired, { displayMode, throwOnError: false, strict: false });
      if (!secondTry.includes('katex-error') && !secondTry.includes('#cc0000')) {
        return secondTry;
      }
      return `<span class="inline-math font-semibold text-inherit select-text">${String(latexToReadableUnicode(trimmed) || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}</span>`;
    }
    return html;
  } catch {
    return `<span class="inline-math font-semibold text-inherit select-text">${String(latexToReadableUnicode(trimmed) || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}</span>`;
  }
}

export const MathText: React.FC<MathTextProps> = ({
  text,
  content,
  className = '',
  inline = false,
}) => {
  const sourceText = text ?? content ?? '';

  const renderedContent = useMemo(() => {
    if (!sourceText || typeof sourceText !== 'string') return null;

    const trimmed = sourceText.trim();

    if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
      const pureMath = trimmed.slice(2, -2).trim();
      const isBlock = !inline;
      const html = renderKaTeXSafe(pureMath, isBlock);
      if (html) {
        return (
          <span
            className={isBlock ? "my-3 block overflow-x-auto custom-scrollbar text-center py-1 select-text text-[1.18em]" : "inline-math mx-1.5 inline-block align-middle select-text text-[1.12em]"}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      }
    }

    if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length > 2 && !trimmed.slice(1, -1).includes('$')) {
      const pureMath = trimmed.slice(1, -1).trim();
      const html = renderKaTeXSafe(pureMath, false);
      if (html) {
        return (
          <span
            className="inline-math mx-1.5 inline-block align-middle select-text text-[1.12em]"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      }
    }

    const sanitized = sanitizeLatexInput(sourceText, inline);
    const regex = /(\$\$[\s\S]+?\$\$|\$[^\$\n\r]+?\$)/g;
    const parts = sanitized.split(regex);

    return parts.map((part, idx) => {
      if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
        const math = part.slice(2, -2).trim();
        const isBlock = !inline;
        const html = renderKaTeXSafe(math, isBlock);
        if (html) {
          return (
            <span
              key={idx}
              className={isBlock ? "my-3 block overflow-x-auto custom-scrollbar text-center py-1 select-text text-[1.15em]" : "inline-math mx-1.5 inline-block align-middle select-text text-[1.12em]"}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }
        return <span key={idx} className="font-semibold text-inherit select-text">{latexToReadableUnicode(math)}</span>;
      }

      if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
        const math = part.slice(1, -1).trim();

        if (containsNaturalLanguageProse(math)) {
          const splitIdx = math.search(/[:=]\s*\\?[a-zA-Z0-9]/);
          if (splitIdx > 0) {
            const prosePart = math.slice(0, splitIdx + 1);
            const formulaPart = math.slice(splitIdx + 1).trim();
            const formulaHtml = renderKaTeXSafe(formulaPart, false);
            return (
              <span key={idx}>
                <span>{prosePart} </span>
                {formulaHtml ? (
                  <span
                    className="inline-math mx-1.5 inline-block align-middle select-text text-[1.12em]"
                    dangerouslySetInnerHTML={{ __html: formulaHtml }}
                  />
                ) : (
                  <span className="font-mono text-inherit opacity-85">{formulaPart}</span>
                )}
              </span>
            );
          }
          return <span key={idx}> {math} </span>;
        }

        const html = renderKaTeXSafe(math, false);
        if (html) {
          return (
            <span
              key={idx}
              className="inline-math mx-1.5 inline-block align-middle select-text text-[1.12em]"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }
        return <span key={idx} className="font-mono text-inherit opacity-85">{part}</span>;
      }

      const subParts = part.split(/(\*\*[^*]+\*\*)/g);
      return (
        <span key={idx}>
          {subParts.map((sub, sIdx) => {
            if (sub.startsWith('**') && sub.endsWith('**') && sub.length > 4) {
              return (
                <strong key={sIdx} className="font-bold text-inherit">
                  {sub.slice(2, -2)}
                </strong>
              );
            }
            return sub;
          })}
        </span>
      );
    });
  }, [sourceText, inline]);

  if (inline) {
    return <span className={className}>{renderedContent}</span>;
  }

  return <div className={className}>{renderedContent}</div>;
};

export const MathRenderer: React.FC<MathTextProps> = (props) => {
  return <MathText {...props} />;
};

export default MathText;
