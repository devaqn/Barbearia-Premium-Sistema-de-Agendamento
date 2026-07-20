const express = require('express');
const crypto = require('crypto');
const { db, getConfig } = require('../db');
const { hojeLocal, agoraMin, paraMin, paraHora, HORA_RE, DATA_RE } = require('../tempo');

const router = express.Router();

// Um agendamento sem sinal pago expira e libera o horário.
const EXPIRACAO_SINAL_MIN = 15;

function expirarPendentes() {
  db.prepare(
    `UPDATE agendamentos SET status = 'cancelado'
     WHERE status = 'pendente_pagamento'
       AND criado_em < datetime('now', 'localtime', '-${EXPIRACAO_SINAL_MIN} minutes')`
  ).run();
}

// Serviços e barbeiros disponíveis para o cliente
router.get('/servicos', (req, res) => {
  res.json(db.prepare('SELECT id, nome, descricao, preco, duracao_min FROM servicos WHERE ativo = 1').all());
});

router.get('/barbeiros', (req, res) => {
  res.json(
    db.prepare("SELECT id, nome, foto FROM usuarios WHERE papel = 'barbeiro' AND ativo = 1").all()
  );
});

router.get('/info', (req, res) => {
  res.json({
    nome_barbearia: getConfig('nome_barbearia', 'Barbearia'),
    sinal_pct: Number(getConfig('sinal_pct', 30)),
  });
});

// Horários livres de um barbeiro em uma data, respeitando a duração do serviço
router.get('/horarios', (req, res) => {
  const { barbeiro_id, servico_id, data } = req.query;
  if (!barbeiro_id || !servico_id || !data) {
    return res.status(400).json({ erro: 'Informe barbeiro, serviço e data' });
  }
  if (!DATA_RE.test(data)) {
    return res.status(400).json({ erro: 'Data inválida' });
  }

  const barbeiro = db
    .prepare("SELECT * FROM usuarios WHERE id = ? AND papel = 'barbeiro' AND ativo = 1")
    .get(barbeiro_id);
  const servico = db.prepare('SELECT * FROM servicos WHERE id = ? AND ativo = 1').get(servico_id);
  if (!barbeiro || !servico) return res.status(404).json({ erro: 'Barbeiro ou serviço não encontrado' });

  const diaSemana = new Date(data + 'T12:00:00').getDay();
  if (!barbeiro.dias_trabalho.split(',').map(Number).includes(diaSemana)) {
    return res.json({ horarios: [], motivo: 'Barbeiro não trabalha neste dia' });
  }

  expirarPendentes();

  const ocupados = db
    .prepare(
      "SELECT hora, duracao_min FROM agendamentos WHERE barbeiro_id = ? AND data = ? AND status IN ('pendente_pagamento','confirmado')"
    )
    .all(barbeiro.id, data)
    .map((a) => ({ ini: paraMin(a.hora), fim: paraMin(a.hora) + a.duracao_min }));

  const inicio = paraMin(barbeiro.hora_inicio);
  const fim = paraMin(barbeiro.hora_fim);
  const limitePassado = data === hojeLocal() ? agoraMin() : -1;

  const horarios = [];
  for (let t = inicio; t + servico.duracao_min <= fim; t += 15) {
    if (t <= limitePassado) continue;
    const conflito = ocupados.some((o) => t < o.fim && t + servico.duracao_min > o.ini);
    if (!conflito) horarios.push(paraHora(t));
  }
  res.json({ horarios });
});

