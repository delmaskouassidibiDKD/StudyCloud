/**
 * ============================================================================
 * STUDYCLOUD — MOTEUR DE CALCUL MATHÉMATIQUE DÉTERMINISTE & SÉCURISÉ
 * ============================================================================
 * Parseur récursif descendant pur TypeScript (ZÉRO `eval`, ZÉRO `new Function`).
 * Compatible Cloudflare Workers (sans génération dynamique de code).
 * Permet à `CreationAgent` de :
 *  1. Calculer avec 100 % d'exactitude toute expression numérique, trigonométrique,
 *     logarithmique, exponentielle, puissance, fraction ou factorielle.
 *  2. Échantillonner une fonction f(x) sur [xMin, xMax] pour tracer des courbes
 *     exactes point par point dans le Menu Chat (`chart` / `interactive`).
 * ============================================================================
 */

export interface MathEvalResult {
  ok: boolean;
  value?: number;
  formatted?: string;
  error?: string;
}

export interface MathSampleResult {
  ok: boolean;
  variable: string;
  points: Array<{ x: number; y: number }>;
  minY?: number;
  maxY?: number;
  error?: string;
}

type Token =
  | { type: "num"; value: number }
  | { type: "ident"; value: string }
  | { type: "op"; value: string }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
  phi: (1 + Math.sqrt(5)) / 2,
};

function factorial(n: number): number {
  if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n || n > 170) return NaN;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(x),
  acos: (x) => Math.acos(x),
  atan: (x) => Math.atan(x),
  atan2: (y, x) => Math.atan2(y, x),
  sinh: (x) => Math.sinh(x),
  cosh: (x) => Math.cosh(x),
  tanh: (x) => Math.tanh(x),
  sqrt: (x) => Math.sqrt(x),
  cbrt: (x) => Math.cbrt(x),
  abs: (x) => Math.abs(x),
  ln: (x) => Math.log(x),
  log: (x, base) => (base !== undefined ? Math.log(x) / Math.log(base) : Math.log10(x)),
  log10: (x) => Math.log10(x),
  log2: (x) => Math.log2(x),
  exp: (x) => Math.exp(x),
  pow: (a, b) => Math.pow(a, b),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  round: (x, decimals = 0) => {
    const p = Math.pow(10, Math.min(10, Math.max(0, Math.round(decimals || 0))));
    return Math.round(x * p) / p;
  },
  min: (...xs) => Math.min(...xs),
  max: (...xs) => Math.max(...xs),
  fact: (x) => factorial(x),
  deg2rad: (d) => (d * Math.PI) / 180,
  rad2deg: (r) => (r * 180) / Math.PI,
};

function normalizeExpression(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/×|·|⋅/g, "*")
    .replace(/÷/g, "/")
    .replace(/[−–—]/g, "-")
    .replace(/π/g, "pi")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/\*\*/g, "^")
    .replace(/(\d),(\d)/g, "$1.$2") // Virgule décimale française -> point
    .slice(0, 400);
}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = "";
      let hasDot = false;
      while (i < expr.length && (/[0-9]/.test(expr[i]) || (expr[i] === "." && !hasDot))) {
        if (expr[i] === ".") hasDot = true;
        numStr += expr[i++];
      }
      // Notation scientifique (ex: 1.5e-3, 2e6)
      if (i < expr.length && (expr[i] === "e" || expr[i] === "E")) {
        const next = expr[i + 1];
        const next2 = expr[i + 2];
        if ((next && /[0-9]/.test(next)) || ((next === "+" || next === "-") && next2 && /[0-9]/.test(next2))) {
          numStr += expr[i++];
          if (expr[i] === "+" || expr[i] === "-") numStr += expr[i++];
          while (i < expr.length && /[0-9]/.test(expr[i])) numStr += expr[i++];
        }
      }
      const val = Number(numStr);
      if (!Number.isFinite(val)) throw new Error(`Nombre invalide : ${numStr}`);
      tokens.push({ type: "num", value: val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = "";
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) ident += expr[i++];
      tokens.push({ type: "ident", value: ident.toLowerCase() });
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }
    if ("+-*/%^!".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    throw new Error(`Caractère non pris en charge : "${ch}"`);
  }

  // Insérer les multiplications implicites : `2x`, `2(x+1)`, `)(`, `pi x`, `2sin(x)`
  const expanded: Token[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    const prev = expanded[expanded.length - 1];
    if (prev) {
      const prevEndsAtom =
        prev.type === "num" ||
        prev.type === "rparen" ||
        (prev.type === "ident" && !(prev.value in FUNCTIONS)) ||
        (prev.type === "op" && prev.value === "!");
      const curStartsAtom = cur.type === "num" || cur.type === "lparen" || cur.type === "ident";
      if (prevEndsAtom && curStartsAtom) {
        expanded.push({ type: "op", value: "*" });
      }
    }
    expanded.push(cur);
  }
  return expanded;
}

