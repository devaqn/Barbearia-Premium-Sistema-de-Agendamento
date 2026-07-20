const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const path = require('path');

const db = new DatabaseSync(path.join(__dirname, '..', 'barbearia.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

// Equivalente ao db.transaction() do better-sqlite3
function transaction(fn) {
  return (...args) => {
    db.exec('BEGIN');
    try {
      const resultado = fn(...args);
      db.exec('COMMIT');
      return resultado;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
}
db.transaction = transaction;

db.exec(`
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL CHECK (papel IN ('admin', 'barbeiro')),
  comissao_pct REAL NOT NULL DEFAULT 50,
  foto TEXT,
  ativo INTEGER NOT NULL DEFAULT 1,
  hora_inicio TEXT NOT NULL DEFAULT '09:00',
  hora_fim TEXT NOT NULL DEFAULT '19:00',
  dias_trabalho TEXT NOT NULL DEFAULT '1,2,3,4,5,6'
);

CREATE TABLE IF NOT EXISTS servicos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  descricao TEXT,
  preco REAL NOT NULL,
  duracao_min INTEGER NOT NULL DEFAULT 30,
  ativo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS produtos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  preco REAL NOT NULL,
  estoque INTEGER NOT NULL DEFAULT 0,
  ativo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS agendamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_nome TEXT NOT NULL,
  cliente_telefone TEXT NOT NULL,
  cliente_email TEXT,
  barbeiro_id INTEGER NOT NULL REFERENCES usuarios(id),
  servico_id INTEGER NOT NULL REFERENCES servicos(id),
  data TEXT NOT NULL,
  hora TEXT NOT NULL,
  duracao_min INTEGER NOT NULL,
  preco_total REAL NOT NULL,
  sinal_valor REAL NOT NULL,
  sinal_pago INTEGER NOT NULL DEFAULT 0,
  pagamento_id TEXT,
  status TEXT NOT NULL DEFAULT 'pendente_pagamento'
    CHECK (status IN ('pendente_pagamento','confirmado','concluido','cancelado','nao_compareceu')),
  criado_em TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS vendas_produtos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  produto_id INTEGER NOT NULL REFERENCES produtos(id),
  barbeiro_id INTEGER NOT NULL REFERENCES usuarios(id),
  quantidade INTEGER NOT NULL DEFAULT 1,
  preco_unit REAL NOT NULL,
  data TEXT NOT NULL DEFAULT (date('now','localtime')),
  criado_em TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS config (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ag_barbeiro_data ON agendamentos(barbeiro_id, data);
CREATE INDEX IF NOT EXISTS idx_ag_data ON agendamentos(data);
`);

// ---- Seed inicial (roda só uma vez) ----
const temUsuarios = db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n > 0;
if (!temUsuarios) {
  const insUser = db.prepare(
    'INSERT INTO usuarios (nome, email, senha_hash, papel, comissao_pct) VALUES (?,?,?,?,?)'
  );
  insUser.run('Administrador', 'admin@barbearia.com', bcrypt.hashSync('admin123', 10), 'admin', 0);
  insUser.run('Carlos Silva', 'carlos@barbearia.com', bcrypt.hashSync('barbeiro123', 10), 'barbeiro', 50);
  insUser.run('Rafael Souza', 'rafael@barbearia.com', bcrypt.hashSync('barbeiro123', 10), 'barbeiro', 50);
  insUser.run('Diego Santos', 'diego@barbearia.com', bcrypt.hashSync('barbeiro123', 10), 'barbeiro', 45);

  const insServ = db.prepare(
    'INSERT INTO servicos (nome, descricao, preco, duracao_min) VALUES (?,?,?,?)'
  );
  insServ.run('Corte de Cabelo', 'Corte masculino tradicional ou moderno', 45, 30);
  insServ.run('Barba', 'Barba completa com toalha quente', 35, 30);
  insServ.run('Corte + Barba', 'Combo corte e barba', 70, 60);
  insServ.run('Sobrancelha', 'Design de sobrancelha na navalha', 15, 15);
  insServ.run('Pigmentação', 'Pigmentação de barba ou cabelo', 60, 45);

  const insProd = db.prepare('INSERT INTO produtos (nome, preco, estoque) VALUES (?,?,?)');
  insProd.run('Pomada Modeladora', 40, 20);
  insProd.run('Óleo para Barba', 35, 15);
  insProd.run('Shampoo Antiqueda', 50, 10);
  insProd.run('Minoxidil', 90, 8);

  db.prepare("INSERT INTO config (chave, valor) VALUES ('sinal_pct', '30')").run();
  db.prepare("INSERT INTO config (chave, valor) VALUES ('nome_barbearia', 'Barbearia Premium')").run();
  console.log('Banco de dados criado com dados iniciais.');
}

function getConfig(chave, padrao) {
  const row = db.prepare('SELECT valor FROM config WHERE chave = ?').get(chave);
  return row ? row.valor : padrao;
}

function setConfig(chave, valor) {
  db.prepare(
    'INSERT INTO config (chave, valor) VALUES (?,?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor'
  ).run(chave, String(valor));
}

module.exports = { db, getConfig, setConfig };
