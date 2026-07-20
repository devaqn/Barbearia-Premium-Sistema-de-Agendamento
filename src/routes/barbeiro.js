const express = require('express');
const { db } = require('../db');
const { autenticar } = require('../auth');
const { hojeLocal, DATA_RE } = require('../tempo');

const router = express.Router();
router.use(autenticar);

// Admin pode consultar a agenda de qualquer barbeiro via ?barbeiro_id=
function idAlvo(req) {
  if (req.usuario.papel === 'admin' && req.query.barbeiro_id) return Number(req.query.barbeiro_id);
  return req.usuario.id;
}

// Agenda de um dia (padrão: hoje)
router.get('/agenda', (req, res) => {
  const data = DATA_RE.test(req.query.data || '') ? req.query.data : hojeLocal();
  const rows = db
    .prepare(
      `SELECT a.*, s.nome AS servico
       FROM agendamentos a JOIN servicos s ON s.id = a.servico_id
       WHERE a.barbeiro_id = ? AND a.data = ?
       ORDER BY a.hora`
    )
    .all(idAlvo(req), data);
  res.json(rows);
});

// Atualiza status de um atendimento (concluir, cancelar, não compareceu)
router.patch('/agendamentos/:id/status', (req, res) => {
  const { status } = req.body;
  if (!['concluido', 'cancelado', 'nao_compareceu'].includes(status)) {
    return res.status(400).json({ erro: 'Status inválido' });
  }
  const ag = db.prepare('SELECT * FROM agendamentos WHERE id = ?').get(req.params.id);
  if (!ag) return res.status(404).json({ erro: 'Agendamento não encontrado' });
  if (req.usuario.papel !== 'admin' && ag.barbeiro_id !== req.usuario.id) {
    return res.status(403).json({ erro: 'Este agendamento não é seu' });
  }
  db.prepare('UPDATE agendamentos SET status = ? WHERE id = ?').run(status, ag.id);
  res.json({ ok: true });
});

// Registrar venda de produto (baixa estoque)
router.post('/vendas', (req, res) => {
  const { produto_id, quantidade } = req.body;
  const idProd = Number(produto_id);
  const qtd = quantidade == null ? 1 : Number(quantidade);
  if (!Number.isInteger(idProd) || idProd < 1) return res.status(400).json({ erro: 'Produto inválido' });
  if (!Number.isInteger(qtd) || qtd < 1) return res.status(400).json({ erro: 'Quantidade inválida' });

  const vender = db.transaction(() => {
    const produto = db.prepare('SELECT * FROM produtos WHERE id = ? AND ativo = 1').get(idProd);
    if (!produto) throw new Error('PRODUTO');
    if (produto.estoque < qtd) throw new Error('ESTOQUE');
    db.prepare('UPDATE produtos SET estoque = estoque - ? WHERE id = ?').run(qtd, produto.id);
    db.prepare(
      'INSERT INTO vendas_produtos (produto_id, barbeiro_id, quantidade, preco_unit) VALUES (?,?,?,?)'
    ).run(produto.id, req.usuario.id, qtd, produto.preco);
    return produto;
  });

  try {
    const p = vender();
    res.status(201).json({ ok: true, total: p.preco * qtd });
  } catch (e) {
    if (e.message === 'PRODUTO') return res.status(404).json({ erro: 'Produto não encontrado' });
    if (e.message === 'ESTOQUE') return res.status(400).json({ erro: 'Estoque insuficiente' });
    throw e;
  }
});

router.get('/produtos', (req, res) => {
  res.json(db.prepare('SELECT * FROM produtos WHERE ativo = 1 ORDER BY nome').all());
});

// Faturamento e comissão do barbeiro no período (padrão: mês atual)
router.get('/faturamento', (req, res) => {
  const id = idAlvo(req);
  const hoje = hojeLocal();
  const inicio = DATA_RE.test(req.query.inicio || '') ? req.query.inicio : hoje.slice(0, 8) + '01';
  const fim = DATA_RE.test(req.query.fim || '') ? req.query.fim : hoje;

  const barbeiro = db.prepare('SELECT comissao_pct FROM usuarios WHERE id = ?').get(id);
  if (!barbeiro) return res.status(404).json({ erro: 'Barbeiro não encontrado' });

  const servicos = db
    .prepare(
      `SELECT COUNT(*) AS qtd, COALESCE(SUM(preco_total),0) AS total
       FROM agendamentos WHERE barbeiro_id = ? AND status = 'concluido' AND data BETWEEN ? AND ?`
    )
    .get(id, inicio, fim);

  const produtos = db
    .prepare(
      `SELECT COALESCE(SUM(quantidade),0) AS qtd, COALESCE(SUM(quantidade*preco_unit),0) AS total
       FROM vendas_produtos WHERE barbeiro_id = ? AND data BETWEEN ? AND ?`
    )
    .get(id, inicio, fim);

  const detalheServicos = db
    .prepare(
      `SELECT s.nome, COUNT(*) AS qtd, SUM(a.preco_total) AS total
       FROM agendamentos a JOIN servicos s ON s.id = a.servico_id
       WHERE a.barbeiro_id = ? AND a.status = 'concluido' AND a.data BETWEEN ? AND ?
       GROUP BY s.id ORDER BY total DESC`
    )
    .all(id, inicio, fim);

  const detalheProdutos = db
    .prepare(
      `SELECT p.nome, SUM(v.quantidade) AS qtd, SUM(v.quantidade*v.preco_unit) AS total
       FROM vendas_produtos v JOIN produtos p ON p.id = v.produto_id
       WHERE v.barbeiro_id = ? AND v.data BETWEEN ? AND ?
       GROUP BY p.id ORDER BY total DESC`
    )
    .all(id, inicio, fim);

  const faturamentoTotal = servicos.total + produtos.total;
  res.json({
    periodo: { inicio, fim },
    comissao_pct: barbeiro.comissao_pct,
    servicos: { ...servicos, detalhe: detalheServicos },
    produtos: { ...produtos, detalhe: detalheProdutos },
    faturamento_total: faturamentoTotal,
    comissao_valor: Math.round(faturamentoTotal * (barbeiro.comissao_pct / 100) * 100) / 100,
  });
});

module.exports = router;
