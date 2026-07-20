# 💈 Barbearia Premium — Sistema de Agendamento

Sistema web **completo** para barbearias: o cliente agenda online e paga o sinal via PIX, o barbeiro gerencia sua agenda e acompanha sua comissão, e o administrador enxerga o faturamento de toda a operação.

> **Zero configuração:** `npm install && npm start` e o sistema sobe com banco de dados criado e dados de exemplo. Sem Docker, sem banco externo, sem chave de API.

---

## 📑 Índice

- [Visão geral](#-visão-geral)
- [Tecnologias](#-tecnologias)
- [Como rodar](#-como-rodar)
- [Acessos e credenciais](#-acessos-e-credenciais)
- [Funcionalidades](#-funcionalidades)
- [Como funciona o agendamento](#-como-funciona-o-agendamento)
- [Pagamento do sinal (PIX)](#-pagamento-do-sinal-pix)
- [API](#-api)
- [Estrutura do projeto](#-estrutura-do-projeto)
- [Banco de dados](#-banco-de-dados)
- [Segurança](#-segurança)
- [Colocando em produção](#-colocando-em-produção)

---

## 🎯 Visão geral

O sistema tem **três perfis de uso**, cada um com sua própria interface:

| Perfil | Quem usa | O que faz |
|---|---|---|
| 🧔 **Cliente** | Qualquer pessoa, sem cadastro | Agenda serviço, escolhe o profissional, paga o sinal via PIX e acompanha seus horários pelo telefone |
| ✂️ **Barbeiro** | Funcionário logado | Vê os clientes do dia, conclui atendimentos, registra venda de produtos e acompanha faturamento e comissão |
| 👑 **Admin** | Dono da barbearia | Dashboard financeiro, comissão de cada barbeiro, cadastro de equipe, serviços, produtos e configurações |

```mermaid
flowchart LR
    C[Cliente] -->|agenda + paga sinal| S[(Sistema)]
    S -->|agenda do dia| B[Barbeiro]
    B -->|conclui atendimento<br>vende produtos| S
    S -->|faturamento + comissões| A[Admin]
    A -->|cadastra equipe,<br>serviços e produtos| S
```

## 🛠 Tecnologias

- **Backend:** Node.js + [Express](https://expressjs.com/) — API REST em JavaScript puro
- **Banco:** SQLite via [`node:sqlite`](https://nodejs.org/api/sqlite.html), o módulo **nativo do Node 22+** — nenhuma dependência que precise compilar
- **Autenticação:** JWT ([jsonwebtoken](https://github.com/auth0/node-jsonwebtoken)) + senhas com hash [bcryptjs](https://github.com/dcodeIO/bcrypt.js)
- **Frontend:** HTML, CSS e JavaScript puros — sem framework, sem build, tema escuro estilo barbearia

Apenas **3 dependências** no `package.json`: `express`, `jsonwebtoken` e `bcryptjs`.

## 🚀 Como rodar

**Pré-requisito:** Node.js 22 ou superior (o banco usa o SQLite embutido do Node).

```bash
npm install
npm start
```

Pronto. Acesse **http://localhost:3000**.

Na primeira execução o arquivo `barbearia.db` é criado automaticamente com serviços, produtos e equipe de exemplo. Para "zerar" o sistema, basta apagar esse arquivo e reiniciar.

```bash
# modo desenvolvimento (reinicia ao salvar arquivos)
npm run dev
```

## 🔑 Acessos e credenciais

| Página | URL | Credenciais de teste |
|---|---|---|
| Agendamento (cliente) | `http://localhost:3000/` | — não precisa de login |
| Login da equipe | `http://localhost:3000/login.html` | — |
| Painel do barbeiro | `http://localhost:3000/barbeiro.html` | `carlos@barbearia.com` / `barbeiro123`<br>`rafael@barbearia.com` / `barbeiro123`<br>`diego@barbearia.com` / `barbeiro123` |
| Painel administrativo | `http://localhost:3000/admin.html` | `admin@barbearia.com` / `admin123` |

> ⚠️ **Troque todas as senhas antes de usar de verdade** (o admin altera as da equipe na aba Funcionários).

## ✨ Funcionalidades

### 🧔 Cliente (página pública)

- Fluxo de agendamento em **5 passos**: serviço → profissional → data/horário → dados → pagamento
- Só aparecem **horários realmente livres**, calculados a partir de:
  - duração de cada serviço (corte 30 min, combo 60 min, sobrancelha 15 min...)
  - jornada e dias de trabalho de cada barbeiro
  - agendamentos já confirmados ou aguardando pagamento
- Pagamento do **sinal** (percentual configurável, padrão 30%) via PIX copia-e-cola
- Reserva **expira em 15 minutos** se o sinal não for pago — o horário volta a ficar livre
- Consulta de agendamentos pelo telefone, sem precisar de conta

### ✂️ Barbeiro

- **Agenda do dia:** todos os clientes com horário, telefone, serviço, valor e situação do sinal
- Ações por atendimento: **Concluir** · **Não compareceu** · **Cancelar**
- **Venda de produtos** com baixa automática de estoque
- **Faturamento e comissão** por período: total de serviços + produtos, percentual individual e valor a receber, com detalhamento por serviço e por produto

### 👑 Admin

- **Dashboard financeiro:** faturamento total, gráfico por dia, serviços concluídos, produtos vendidos
- **Comissões:** tabela com faturamento e comissão calculada de cada barbeiro no período
- **Agendamentos do dia** de toda a equipe
- **Funcionários:** cadastrar barbeiro, definir % de comissão individual, ativar/desativar
- **Serviços:** nome, preço e duração editáveis inline
- **Produtos:** preço e estoque editáveis inline
- **Configurações:** nome da barbearia e percentual do sinal

## 📅 Como funciona o agendamento

```mermaid
sequenceDiagram
    actor C as Cliente
    participant S as Sistema
    actor B as Barbeiro

    C->>S: escolhe serviço, barbeiro e data
    S-->>C: horários livres (jornada − ocupados)
    C->>S: confirma horário e envia dados
    S-->>C: reserva criada + código PIX do sinal
    Note over S: horário fica bloqueado por 15 min
    C->>S: paga o sinal
    S-->>C: ✅ horário garantido
    Note over S: sem pagamento em 15 min,<br>a reserva expira e o horário libera
    B->>S: no dia: vê o cliente na agenda
    B->>S: marca como concluído
    S-->>B: valor entra no faturamento e na comissão
```

Regras que o servidor garante (não dá para burlar pelo navegador):

- ❌ data passada ou horário que já passou hoje
- ❌ dia em que o barbeiro não trabalha / fora do expediente dele
- ❌ horário que conflita com outro agendamento (mesmo parcialmente)
- ❌ barbeiro inexistente, desativado ou que não é barbeiro
- ✔️ revalidação de conflito **dentro de uma transação** na hora de gravar — duas pessoas não conseguem o mesmo horário nem clicando juntas

## 💰 Pagamento do sinal (PIX)

O valor do sinal é `preço do serviço × percentual configurado` (padrão 30% — ex.: corte de R$ 45 → sinal de R$ 13,50). O restante o cliente paga na barbearia.

> 🧪 **Modo demonstração:** o código PIX gerado é simbólico e o botão *"Já paguei — confirmar"* faz o papel do webhook do provedor. **Nenhum dinheiro é movimentado.**

Para receber de verdade, integre um provedor (ex.: Mercado Pago):

1. Em [`src/routes/publico.js`](src/routes/publico.js), na rota `POST /agendar`, troque a geração do código pela chamada de **criar cobrança PIX** do provedor;
2. Configure o webhook do provedor apontando para `POST /api/publico/pagamento/confirmar` e **valide a assinatura** da notificação antes de confirmar;
3. O restante do sistema já está pronto — expiração de reserva, bloqueio de horário e status são os mesmos.

## 🔌 API

Todas as respostas são JSON. Rotas autenticadas exigem o header `Authorization: Bearer <token>`.

<details>
<summary><strong>Público</strong> — sem autenticação</summary>

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/publico/info` | Nome da barbearia e % do sinal |
| `GET` | `/api/publico/servicos` | Serviços ativos |
| `GET` | `/api/publico/barbeiros` | Barbeiros ativos |
| `GET` | `/api/publico/horarios?barbeiro_id&servico_id&data` | Horários livres |
| `POST` | `/api/publico/agendar` | Cria a reserva e retorna o PIX do sinal |
| `POST` | `/api/publico/pagamento/confirmar` | Confirma o pagamento (webhook) |
| `GET` | `/api/publico/meus-agendamentos?telefone` | Agendamentos do cliente |

</details>

<details>
<summary><strong>Conta</strong> — login e senha</summary>

| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/api/conta/login` | Login (retorna token JWT, válido por 12h) |
| `GET` | `/api/conta/eu` | Dados do usuário logado |
| `POST` | `/api/conta/trocar-senha` | Troca a própria senha |

</details>

<details>
<summary><strong>Barbeiro</strong> — requer login</summary>

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/barbeiro/agenda?data` | Agenda do dia |
| `PATCH` | `/api/barbeiro/agendamentos/:id/status` | Concluir / cancelar / não compareceu |
| `GET` | `/api/barbeiro/produtos` | Produtos disponíveis |
| `POST` | `/api/barbeiro/vendas` | Registra venda (baixa estoque) |
| `GET` | `/api/barbeiro/faturamento?inicio&fim` | Faturamento e comissão no período |

</details>

<details>
<summary><strong>Admin</strong> — requer login de administrador</summary>

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/admin/dashboard?inicio&fim` | Indicadores, gráfico e comissões |
| `GET` | `/api/admin/agendamentos?data` | Agendamentos de todos os barbeiros |
| `GET` / `POST` / `PATCH` | `/api/admin/funcionarios[/:id]` | Equipe |
| `GET` / `POST` / `PATCH` | `/api/admin/servicos[/:id]` | Serviços |
| `GET` / `POST` / `PATCH` | `/api/admin/produtos[/:id]` | Produtos |
| `GET` / `PATCH` | `/api/admin/config` | Nome da barbearia e % do sinal |

</details>

## 📂 Estrutura do projeto

```
agendamento/
├── package.json
├── barbearia.db            ← criado automaticamente na 1ª execução
├── src/
│   ├── server.js           ← servidor Express e registro das rotas
│   ├── db.js               ← conexão SQLite, schema e dados iniciais
│   ├── auth.js             ← JWT: gerar token, autenticar, exigir admin
│   ├── tempo.js            ← datas/horas no fuso local + validações
│   └── routes/
│       ├── publico.js      ← agendamento, horários, pagamento do sinal
│       ├── conta.js        ← login e troca de senha
│       ├── barbeiro.js     ← agenda, vendas, faturamento/comissão
│       └── admin.js        ← dashboard, equipe, serviços, produtos, config
└── public/
    ├── index.html          ← página do cliente (5 passos)
    ├── login.html          ← login da equipe
    ├── barbeiro.html       ← painel do barbeiro
    ├── admin.html          ← painel administrativo
    ├── css/estilo.css      ← tema escuro compartilhado
    └── js/util.js          ← helpers: API, moeda, datas, escape de HTML
```

## 🗃 Banco de dados

```mermaid
erDiagram
    usuarios ||--o{ agendamentos : atende
    usuarios ||--o{ vendas_produtos : vende
    servicos ||--o{ agendamentos : "é o serviço de"
    produtos ||--o{ vendas_produtos : "é vendido em"

    usuarios {
        int id PK
        text nome
        text email UK
        text senha_hash
        text papel "admin | barbeiro"
        real comissao_pct
        text hora_inicio
        text hora_fim
        text dias_trabalho "ex: 1,2,3,4,5,6"
    }
    servicos {
        int id PK
        text nome
        real preco
        int duracao_min
    }
    produtos {
        int id PK
        text nome
        real preco
        int estoque
    }
    agendamentos {
        int id PK
        text cliente_nome
        text cliente_telefone
        text data
        text hora
        real preco_total
        real sinal_valor
        int sinal_pago
        text status "pendente | confirmado | concluido | cancelado | faltou"
    }
    vendas_produtos {
        int id PK
        int quantidade
        real preco_unit
        text data
    }
```

A tabela `config` (chave/valor) guarda o nome da barbearia e o percentual do sinal.

## 🔒 Segurança

- Senhas armazenadas com **bcrypt** (nunca em texto puro)
- Sessão via **JWT com expiração de 12h**; rotas de admin exigem papel `admin` no servidor
- Todo conteúdo digitado por usuários é **escapado antes de virar HTML** (proteção contra XSS)
- Todas as regras de negócio (conflitos, expediente, valores) são validadas **no servidor** — o frontend é só conveniência
- Consultas SQL sempre **parametrizadas** (proteção contra SQL injection)
- Reserva sem pagamento **expira automaticamente**, impedindo que horários sejam sequestrados

## 🌐 Colocando em produção

Checklist antes de publicar:

1. **Defina `JWT_SECRET`** com um valor longo e aleatório: `JWT_SECRET=... npm start`
2. **Troque as senhas** do admin e dos barbeiros de exemplo
3. **Integre o PSP de pagamento** ([ver seção PIX](#-pagamento-do-sinal-pix)) — sem isso, a confirmação do sinal é simulada
4. Sirva atrás de **HTTPS** (ex.: nginx/Caddy como proxy reverso)
5. Faça **backup periódico** do arquivo `barbearia.db`
6. Opcional: `PORT=8080` para trocar a porta

---

Feito com ☕ e ✂️ — bom proveito!