class SafeMathParser {
  private pos = 0;
  private depth = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly vars: Record<string, number>
  ) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    return this.tokens[this.pos++];
  }

  parse(): number {
    if (this.tokens.length === 0) throw new Error("Expression vide.");
    const val = this.parseAddSub();
    if (this.pos < this.tokens.length) {
      throw new Error("Syntaxe mathématique invalide.");
    }
    return val;
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv();
    while (true) {
      const tok = this.peek();
      if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
        this.consume();
        const right = this.parseMulDiv();
        left = tok.value === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  private parseMulDiv(): number {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok && tok.type === "op" && (tok.value === "*" || tok.value === "/" || tok.value === "%")) {
        this.consume();
        const right = this.parseUnary();
        if (tok.value === "*") left = left * right;
        else if (tok.value === "/") left = left / right;
        else left = left % right;
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
      this.consume();
      const val = this.parseUnary();
      return tok.value === "-" ? -val : val;
    }
    return this.parsePower();
  }

  private parsePower(): number {
    let base = this.parsePostfix();
    const tok = this.peek();
    if (tok && tok.type === "op" && tok.value === "^") {
      this.consume();
      const exp = this.parseUnary();
      base = Math.pow(base, exp);
    }
    return base;
  }

  private parsePostfix(): number {
    let val = this.parsePrimary();
    while (true) {
      const tok = this.peek();
      if (tok && tok.type === "op" && tok.value === "!") {
        this.consume();
        val = factorial(val);
      } else {
        break;
      }
    }
    return val;
  }

  private parsePrimary(): number {
    this.depth++;
    if (this.depth > 64) throw new Error("Expression trop imbriquée.");
    try {
      const tok = this.peek();
      if (!tok) throw new Error("Fin d'expression inattendue.");
      if (tok.type === "num") {
        this.consume();
        return tok.value;
      }
      if (tok.type === "lparen") {
        this.consume();
        const val = this.parseAddSub();
        const close = this.peek();
        if (!close || close.type !== "rparen") throw new Error("Parenthèse fermante manquante.");
        this.consume();
        return val;
      }
      if (tok.type === "ident") {
        this.consume();
        const name = tok.value;
        if (this.peek()?.type === "lparen") {
          const fn = FUNCTIONS[name];
          if (!fn) throw new Error(`Fonction inconnue : ${name}`);
          this.consume(); // (
          const args: number[] = [];
          if (this.peek()?.type !== "rparen") {
            while (true) {
              args.push(this.parseAddSub());
              if (this.peek()?.type === "comma") {
                this.consume();
              } else {
                break;
              }
            }
          }
          if (this.peek()?.type !== "rparen") throw new Error(`Parenthèse fermante manquante pour ${name}()`);
          this.consume();
          return fn(...args);
        }
        if (name in this.vars) return this.vars[name];
        if (name in CONSTANTS) return CONSTANTS[name];
        throw new Error(`Variable ou constante inconnue : ${name}`);
      }
      throw new Error("Élément mathématique inattendu.");
    } finally {
      this.depth--;
    }
  }
}

export function formatExactNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Math.abs(n) < 1e-12) return "0";
  const roundedInt = Math.round(n);
  if (Math.abs(n - roundedInt) < 1e-10 && Math.abs(roundedInt) < 1e15) {
    return String(roundedInt);
  }
  if (Math.abs(n) >= 1e9 || (Math.abs(n) > 0 && Math.abs(n) < 1e-5)) {
    return n.toExponential(6).replace(/\.?0+e/, "e");
  }
  return Number(n.toPrecision(10)).toString();
}

export function evaluateMathExpression(
  expression: string,
  variables?: Record<string, number>
): MathEvalResult {
  try {
    const clean = normalizeExpression(expression);
    if (!clean) return { ok: false, error: "Expression vide." };
    const lowerVars: Record<string, number> = {};
    if (variables) {
      for (const [k, v] of Object.entries(variables)) {
        const num = Number(v);
        if (Number.isFinite(num)) lowerVars[k.toLowerCase()] = num;
      }
    }
    const tokens = tokenize(clean);
    const parser = new SafeMathParser(tokens, lowerVars);
    const val = parser.parse();
    if (!Number.isFinite(val)) {
      return { ok: false, error: "Résultat non défini (division par zéro ou hors domaine)." };
    }
    return {
      ok: true,
      value: val,
      formatted: formatExactNumber(val),
    };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || "Erreur de calcul") };
  }
}

export function sampleMathFunction(params: {
  expression: string;
  variable?: string;
  xMin: number;
  xMax: number;
  points?: number;
}): MathSampleResult {
  const variable = (params.variable || "x").trim().toLowerCase().replace(/[^a-z]/g, "") || "x";
  const xMin = Number(params.xMin);
  const xMax = Number(params.xMax);
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax <= xMin) {
    return { ok: false, variable, points: [], error: "Intervalle [xMin, xMax] invalide." };
  }
  const count = Math.max(5, Math.min(61, Math.round(Number(params.points || 25))));
  const clean = normalizeExpression(params.expression);
  let tokens: Token[];
  try {
    tokens = tokenize(clean);
  } catch (err: any) {
    return { ok: false, variable, points: [], error: String(err?.message || "Expression invalide") };
  }

  const pts: Array<{ x: number; y: number }> = [];
  let minY = Infinity;
  let maxY = -Infinity;
  const step = (xMax - xMin) / (count - 1);

  for (let i = 0; i < count; i++) {
    const xVal = Number((xMin + step * i).toFixed(4));
    try {
      const parser = new SafeMathParser(tokens, { [variable]: xVal });
      const yVal = parser.parse();
      if (Number.isFinite(yVal) && Math.abs(yVal) < 1e9) {
        const yRound = Number(yVal.toFixed(4));
        pts.push({ x: xVal, y: yRound });
        if (yRound < minY) minY = yRound;
        if (yRound > maxY) maxY = yRound;
      }
    } catch {
      // Point hors domaine (ex: asymptote 1/x en 0), ignoré proprement
    }
  }

  if (pts.length === 0) {
    return { ok: false, variable, points: [], error: "Aucun point réel calculable sur cet intervalle." };
  }

  return {
    ok: true,
    variable,
    points: pts,
    minY: Number.isFinite(minY) ? minY : undefined,
    maxY: Number.isFinite(maxY) ? maxY : undefined,
  };
}
