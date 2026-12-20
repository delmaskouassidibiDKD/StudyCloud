import React, { useState } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import {
  Activity,
  BarChart3,
  ExternalLink,
  LineChart as LineIcon,
  PieChart as PieIcon,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const CHART_PALETTE = ['#2457D6', '#059669', '#D97706', '#DC2626', '#7C3AED', '#0891B2'];

interface InlineChartSpec {
  title?: string;
  chartType?: 'bar' | 'line' | 'area' | 'pie';
  data: Array<Record<string, any>>;
  xKey?: string;
  dataKeys?: string[];
}

const InlineMaintenanceChart: React.FC<{ spec: InlineChartSpec }> = ({ spec }) => {
  const items = Array.isArray(spec.data) ? spec.data.filter((d) => d && typeof d === 'object') : [];
  const initType =
    spec.chartType === 'line' || spec.chartType === 'area' || spec.chartType === 'pie'
      ? spec.chartType
      : 'bar';
  const [chartType, setChartType] = useState<'bar' | 'line' | 'area' | 'pie'>(initType);

  if (items.length === 0) return null;

  const first = items[0];
  const keys = Object.keys(first);
  const xKey = spec.xKey || keys.find((k) => typeof first[k] === 'string') || keys[0] || 'name';
  const numericKeys =
    spec.dataKeys && spec.dataKeys.length > 0
      ? spec.dataKeys
      : keys.filter((k) => k !== xKey && Number.isFinite(Number(first[k])));
  const seriesKeys = numericKeys.length > 0 ? numericKeys : [keys.find((k) => k !== xKey) || 'valeur'];

  const normalized = items.map((row) => {
    const out: Record<string, any> = { [xKey]: String(row[xKey] ?? '') };
    for (const k of seriesKeys) {
      out[k] = Number(row[k]) || 0;
    }
    return out;
  });

  return (
    <div className="my-4 rounded-lg border border-slate-200 dark:border-[#293746] bg-slate-50/70 dark:bg-[#141E27] p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-200 dark:border-[#293746]">
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3 className="w-4 h-4 text-[#2457D6] dark:text-blue-400 shrink-0" />
          <span className="text-[13px] font-bold text-slate-800 dark:text-[#E7EDF2] truncate">
            {spec.title || 'Statistiques Maintenance'}
          </span>
        </div>
        <div className="flex items-center gap-0.5 bg-white dark:bg-[#1B2632] p-0.5 rounded-md border border-slate-200 dark:border-[#293746]">
          {(
            [
              { id: 'bar', label: 'Bâtons', icon: BarChart3 },
              { id: 'line', label: 'Courbe', icon: LineIcon },
              { id: 'area', label: 'Aires', icon: Activity },
              { id: 'pie', label: 'Camembert', icon: PieIcon },
            ] as const
          ).map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.id}
                type="button"
                title={btn.label}
                onClick={() => setChartType(btn.id)}
                className={`p-1.5 rounded transition-colors cursor-pointer ${
                  chartType === btn.id
                    ? 'bg-[#2457D6] text-white'
                    : 'text-slate-500 dark:text-[#9AAAB6] hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>
      </div>

      <div className="w-full h-[240px] sm:h-[270px]">
        <ResponsiveContainer width="100%" height="100%">
          {chartType === 'bar' ? (
            <BarChart data={normalized} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#94A3B8' }} />
              <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#1B2632',
                  borderColor: '#293746',
                  borderRadius: 8,
                  color: '#E7EDF2',
                  fontSize: 12,
                }}
              />
              {seriesKeys.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {seriesKeys.map((k, idx) => (
                <Bar
                  key={k}
                  dataKey={k}
                  fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={48}
                />
              ))}
            </BarChart>
          ) : chartType === 'line' ? (
            <LineChart data={normalized} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#94A3B8' }} />
              <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#1B2632',
                  borderColor: '#293746',
                  borderRadius: 8,
                  color: '#E7EDF2',
                  fontSize: 12,
                }}
              />
              {seriesKeys.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {seriesKeys.map((k, idx) => (
                <Line
                  key={k}
                  type="monotone"
                  dataKey={k}
                  stroke={CHART_PALETTE[idx % CHART_PALETTE.length]}
                  strokeWidth={2.5}
                  dot={{ r: 3.5 }}
                />
              ))}
            </LineChart>
          ) : chartType === 'area' ? (
            <AreaChart data={normalized} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#94A3B8' }} />
              <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#1B2632',
                  borderColor: '#293746',
                  borderRadius: 8,
                  color: '#E7EDF2',
                  fontSize: 12,
                }}
              />
              {seriesKeys.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {seriesKeys.map((k, idx) => (
                <Area
                  key={k}
                  type="monotone"
                  dataKey={k}
                  stroke={CHART_PALETTE[idx % CHART_PALETTE.length]}
                  fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                  fillOpacity={0.22}
                  strokeWidth={2}
                />
              ))}
            </AreaChart>
          ) : (
            <PieChart>
              <Pie
                data={normalized}
                dataKey={seriesKeys[0]}
                nameKey={xKey}
                cx="50%"
                cy="50%"
                outerRadius={86}
                label={({ name, percent }) => `${name} (${Math.round((percent || 0) * 100)}%)`}
                labelLine={false}
              >
                {normalized.map((_entry, idx) => (
                  <Cell key={idx} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: '#1B2632',
                  borderColor: '#293746',
                  borderRadius: 8,
                  color: '#E7EDF2',
                  fontSize: 12,
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
};

function renderKatexSafe(expr: string, displayMode: boolean): string | null {
  const cleaned = String(expr || '').trim();
  if (!cleaned) return null;
  try {
    return katex.renderToString(cleaned, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return null;
  }
}

function isLikelyInlineMath(inner: string): boolean {
  const t = inner.trim();
  if (!t) return false;
  if (/[\\^_{}=<>+]/.test(t)) return true;
  if (t.length <= 28 && /^[a-zA-Z0-9().,/*+\-\s%°]+$/.test(t)) {
    const words = t.match(/[a-zA-Z]{3,}/g) || [];
    if (words.length <= 1) return true;
  }
  return false;
}

function renderMathNode(expr: string, key: string, displayMode = false): React.ReactNode {
  const html = renderKatexSafe(expr, displayMode);
  if (!html) return expr;
  if (displayMode) {
    return (
      <div
        key={key}
        className="my-3.5 py-2.5 px-3 overflow-x-auto text-center rounded-lg bg-slate-50/70 dark:bg-[#141E27]/80 border border-slate-200/70 dark:border-[#293746]/80"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
  return (
    <span
      key={key}
      className="inline-block align-middle px-0.5"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function renderInlineFormatted(text: string, allowBold = true): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches:
  // 1) $$...$$ (inline fallback), 2) \[...\], 3) \(...\), 4) $...$, 5) bare \d?frac{...}{...} or \sqrt{...},
  // 6) **bold**, 7) `code`, 8) [label](https://...), 9) bare https://...
  const tokenRe =
    /(\$\$[^$\n]+\$\$|\\\[[^\n]+?\\\]|\\\([^\n]+?\\\)|\$(?!\s)(?:[^$\n]*?)(?<!\s)\$|\\d?frac\{[^{}]+\}\{[^{}]+\}|\\sqrt\{[^{}]+\}|\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https:\/\/[^)\s]+\)|https:\/\/[^\s)]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const tok = match[0];

    if (tok.startsWith('$$') && tok.endsWith('$$')) {
      const inner = tok.slice(2, -2);
      nodes.push(renderMathNode(inner, `dm_${keyIdx++}`, true));
    } else if (tok.startsWith('\\[') && tok.endsWith('\\]')) {
      const inner = tok.slice(2, -2);
      nodes.push(renderMathNode(inner, `dm_${keyIdx++}`, true));
    } else if (tok.startsWith('\\(') && tok.endsWith('\\)')) {
      const inner = tok.slice(2, -2);
      nodes.push(renderMathNode(inner, `im_${keyIdx++}`, false));
    } else if (tok.startsWith('$') && tok.endsWith('$') && tok.length >= 3) {
      const inner = tok.slice(1, -1);
      if (isLikelyInlineMath(inner)) {
        nodes.push(renderMathNode(inner, `im_${keyIdx++}`, false));
      } else {
        nodes.push(tok);
      }
    } else if (/^\\(?:d?frac|sqrt)\{/.test(tok)) {
      nodes.push(renderMathNode(tok, `fr_${keyIdx++}`, false));
    } else if (allowBold && tok.startsWith('**') && tok.endsWith('**')) {
      nodes.push(
        <strong key={`b_${keyIdx++}`} className="font-semibold text-slate-900 dark:text-white">
          {renderInlineFormatted(tok.slice(2, -2), false)}
        </strong>
      );
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      nodes.push(
        <code
          key={`c_${keyIdx++}`}
          className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#141E27] text-[#1D46B3] dark:text-blue-300 text-[13px] font-mono"
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith('[')) {
      const lm = /^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/.exec(tok);
      if (lm) {
        nodes.push(
          <a
            key={`a_${keyIdx++}`}
            href={lm[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-[#2457D6] dark:text-blue-400 underline underline-offset-2 hover:opacity-80"
          >
            <span>{lm[1]}</span>
            <ExternalLink className="w-3 h-3 inline" />
          </a>
        );
      } else {
        nodes.push(tok);
      }
    } else if (tok.startsWith('https://')) {
      nodes.push(
        <a
          key={`u_${keyIdx++}`}
          href={tok}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#2457D6] dark:text-blue-400 underline underline-offset-2 break-all hover:opacity-80"
        >
          {tok}
        </a>
      );
    } else {
      nodes.push(tok);
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function parseTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = parseTableCells(trimmed);
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function renderMarkdownSegment(segment: string, segKey: string): React.ReactNode {
  const lines = segment.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Bloc mathématique multi-lignes $$...$$ ou \[...\]
    if (trimmed.startsWith('$$') || trimmed.startsWith('\\[')) {
      const isDollar = trimmed.startsWith('$$');
      const closeDelim = isDollar ? '$$' : '\\]';
      const innerSingle = trimmed.slice(2);
      if (innerSingle.endsWith(closeDelim) && innerSingle.length > closeDelim.length) {
        const expr = innerSingle.slice(0, -closeDelim.length).trim();
        blocks.push(renderMathNode(expr, `${segKey}_math_${i}`, true));
        i++;
        continue;
      }
      const mathLines: string[] = [];
      if (innerSingle.trim()) mathLines.push(innerSingle);
      i++;
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (cur.endsWith(closeDelim)) {
          const beforeClose = cur.slice(0, -closeDelim.length).trim();
          if (beforeClose) mathLines.push(beforeClose);
          i++;
          break;
        }
        mathLines.push(lines[i]);
        i++;
      }
      blocks.push(renderMathNode(mathLines.join('\n').trim(), `${segKey}_math_${i}`, true));
      continue;
    }

    // Tableau Markdown (| col1 | col2 | suivi de |---|---|)
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = parseTableCells(trimmed);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && !isTableSeparatorLine(lines[i])) {
        bodyRows.push(parseTableCells(lines[i]));
        i++;
      }
      blocks.push(
        <div
          key={`${segKey}_tbl_${i}`}
          className="my-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-[#293746]"
        >
          <table className="w-full text-left border-collapse text-[13.5px]">
            <thead className="bg-slate-100/90 dark:bg-[#141E27] border-b border-slate-200 dark:border-[#293746]">
              <tr>
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="px-3.5 py-2.5 font-bold text-slate-800 dark:text-[#E7EDF2] whitespace-nowrap"
                  >
                    {renderInlineFormatted(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-[#293746]">
              {bodyRows.map((row, ri) => (
                <tr
                  key={ri}
                  className={
                    ri % 2 === 1
                      ? 'bg-slate-50/50 dark:bg-[#18222D]/60'
                      : 'bg-white dark:bg-transparent'
                  }
                >
                  {headers.map((_h, ci) => (
                    <td
                      key={ci}
                      className="px-3.5 py-2.5 text-slate-700 dark:text-[#D5E0E9] align-top"
                    >
                      {renderInlineFormatted(row[ci] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Titres Markdown
    if (trimmed.startsWith('### ')) {
      blocks.push(
        <h4
          key={`${segKey}_h3_${i}`}
          className="text-[15px] font-bold text-slate-900 dark:text-white mt-4 mb-1.5"
        >
          {renderInlineFormatted(trimmed.slice(4))}
        </h4>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push(
        <h3
          key={`${segKey}_h2_${i}`}
          className="text-[16px] font-bold text-slate-900 dark:text-white mt-5 mb-2"
        >
          {renderInlineFormatted(trimmed.slice(3))}
        </h3>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push(
        <h2
          key={`${segKey}_h1_${i}`}
          className="text-[17px] font-bold text-slate-900 dark:text-white mt-5 mb-2"
        >
          {renderInlineFormatted(trimmed.slice(2))}
        </h2>
      );
      i++;
      continue;
    }

    // Séparateur horizontal
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push(<hr key={`${segKey}_hr_${i}`} className="my-4 border-slate-200 dark:border-[#293746]" />);
      i++;
      continue;
    }

    // Liste à puces
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`${segKey}_ul_${i}`} className="my-2.5 pl-5 space-y-1.5 list-disc marker:text-[#2457D6] dark:marker:text-blue-400">
          {items.map((it, idx) => (
            <li key={idx} className="leading-[1.68]">
              {renderInlineFormatted(it)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Liste numérotée
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={`${segKey}_ol_${i}`} className="my-2.5 pl-5 space-y-1.5 list-decimal marker:font-semibold marker:text-[#2457D6] dark:marker:text-blue-400">
          {items.map((it, idx) => (
            <li key={idx} className="leading-[1.68]">
              {renderInlineFormatted(it)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Citation
    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('> ')) {
        quoteLines.push(lines[i].trim().slice(2));
        i++;
      }
      blocks.push(
        <blockquote
          key={`${segKey}_q_${i}`}
          className="my-3 pl-3.5 border-l-2 border-[#2457D6] dark:border-blue-400 text-slate-600 dark:text-[#B4C3CF] italic"
        >
          {renderInlineFormatted(quoteLines.join(' '))}
        </blockquote>
      );
      continue;
    }

    // Paragraphe normal
    const paraLines: string[] = [trimmed];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,3}\s+|[-*•]\s+|\d+[.)]\s+|>\s+|[-*_]{3,}$)/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(
      <p key={`${segKey}_p_${i}`} className="my-2.5 leading-[1.72]">
        {renderInlineFormatted(paraLines.join(' '))}
      </p>
    );
  }

  return blocks;
}

function stripUnclosedTrailingBlock(tail: string): string {
  return String(tail || '').replace(
    /```(?:chart|actions|maint_actions|followups|follow_ups|questions)\b[\s\S]*$/i,
    ''
  );
}

export const MaintAiRichContent: React.FC<{ content: string; isSafetyBlocked?: boolean }> = ({
  content,
  isSafetyBlocked = false,
}) => {
  const safeContent = String(content || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '');
  // Extraire les blocs ```chart ... ``` (avec ou sans retour à la ligne juste après ```chart) et ```...``` code
  const parts: Array<{ kind: 'markdown' | 'chart' | 'code'; value: string; lang?: string }> = [];
  const fenceRe = /```([a-zA-Z0-9_-]*)[ \t]*\r?\n?([\s\S]*?)```/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = fenceRe.exec(safeContent)) !== null) {
    if (m.index > lastIdx) {
      parts.push({ kind: 'markdown', value: safeContent.slice(lastIdx, m.index) });
    }
    const lang = (m[1] || '').toLowerCase();
    const body = (m[2] || '').trim();
    if (lang === 'chart') {
      parts.push({ kind: 'chart', value: body });
    } else if (
      lang === 'actions' ||
      lang === 'maint_actions' ||
      lang === 'followups' ||
      lang === 'follow_ups' ||
      lang === 'questions'
    ) {
      // Toujours masqué (géré par les cartes de validation et les boutons de suivi)
    } else {
      parts.push({ kind: 'code', value: body, lang });
    }
    lastIdx = fenceRe.lastIndex;
  }

  if (lastIdx < safeContent.length) {
    const cleanTail = stripUnclosedTrailingBlock(safeContent.slice(lastIdx)).trimEnd();
    if (cleanTail) {
      parts.push({ kind: 'markdown', value: cleanTail });
    }
  }

  return (
    <div
      className={`text-[14.5px] sm:text-[15px] leading-[1.72] break-words ${
        isSafetyBlocked
          ? 'text-red-700 dark:text-red-300 font-medium'
          : 'text-slate-800 dark:text-[#E7EDF2]'
      }`}
    >
      {parts.map((part, idx) => {
        if (part.kind === 'chart') {
          try {
            const parsed = JSON.parse(part.value);
            const dataArr = Array.isArray(parsed?.data)
              ? parsed.data
              : Array.isArray(parsed?.chartData)
              ? parsed.chartData
              : [];
            if (dataArr.length > 0) {
              return (
                <InlineMaintenanceChart
                  key={`ch_${idx}`}
                  spec={{
                    title: parsed?.title,
                    chartType: parsed?.chartType || parsed?.type,
                    data: dataArr,
                    xKey: parsed?.xKey,
                    dataKeys: parsed?.dataKeys,
                  }}
                />
              );
            }
          } catch {
            // Si JSON incomplet, ignorer silencieusement
          }
          return null;
        }
        if (part.kind === 'code') {
          return (
            <pre
              key={`cd_${idx}`}
              className="my-3 p-3.5 rounded-lg bg-slate-900 text-slate-100 text-[13px] overflow-x-auto font-mono leading-relaxed"
            >
              <code>{part.value}</code>
            </pre>
          );
        }
        return <React.Fragment key={`md_${idx}`}>{renderMarkdownSegment(part.value, `s${idx}`)}</React.Fragment>;
      })}
    </div>
  );
};
