// Funções compartilhadas entre as páginas
const API = '/api';

// Escapa texto vindo de usuários antes de inserir em HTML (evita XSS)
function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function moeda(v) {
  return (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function dataBR(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function rotuloStatus(s) {
  return {
    pendente_pagamento: 'Aguardando sinal',
    confirmado: 'Confirmado',
    concluido: 'Concluído',
    cancelado: 'Cancelado',
    nao_compareceu: 'Não compareceu',
  }[s] || s;
}

async function api(caminho, opcoes = {}) {
  const token = localStorage.getItem('token');
  const resp = await fetch(API + caminho, {
    ...opcoes,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(opcoes.headers || {}),
    },
    body: opcoes.body ? JSON.stringify(opcoes.body) : undefined,
  });
  const dados = await resp.json().catch(() => ({}));
  if (resp.status === 401 && token) {
    localStorage.removeItem('token');
    localStorage.removeItem('usuario');
    window.location.href = '/login.html';
    throw new Error('Sessão expirada');
  }
  if (!resp.ok) throw new Error(dados.erro || 'Erro na requisição');
  return dados;
}

function mostrarMsg(el, texto, tipo) {
  el.textContent = texto;
  el.className = 'msg ' + tipo;
  if (tipo === 'ok') setTimeout(() => (el.className = 'msg'), 4000);
}

function usuarioLogado() {
  try { return JSON.parse(localStorage.getItem('usuario')); } catch { return null; }
}

function exigirLogin(papel) {
  const u = usuarioLogado();
  if (!u || !localStorage.getItem('token')) { window.location.href = '/login.html'; return null; }
  if (papel && u.papel !== papel) {
    window.location.href = u.papel === 'admin' ? '/admin.html' : '/barbeiro.html';
    return null;
  }
  return u;
}

function sair() {
  localStorage.removeItem('token');
  localStorage.removeItem('usuario');
  window.location.href = '/login.html';
}
