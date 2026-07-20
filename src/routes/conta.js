const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { gerarToken, autenticar } = require('../auth');

const router = express.Router();

router.post('/login', (req, res) => {
  const { email, senha } = req.body;
  const usuario = db.prepare('SELECT * FROM usuarios WHERE email = ? AND ativo = 1').get(email || '');
  if (!usuario || !bcrypt.compareSync(senha || '', usuario.senha_hash)) {
    return res.status(401).json({ erro: 'E-mail ou senha incorretos' });
  }
  res.json({
    token: gerarToken(usuario),
    usuario: { id: usuario.id, nome: usuario.nome, papel: usuario.papel },
  });
});

router.get('/eu', autenticar, (req, res) => {
  res.json(req.usuario);
});

router.post('/trocar-senha', autenticar, (req, res) => {
  const { senha_atual, senha_nova } = req.body;
  if (!senha_nova || senha_nova.length < 6) {
    return res.status(400).json({ erro: 'A nova senha precisa de ao menos 6 caracteres' });
  }
  const usuario = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.usuario.id);
  if (!bcrypt.compareSync(senha_atual || '', usuario.senha_hash)) {
    return res.status(401).json({ erro: 'Senha atual incorreta' });
  }
  db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(bcrypt.hashSync(senha_nova, 10), usuario.id);
  res.json({ ok: true });
});

module.exports = router;
