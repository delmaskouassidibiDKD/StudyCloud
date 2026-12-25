/**
 * StudyCloud — Identité dynamique de l'IA sélectionnée.
 * Garantit que chaque assistant se présente TOUJOURS avec le surnom (nickname)
 * attribué au modèle actuellement sélectionné dans l'application (ex: DKD, Kouadio, Nova...).
 */

export function resolveAssistantDisplayName(
  model?: { nickname?: string | null; name?: string | null } | null,
  fallback = 'Agent Delmas'
): string {
  const nick = String(model?.nickname || '').trim();
  if (nick) return nick;
  const name = String(model?.name || '').trim();
  if (name) return name;
  return fallback;
}

export function buildAiIdentityInstruction(assistantName: string): string {
  const clean = String(assistantName || 'Agent Delmas').trim() || 'Agent Delmas';
  return [
    `IDENTITÉ OBLIGATOIRE : Ton nom officiel affiché dans cette application est « ${clean} ».`,
    `Quand l'utilisateur te demande qui tu es, comment tu t'appelles ou que tu te présentes, réponds TOUJOURS avec ce nom exact (ex. « Je suis ${clean} » ou « Je m'appelle ${clean} »).`,
    `N'utilise JAMAIS un autre nom (comme « Agent Delmas », « Delmas IA », « Assistant Delmas », « ChatGPT », « Gemini », « Claude », « Llama » ou « Gemma ») sauf si ton nom officiel « ${clean} » est précisément ce nom.`,
  ].join(' ');
}
