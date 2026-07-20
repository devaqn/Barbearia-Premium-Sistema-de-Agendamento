const express = require('express');
const bcrypt = require('bcryptjs');
const { db, getConfig, setConfig } = require('../db');
const { autenticar, somenteAdmin } = require('../auth');
const { hojeLocal, DATA_RE, HORA_RE } = require('../tempo');

const router = express.Router();
router.use(autenticar, somenteAdmin);

// Converte campo numérico opcional: undefined = não enviado, null = inválido
function numero(v) {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function periodo(req) {
  const hoje = hojeLocal();
  return {
    inicio: DATA_RE.test(req.query.inicio || '') ? req.query.inicio : hoje.slice(0, 8) + '01',
    fim: DATA_RE.test(req.query.fim || '') ? req.query.fim : hoje,
  };
}

// ---- Dashboard geral ----
router.get('/dashboard', (req, res) => {
  const hoje = hojeLocal();
  const { inicio, fim } = periodo(req);

  const servicos = db
    .prepare(
      `SELECT COUNT(*) AS qtd, COALESCE(SUM(preco_total),0) AS total
       FROM agendamentos WHERE status = 'concluido' AND data BETWEEN ? AND ?`
    )
    .get(inicio, fim);

  const produtos = db
    .prepare(
      `SELECT COALESCE(SUM(quantidade),0) AS qtd, COALESCE(SUM(quantidade*preco_unit),0) AS total
       FROM vendas_produtos WHERE data BETWEEN ? AND ?`
    )
    .get(inicio, fim);

  const sinaisPendentes = db
    .prepare("SELECT COUNT(*) AS n FROM agendamentos WHERE status = 'pendente_pagamento'")
    .get().n;

  const agendamentosHoje = db
    .prepare("SELECT COUNT(*) AS n FROM agendamentos WHERE data = ? AND status = 'confirmado'")
    .get(hoje).n;

  // Faturamento e comissão por barbeiro
  const porBarbeiro = db
    .prepare(
      `SELECT u.id, u.nome, u.comissao_pct,
        COALESCE((SELECT SUM(a.preco_total) FROM agendamentos a
          WHERE a.barbeiro_id = u.id AND a.status='concluido' AND a.data BETWEEN ? AND ?),0) AS total_servicos,
        COALESCE((SELECT COUNT(*) FROM agendamentos a
          WHERE a.barbeiro_id = u.id AND a.status='concluido' AND a.data BETWEEN ? AND ?),0) AS qtd_servicos,
        COALESCE((SELECT SUM(v.quantidade*v.preco_unit) FROM vendas_produtos v
          WHERE v.barbeiro_id = u.id AND v.data BETWEEN ? AND ?),0) AS total_produtos
       FROM usuarios u WHERE u.papel = 'barbeiro' AND u.ativo = 1`
    )
    .all(inicio, fim, inicio, fim, inicio, fim)
    .map((b) => ({
      ...b,
      faturamento: b.total_servicos + b.total_produtos,
      comissao: Math.round((b.total_servicos + b.total_produtos) * (b.comissao_pct / 100) * 100) / 100,
    }));

  // Faturamento por dia (para gráfico)
  const porDia = db
    .prepare(
      `SELECT data, SUM(preco_total) AS total FROM agendamentos
       WHERE status = 'concluido' AND data BETWEEN ? AND ? GROUP BY data ORDER BY data`
    )
    .all(inicio, fim);

  res.json({
    periodo: { inicio, fim },
    faturamento_total: servicos.total + produtos.total,
    servicos,
    produtos,
    sinais_pendentes: sinaisPendentes,
    agendamentos_hoje: agendamentosHoje,
    por_barbeiro: porBarbeiro,
    por_dia: porDia,
  });
});

// ---- Agendamentos (todos) ----
router.get('/agendamentos', (req, res) => {
  const data = DATA_RE.test(req.query.data || '') ? req.query.data : hojeLocal();
  res.json(
    db
      .prepare(
        `SELECT a.*, s.nome AS servico, u.nome AS barbeiro
         FROM agendamentos a
         JOIN servicos s ON s.id = a.servico_id
         JOIN usuarios u ON u.id = a.barbeiro_id
         WHERE a.data = ? ORDER BY a.hora`
      )
      .all(data)
  );
});

// ---- Funcionários ----
router.get('/funcionarios', (req, res) => {
  res.json(
    db
      .prepare(
        "SELECT id, nome, email, papel, comissao_pct, ativo, hora_inicio, hora_fim, dias_trabalho FROM usuarios ORDER BY nome"
      )
      .all()
  );
});

router.post('/funcionarios', (req, res) => {
  const { nome, email, senha, comissao_pct, hora_inicio, hora_fim, dias_trabalho } = req.body;
  if (!nome || !email || !senha) return res.status(400).json({ erro: 'Nome, e-mail e senha são obrigatórios' });
  if (senha.length < 6) return res.status(400).json({ erro: 'Senha precisa de ao menos 6 caracteres' });
  const comissao = numero(comissao_pct);
  if (comissao === null || (comissao !== undefined && (comissao < 0 || comissao > 100))) {
    return res.status(400).json({ erro: 'Comissão inválida (0 a 100)' });
  }
  if ((hora_inicio && !HORA_RE.test(hora_inicio)) || (hora_fim && !HORA_RE.test(hora_fim))) {
    return res.status(400).json({ erro: 'Horário de trabalho inválido (use HH:MM)' });
  }
  try {
    const info = db
      .prepare(
        `INSERT INTO usuarios (nome, email, senha_hash, papel, comissao_pct, hora_inicio, hora_fim, dias_trabalho)
         VALUES (?,?,?,'barbeiro',?,?,?,?)`
      )
      .run(
        nome, email, bcrypt.hashSync(senha, 10),
        comissao ?? 50,
        hora_inicio || '09:00', hora_fim || '19:00',
        dias_trabalho || '1,2,3,4,5,6'
      );
    res.status(201).json({ id: info.lastInsertRowid });
  } catch (e) {
    if (String(e).includes('UNIQUE')) return res.status(409).json({ erro: 'Este e-mail já está cadastrado' });
    throw e;
  }
});

router.patch('/funcionarios/:id', (req, res) => {
  const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ erro: 'Funcionário não encontrado' });
  const { nome, comissao_pct, ativo, hora_inicio, hora_fim, dias_trabalho, senha } = req.body;

  // Valida tudo antes de gravar qualquer coisa
  if (senha && senha.length < 6) {
    return res.status(400).json({ erro: 'Senha precisa de ao menos 6 caracteres' });
  }
  const comissao = numero(comissao_pct);
  if (comissao === null || (comissao !== undefined && (comissao < 0 || comissao > 100))) {
    return res.status(400).json({ erro: 'Comissão inválida (0 a 100)' });
  }
  if ((hora_inicio && !HORA_RE.test(hora_inicio)) || (hora_fim && !HORA_RE.test(hora_fim))) {
    return res.status(400).json({ erro: 'Horário de trabalho inválido (use HH:MM)' });
  }

  db.prepare(
    `UPDATE usuarios SET
       nome = COALESCE(?, nome),
       comissao_pct = COALESCE(?, comissao_pct),
       ativo = COALESCE(?, ativo),
       hora_inicio = COALESCE(?, hora_inicio),
       hora_fim = COALESCE(?, hora_fim),
       dias_trabalho = COALESCE(?, dias_trabalho)
     WHERE id = ?`
  ).run(
    nome ?? null,
    comissao ?? null,
    ativo != null ? (Number(ativo) ? 1 : 0) : null,
    hora_inicio ?? null, hora_fim ?? null, dias_trabalho ?? null,
    u.id
  );
  if (senha) {
    db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(bcrypt.hashSync(senha, 10), u.id);
  }
  res.json({ ok: true });
});

