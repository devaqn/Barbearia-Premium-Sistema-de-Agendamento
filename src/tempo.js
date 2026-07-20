// Datas/horas sempre no fuso local do servidor (toISOString usaria UTC e
// erraria o "hoje" à noite em fusos como o do Brasil).
function hojeLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function agoraMin() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function paraMin(h) {
  const [hh, mm] = h.split(':').map(Number);
  return hh * 60 + mm;
}

function paraHora(m) {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

module.exports = { hojeLocal, agoraMin, paraMin, paraHora, HORA_RE, DATA_RE };
