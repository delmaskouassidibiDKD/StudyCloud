import { SecurityFinding } from './types';

const RULES: Array<{
  id: string;
  severity: 'high' | 'medium' | 'low';
  pattern: RegExp;
  title: string;
  detail: string;
}> = [
  {
    id: 'hardcoded-api-key',
    severity: 'high',
    pattern: /(AIzaSy[0-9A-Za-z_-]{20,}|sk-(?:live|test|ant|proj)?[a-zA-Z0-9_-]{20,}|sk_live_[0-9A-Za-z]{20,}|cfut_[a-zA-Z0-9_-]{16,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[0-9A-Za-z_]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/,
    title: 'Clé API ou jeton secret exposé dans le code',
    detail: 'Ne jamais écrire une clé API secrète dans le code client : utilisez le gestionnaire Secrets (.env) dans Outils.',
  },
  {
    id: 'eval-usage',
    severity: 'high',
    pattern: /\beval\s*\(/,
    title: 'Utilisation dangereuse de eval()',
    detail: 'eval() exécute du texte arbitraire et ouvre une faille XSS critique. Utilisez JSON.parse() ou une logique dédiée.',
  },
  {
    id: 'innerhtml-injection',
    severity: 'medium',
    pattern: /\.innerHTML\s*=|dangerouslySetInnerHTML/,
    title: 'Injection HTML directe détectée',
    detail: 'Assurez-vous que les données injectées via innerHTML / dangerouslySetInnerHTML sont échappées ou proviennent d’une source sûre.',
  },
  {
    id: 'insecure-http',
    severity: 'low',
    pattern: /http:\/\/(?!localhost|127\.0\.0\.1)/i,
    title: 'Lien HTTP non chiffré détecté',
    detail: 'Préférez toujours HTTPS pour éviter le blocage Mixed Content sur les navigateurs modernes.',
  },
];

export function scanProjectSecurity(files: Record<string, string>): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  for (const [file, content] of Object.entries(files || {})) {
    const text = String(content || '');
    for (const rule of RULES) {
      if (rule.pattern.test(text)) {
        findings.push({
          id: `${rule.id}:${file}`,
          severity: rule.severity,
          file,
          title: rule.title,
          detail: rule.detail,
        });
      }
    }
  }
  return findings;
}