// ---- Serviços ----
router.get('/servicos', (req, res) => {
  res.json(db.prepare('SELECT * FROM servicos ORDER BY nome').all());
});

router.post('/servicos', (req, res) => {
  const { nome, descricao, preco, duracao_min } = req.body;
  if (!nome) return res.status(400).json({ erro: 'Nome e preço são obrigatórios' });
  const p = numero(preco);
  const dur = numero(duracao_min);
  if (p === undefined || p === null || p < 0) return res.status(400).json({ erro: 'Preço inválido' });
  if (dur === null || (dur !== undefined && (!Number.isInteger(dur) || dur < 5))) {
    return res.status(400).json({ erro: 'Duração inválida (mínimo 5 min)' });
  }
  const info = db
    .prepare('INSERT INTO servicos (nome, descricao, preco, duracao_min) VALUES (?,?,?,?)')
    .run(nome, descricao || null, p, dur ?? 30);
  res.status(201).json({ id: info.lastInsertRowid });
});

router.patch('/servicos/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM servicos WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ erro: 'Serviço não encontrado' });
  const { nome, descricao, preco, duracao_min, ativo } = req.body;
  const p = numero(preco);
  const dur = numero(duracao_min);
  if (p === null || (p !== undefined && p < 0)) return res.status(400).json({ erro: 'Preço inválido' });
  if (dur === null || (dur !== undefined && (!Number.isInteger(dur) || dur < 5))) {
    return res.status(400).json({ erro: 'Duração inválida (mínimo 5 min)' });
  }
  db.prepare(
    `UPDATE servicos SET nome = COALESCE(?, nome), descricao = COALESCE(?, descricao),
     preco = COALESCE(?, preco), duracao_min = COALESCE(?, duracao_min), ativo = COALESCE(?, ativo)
     WHERE id = ?`
  ).run(nome ?? null, descricao ?? null, p ?? null, dur ?? null,
        ativo != null ? (Number(ativo) ? 1 : 0) : null, s.id);
  res.json({ ok: true });
});