// Cria o agendamento e gera a cobrança do sinal (PIX simulado)
router.post('/agendar', (req, res) => {
  const { cliente_nome, cliente_telefone, cliente_email, barbeiro_id, servico_id, data, hora } = req.body;
  if (!cliente_nome || !cliente_telefone || !barbeiro_id || !servico_id || !data || !hora) {
    return res.status(400).json({ erro: 'Preencha todos os campos obrigatórios' });
  }
  if (typeof data !== 'string' || !DATA_RE.test(data)) {
    return res.status(400).json({ erro: 'Data inválida' });
  }
  if (typeof hora !== 'string' || !HORA_RE.test(hora)) {
    return res.status(400).json({ erro: 'Hora inválida' });
  }

  const servico = db.prepare('SELECT * FROM servicos WHERE id = ? AND ativo = 1').get(servico_id);
  if (!servico) return res.status(404).json({ erro: 'Serviço não encontrado' });

  const barbeiro = db
    .prepare("SELECT * FROM usuarios WHERE id = ? AND papel = 'barbeiro' AND ativo = 1")
    .get(barbeiro_id);
  if (!barbeiro) return res.status(404).json({ erro: 'Barbeiro não encontrado' });

  const diaSemana = new Date(data + 'T12:00:00').getDay();
  if (!barbeiro.dias_trabalho.split(',').map(Number).includes(diaSemana)) {
    return res.status(400).json({ erro: 'O barbeiro não trabalha neste dia' });
  }

  const ini = paraMin(hora);
  const inicioJornada = paraMin(barbeiro.hora_inicio);
  const fimJornada = paraMin(barbeiro.hora_fim);
  if (ini < inicioJornada || ini + servico.duracao_min > fimJornada) {
    return res.status(400).json({ erro: 'Horário fora do expediente do barbeiro' });
  }
  if ((ini - inicioJornada) % 15 !== 0) {
    return res.status(400).json({ erro: 'Horário inválido' });
  }

  const hoje = hojeLocal();
  if (data < hoje) return res.status(400).json({ erro: 'Não é possível agendar em data passada' });
  if (data === hoje && ini <= agoraMin()) {
    return res.status(400).json({ erro: 'Este horário já passou' });
  }

  const sinalPct = Number(getConfig('sinal_pct', 30));
  const sinal = Math.round(servico.preco * (sinalPct / 100) * 100) / 100;

  expirarPendentes();

  // Revalida conflito de horário dentro de uma transação
  const criar = db.transaction(() => {
    const conflito = db
      .prepare(
        "SELECT 1 FROM agendamentos WHERE barbeiro_id = ? AND data = ? AND status IN ('pendente_pagamento','confirmado') AND ? < (CAST(substr(hora,1,2) AS INT)*60 + CAST(substr(hora,4,2) AS INT)) + duracao_min AND ? + ? > (CAST(substr(hora,1,2) AS INT)*60 + CAST(substr(hora,4,2) AS INT)) LIMIT 1"
      )
      .get(barbeiro.id, data, ini, ini, servico.duracao_min);
    if (conflito) throw new Error('CONFLITO');

    const pagamentoId = 'PIX-' + crypto.randomBytes(8).toString('hex').toUpperCase();
    const info = db
      .prepare(
        `INSERT INTO agendamentos
         (cliente_nome, cliente_telefone, cliente_email, barbeiro_id, servico_id, data, hora, duracao_min, preco_total, sinal_valor, pagamento_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        String(cliente_nome).slice(0, 120),
        String(cliente_telefone).slice(0, 30),
        cliente_email ? String(cliente_email).slice(0, 120) : null,
        barbeiro.id, servico.id, data, hora,
        servico.duracao_min, servico.preco, sinal, pagamentoId
      );
    return { id: info.lastInsertRowid, pagamentoId };
  });

  let resultado;
  try {
    resultado = criar();
  } catch (e) {
    if (e.message === 'CONFLITO') {
      return res.status(409).json({ erro: 'Este horário acabou de ser ocupado. Escolha outro.' });
    }
    throw e;
  }

  // Em produção, aqui você chamaria a API do Mercado Pago / Stripe para gerar
  // o PIX real e receberia a confirmação via webhook.
  const codigoPix = `00020126580014BR.GOV.BCB.PIX0136${resultado.pagamentoId}520400005303986540${sinal.toFixed(2)}5802BR5918BARBEARIA PREMIUM6009SAO PAULO62070503***6304ABCD`;

  res.status(201).json({
    agendamento_id: resultado.id,
    pagamento_id: resultado.pagamentoId,
    sinal,
    expira_em_min: EXPIRACAO_SINAL_MIN,
    codigo_pix: codigoPix,
    mensagem: 'Agendamento criado! Pague o sinal para confirmar.',
  });
});

// Simula o webhook de confirmação de pagamento do PSP.
// Em produção, este endpoint seria chamado pelo Mercado Pago com assinatura validada.
router.post('/pagamento/confirmar', (req, res) => {
  const { pagamento_id } = req.body;
  if (!pagamento_id || typeof pagamento_id !== 'string') {
    return res.status(400).json({ erro: 'Informe o pagamento' });
  }
  expirarPendentes();
  const ag = db
    .prepare("SELECT * FROM agendamentos WHERE pagamento_id = ? AND status = 'pendente_pagamento'")
    .get(pagamento_id);
  if (!ag) {
    return res.status(404).json({ erro: 'Pagamento não encontrado, expirado ou já processado' });
  }

  db.prepare("UPDATE agendamentos SET sinal_pago = 1, status = 'confirmado' WHERE id = ?").run(ag.id);
  res.json({ ok: true, mensagem: 'Pagamento confirmado! Seu horário está garantido.' });
});

// Consulta de agendamento pelo telefone (cliente acompanhar)
router.get('/meus-agendamentos', (req, res) => {
  const { telefone } = req.query;
  if (!telefone) return res.status(400).json({ erro: 'Informe o telefone' });
  const rows = db
    .prepare(
      `SELECT a.id, a.data, a.hora, a.status, a.preco_total, a.sinal_valor, a.sinal_pago,
              s.nome AS servico, u.nome AS barbeiro
       FROM agendamentos a
       JOIN servicos s ON s.id = a.servico_id
       JOIN usuarios u ON u.id = a.barbeiro_id
       WHERE a.cliente_telefone = ?
       ORDER BY a.data DESC, a.hora DESC LIMIT 20`
    )
    .all(telefone);
  res.json(rows);
});

module.exports = router;
