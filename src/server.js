const express = require('express');
const path = require('path');
require('./db'); // inicializa o banco e o seed

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use('/api/publico', require('./routes/publico'));
app.use('/api/conta', require('./routes/conta'));
app.use('/api/barbeiro', require('./routes/barbeiro'));
app.use('/api/admin', require('./routes/admin'));

// Tratamento central de erros
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
    return res.status(400).json({ erro: 'Corpo da requisição inválido' });
  }
  console.error(err);
  res.status(500).json({ erro: 'Erro interno do servidor' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Barbearia rodando em http://localhost:${PORT}`);
  console.log(`Cliente:  http://localhost:${PORT}/`);
  console.log(`Painel:   http://localhost:${PORT}/login.html`);
});
