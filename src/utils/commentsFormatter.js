// Concatenação dos comentários PÚBLICOS de um ticket.
//
// Mesmo formato do gatilho do Zendesk que preenche o ticket field de comentários concatenados:
//   [21 de dezembro de 2026 às 15:21] Nome (End-user): mensagem | [..] Nome (Agent): mensagem
// O extrator usa a mesma regra para os tickets sem o field. Se o gatilho mudar, atualize este arquivo junto.
//
// O texto do FIELD não é mascarado (fica dentro do Zendesk). Tudo o que vai para a PLANILHA passa por
// redactSensitive, inclusive o que foi lido do field.

const { limits } = require('../config/extraction');

const FIELD_LIMIT = 64000; // mesmo truncate do gatilho
const SEPARATOR = ' | ';
const OMITTED = ' [... trecho omitido ...] ';

const ROLES = { 'end-user': 'End-user', agent: 'Agent', admin: 'Admin' };

const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: limits.timeZone,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'sem data';
  const p = Object.fromEntries(dateFormatter.formatToParts(date).map((part) => [part.type, part.value]));
  return `${p.day} de ${p.month} de ${p.year} às ${p.hour}:${p.minute}`;
}

function decode(text) {
  return text
    .replace(/<mailto:.*?>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

/** Acima do limite, mantém o começo e o fim: o desfecho do atendimento costuma estar no final. */
function fitText(text, max) {
  if (text.length <= max) return text;
  const half = Math.floor((max - OMITTED.length) / 2);
  return `${text.slice(0, half)}${OMITTED}${text.slice(-half)}`;
}

/**
 * Monta o texto no formato do ticket field.
 * @returns {{ text: string, hasContent: boolean }} hasContent = há ao menos uma mensagem pública
 */
function buildConversation({ comments, users = [], brand }) {
  const userById = new Map(users.map((u) => [String(u.id), u]));
  const messages = comments
    .filter((c) => c.public !== false)
    .slice()
    .sort((a, b) => (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0))
    .map((c) => {
      const body = decode(String(c.plain_body ?? c.body ?? ''));
      if (!body) return '';
      const user = userById.get(String(c.author_id));
      const role = user && ROLES[user.role];
      const name = (user && user.name) || 'Desconhecido';
      return `[${formatDate(c.created_at)}] ${name}${role ? ` (${role})` : ''}: ${body}`;
    })
    .filter(Boolean);

  const hasContent = messages.length > 0;
  const parts = brand ? [`MARCA DO ATENDIMENTO: ${brand}`, ...messages] : messages;
  return { text: fitText(parts.join(SEPARATOR), FIELD_LIMIT), hasContent };
}

// Ocultação na saída do arquivo: e-mail, documentos, telefone e código de transação. Nomes e links ficam.
const SENSITIVE = [
  /[\p{L}\p{N}._+-]+(?:@|%40)[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, // e-mail (inclusive dentro de links)
  /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, // CNPJ
  /\b\d{3}[. ]\d{3}[. ]\d{3}[- ]\d{2}\b/g, // CPF
  /\b\d{2}\.\d{3}\.\d{3}(?:-[\dXx])?\b/g, // RG ou raiz de CNPJ
  /(?:\+\d{2,3} ?)?(?:\(\d{2}\)|\b\d{2}) ?9\d{4}[- ]?\d{4}\b/g, // celular
  /\(\d{2}\) ?\d{4}[- ]?\d{4}\b/g, // fixo
  /\b(?:\d{14}|\d{11})\b/g, // documento ou telefone sem pontuação
  /\bHP\d{8,}\b/g, // transação
];

function redactSensitive(str) {
  if (typeof str !== 'string') return '';
  return SENSITIVE.reduce((text, regex) => text.replace(regex, '{REDACTED}'), str);
}

module.exports = { buildConversation, redactSensitive, fitText };
