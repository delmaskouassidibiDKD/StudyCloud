import React, { Suspense, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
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

const LazyChatMermaidCard = React.lazy(() => import('./ChatMermaidCard'));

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

const REMARK_PLUGINS: any[] = [remarkGfm, [remarkMath, { singleDollarTextMath: true }]];
const REHYPE_PLUGINS: any[] = [
  [
    rehypeKatex,
    {
      strict: false,
      throwOnError: false,
      errorColor: 'inherit',
      output: 'htmlAndMathml',
    },
  ],
];

/**
 * Tentative de rendu KaTeX direct avec réparation automatique (utilisé pour le chemin rapide mono-formule)
 */
export function renderKaTeXSafe(mathExpr: string, displayMode: boolean): string | null {
  let trimmed = repairCommonLatexTypos(mathExpr.trim(), true);
  if (!trimmed) return '';

  trimmed = trimmed.replace(/(?<!\\)\$/g, '').trim();
  trimmed = trimmed.replace(/\\frac\b/g, '\\dfrac');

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

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  const trimmed = href.trim().toLowerCase();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('mailto:') || trimmed.startsWith('#');
}

/**
 * Prépare le texte pour remark-math :
 * - Répare les corruptions LaTeX/JSON via sanitizeLatexInput
 * - Évite que remark-math ne parse une phrase de prose entourée par erreur de $...$
 * - Promote \frac -> \dfrac dans les expressions mathématiques pour une lisibilité scolaire optimale
 */
function prepareMarkdownForAst(sourceText: string, inline: boolean): string {
  // Protéger les blocs de code clôturés (ex: ```mermaid, ```python) contre la réécriture mathématique
  const preservedFences: string[] = [];
  const withoutFences = sourceText.replace(/```[\s\S]*?```/g, (block) => {
    const idx = preservedFences.length;
    preservedFences.push(block);
    return `___SC_FENCE_KEEP_${idx}___`;
  });

  const sanitized = sanitizeLatexInput(withoutFences, inline);
  const mathReady = sanitized.replace(/(\$\$[\s\S]+?\$\$|\$[^\$\n\r]+?\$)/g, (block) => {
    const isDisplay = block.startsWith('$$') && block.endsWith('$$') && block.length > 4;
    const inner = (isDisplay ? block.slice(2, -2) : block.slice(1, -1)).trim();
    if (!inner) return '';
    if (!isDisplay && containsNaturalLanguageProse(inner)) {
      const splitIdx = inner.search(/[:=]\s*\\?[a-zA-Z0-9]/);
      if (splitIdx > 0) {
        const prosePart = inner.slice(0, splitIdx + 1);
        const formulaPart = inner.slice(splitIdx + 1).trim().replace(/\\frac\b/g, '\\dfrac');
        return `${prosePart} $${formulaPart}$`;
      }
      return inner;
    }
    const normalized = inner.replace(/\\frac\b/g, '\\dfrac');
    return isDisplay ? (inline ? `$${normalized}$` : `\n\n$$\n${normalized}\n$$\n\n`) : `$${normalized}$`;
  });

  if (preservedFences.length === 0) return mathReady;
  return mathReady.replace(/___SC_FENCE_KEEP_(\d+)___/g, (_m, idxStr) => preservedFences[Number(idxStr)] || '');
}

const INLINE_MD_COMPONENTS: Record<string, React.ComponentType<any>> = {
  p: ({ children }) => <>{children}</>,
  div: ({ children }) => <span>{children}</span>,
  strong: ({ children }) => <strong className="font-bold text-inherit">{children}</strong>,
  em: ({ children }) => <em className="italic text-inherit">{children}</em>,
  code: ({ children }) => (
    <code className="px-1 py-0.5 rounded bg-black/10 dark:bg-white/10 font-mono text-[0.9em]">{children}</code>
  ),
  a: ({ href, children }) =>
    isSafeHref(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className="underline decoration-orange-500/70 hover:text-orange-400">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
};

const BLOCK_MD_COMPONENTS: Record<string, React.ComponentType<any>> = {
  p: ({ children }) => <p className="my-1.5 first:mt-0 last:mb-0 leading-relaxed break-words">{children}</p>,
  strong: ({ children }) => <strong className="font-bold text-inherit">{children}</strong>,
  em: ({ children }) => <em className="italic text-inherit">{children}</em>,
  ul: ({ children }) => <ul className="my-2 pl-5 list-disc space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 pl-5 list-decimal space-y-1">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed break-words">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 pl-3 border-l-2 border-orange-500/80 opacity-90 italic">{children}</blockquote>
  ),
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const langMatch = String(className || '').match(/language-([a-z0-9_-]+)/i);
    if (langMatch && langMatch[1].toLowerCase() === 'mermaid') {
      const mermaidSource = String(children || '').replace(/\n$/, '');
      return (
        <Suspense
          fallback={
            <div className="my-3 rounded-xl border border-slate-700/70 bg-slate-900/60 px-4 py-3 text-xs text-slate-400">
              Construction du schéma vectoriel...
            </div>
          }
        >
          <LazyChatMermaidCard code={mermaidSource} />
        </Suspense>
      );
    }
    const isBlock = Boolean(langMatch);
    if (isBlock) {
      return (
        <pre className="my-2 p-3 rounded-lg bg-slate-950/90 text-slate-100 border border-slate-700/80 overflow-x-auto text-xs font-mono leading-relaxed">
          <code>{children}</code>
        </pre>
      );
    }
    return (
      <code className="px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 font-mono text-[0.88em]">{children}</code>
    );
  },
  table: ({ children }) => (
    <div className="my-2.5 w-full overflow-x-auto rounded-lg border border-stone-300/80 dark:border-slate-700/80">
      <table className="w-full text-left border-collapse text-xs sm:text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-stone-100/90 dark:bg-slate-800/80 font-bold border-b border-stone-300 dark:border-slate-700">
      {children}
    </thead>
  ),
  th: ({ children }) => <th className="px-3 py-2 border-r last:border-r-0 border-stone-200 dark:border-slate-700/70">{children}</th>,
  td: ({ children }) => (
    <td className="px-3 py-1.5 border-t border-r last:border-r-0 border-stone-200 dark:border-slate-700/60 align-top">
      {children}
    </td>
  ),
  hr: () => <hr className="my-3 border-stone-300/70 dark:border-slate-700/70" />,
  a: ({ href, children }) =>
    isSafeHref(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className="underline decoration-orange-500/70 hover:text-orange-400">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
};

export const MathText: React.FC<MathTextProps> = ({
  text,
  content,
  className = '',
  inline = false,
}) => {
  const sourceText = text ?? content ?? '';

  const fastPureMath = useMemo(() => {
    if (!sourceText || typeof sourceText !== 'string') return null;
    const trimmed = sourceText.trim();
    if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4 && !trimmed.slice(2, -2).includes('$$')) {
      const html = renderKaTeXSafe(trimmed.slice(2, -2), !inline);
      if (html) return { html, isBlock: !inline };
    }
    if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length > 2 && !trimmed.slice(1, -1).includes('$')) {
      const html = renderKaTeXSafe(trimmed.slice(1, -1), false);
      if (html) return { html, isBlock: false };
    }
    return null;
  }, [sourceText, inline]);

  const preparedMarkdown = useMemo(() => {
    if (!sourceText || typeof sourceText !== 'string' || fastPureMath) return '';
    return prepareMarkdownForAst(sourceText, inline);
  }, [sourceText, inline, fastPureMath]);

  if (!sourceText || typeof sourceText !== 'string') return null;

  if (fastPureMath) {
    const innerSpan = (
      <span
        className={
          fastPureMath.isBlock
            ? 'my-3 block overflow-x-auto custom-scrollbar text-center py-1 select-text text-[1.15em]'
            : 'inline-math mx-1 inline-block align-middle select-text text-[1.1em]'
        }
        dangerouslySetInnerHTML={{ __html: fastPureMath.html }}
      />
    );
    return inline ? <span className={className}>{innerSpan}</span> : <div className={className}>{innerSpan}</div>;
  }

  const mdTree = (
    <ReactMarkdown
      remarkPlugins={REMARK_PLUGINS}
      rehypePlugins={REHYPE_PLUGINS}
      components={inline ? INLINE_MD_COMPONENTS : BLOCK_MD_COMPONENTS}
    >
      {preparedMarkdown}
    </ReactMarkdown>
  );

  if (inline) {
    return <span className={`studycloud-math-inline ${className}`}>{mdTree}</span>;
  }

  return <div className={`studycloud-math-block select-text ${className}`}>{mdTree}</div>;
};

export const MathRenderer: React.FC<MathTextProps> = (props) => {
  return <MathText {...props} />;
};

export default MathText;