// ---- Produtos ----
router.get('/produtos', (req, res) => {
  res.json(db.prepare('SELECT * FROM produtos ORDER BY nome').all());
});

router.post('/produtos', (req, res) => {
  const { nome, preco, estoque } = req.body;
  if (!nome) return res.status(400).json({ erro: 'Nome e preço são obrigatórios' });
  const p = numero(preco);
  const est = numero(estoque);
  if (p === undefined || p === null || p < 0) return res.status(400).json({ erro: 'Preço inválido' });
  if (est === null || (est !== undefined && (!Number.isInteger(est) || est < 0))) {
    return res.status(400).json({ erro: 'Estoque inválido' });
  }
  const info = db
    .prepare('INSERT INTO produtos (nome, preco, estoque) VALUES (?,?,?)')
    .run(nome, p, est ?? 0);
  res.status(201).json({ id: info.lastInsertRowid });
});

router.patch('/produtos/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM produtos WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ erro: 'Produto não encontrado' });
  const { nome, preco, estoque, ativo } = req.body;
  const pr = numero(preco);
  const est = numero(estoque);
  if (pr === null || (pr !== undefined && pr < 0)) return res.status(400).json({ erro: 'Preço inválido' });
  if (est === null || (est !== undefined && (!Number.isInteger(est) || est < 0))) {
    return res.status(400).json({ erro: 'Estoque inválido' });
  }
  db.prepare(
    `UPDATE produtos SET nome = COALESCE(?, nome), preco = COALESCE(?, preco),
     estoque = COALESCE(?, estoque), ativo = COALESCE(?, ativo) WHERE id = ?`
  ).run(nome ?? null, pr ?? null, est ?? null,
        ativo != null ? (Number(ativo) ? 1 : 0) : null, p.id);
  res.json({ ok: true });
});

// ---- Configurações ----
router.get('/config', (req, res) => {
  res.json({
    sinal_pct: Number(getConfig('sinal_pct', 30)),
    nome_barbearia: getConfig('nome_barbearia', 'Barbearia'),
  });
});

router.patch('/config', (req, res) => {
  const { sinal_pct, nome_barbearia } = req.body;
  if (sinal_pct != null) {
    const pct = Number(sinal_pct);
    if (isNaN(pct) || pct < 0 || pct > 100) return res.status(400).json({ erro: 'Percentual de sinal inválido' });
    setConfig('sinal_pct', pct);
  }
  if (nome_barbearia) setConfig('nome_barbearia', nome_barbearia);
  res.json({ ok: true });
});

module.exports = router;
