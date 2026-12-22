// Leitura em lote do ticket field concatenado e gravação dos que faltam.
const { concatField, limits } = require('../config/extraction');
const zendesk = require('../utils/zendeskClient');

const BATCH = 100;

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * Busca status, field, marca e pessoas dos tickets (100 por chamada).
 * Retorna Map id -> { closed, field, brand, brandKnown }.
 * Ticket ausente do mapa (não devolvido ou lote com falha) segue pelo caminho dos comentários.
 * Erros fatais (credencial/permissão) são lançados.
 */
async function loadTicketMetadata(ticketIds, onCall, tag) {
  const metadata = new Map();
  let brands = new Map();
  try {
    brands = await zendesk.getBrandNames(onCall);
  } catch (error) {
    if (zendesk.isFatalError(error)) throw error;
    console.error(`${tag} não foi possível listar as marcas:`, error.message);
  }

  for (const ids of chunk(ticketIds, BATCH)) {
    try {
      const { tickets } = await zendesk.getTicketsByIds(ids, onCall);
      tickets.forEach((t) => {
        const field = (t.custom_fields || []).find((f) => f.id === concatField.id);
        metadata.set(String(t.id), {
          closed: t.status === 'closed',
          field: field && typeof field.value === 'string' ? field.value : '',
          brand: brands.get(String(t.brand_id)) || '',
          brandKnown: brands.has(String(t.brand_id)),
        });
      });
    } catch (error) {
      if (zendesk.isFatalError(error)) throw error;
      console.error(`${tag} leitura em lote falhou (os tickets seguem pelos comentários):`, error.message);
    }
  }
  return metadata;
}

// Acompanha o job assíncrono, com intervalos crescentes (roda depois de o arquivo já estar disponível)
async function waitForJob(status, onCall) {
  let job = status;
  for (let i = 0; job && ['queued', 'working'].includes(job.status) && i < 8; i++) {
    await zendesk.sleep(limits.writeBackPollMs * (i + 1));
    job = await zendesk.getJobStatus(job.id, onCall);
  }
  return job;
}

/**
 * Grava o field nos tickets informados e marca com a tag os que o Zendesk confirmou. Nunca lança: falha aqui não afeta a extração.
 * Retorna quantos tickets o Zendesk confirmou como atualizados.
 */
async function tagTickets(ids, onCall, tag) {
  try {
    await zendesk.addTagToTickets(ids, concatField.tag, onCall);
  } catch (error) {
    console.error(`${tag} field gravado, mas falhou a tag:`, error.message);
  }
}

async function writeBackField(entries, onCall, tag) {
  let written = 0;
  for (const batch of chunk(entries, BATCH)) {
    try {
      const status = await waitForJob(await zendesk.updateTicketsField(concatField.id, batch, onCall), onCall);
      const results = (status && status.results) || [];
      const failed = results.filter((r) => r.error || r.success === false);
      const confirmed = results.filter((r) => !r.error && r.success !== false && r.id).map((r) => r.id);
      written += confirmed.length;
      if (failed.length > 0) {
        console.error(`${tag} ${failed.length} ticket(s) sem gravar o field. Exemplo:`, JSON.stringify(failed[0]));
      } else if (!results.length) {
        console.log(`${tag} gravação de ${batch.length} ticket(s) sem confirmação, sem tag (job ${status && status.id}: ${status && status.status})`);
      }
      if (confirmed.length > 0) await tagTickets(confirmed, onCall, tag);
    } catch (error) {
      console.error(`${tag} falha ao gravar o field:`, error.message);
    }
  }
  return written;
}

module.exports = { loadTicketMetadata, writeBackField };
