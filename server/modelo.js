// Predicción de demanda (HU08, HU14, HU16): regresión lineal regularizada por tienda y producto.
export const UMBRAL_ERROR = 12; // % de error semanal sobre el que se avisa

export const numeroDia = (f) => Math.floor(Date.UTC(f.getFullYear(), f.getMonth(), f.getDate()) / 86_400_000);
export const diaSemana = (n) => (n + 4) % 7; // 0 es domingo
// Calendario de promociones de ejemplo: 5 de cada 35 días para cada producto.
export const enPromocion = (n, k) => (((n + k * 11) % 35) < 5 ? 1 : 0);

const rasgos = (n, promo, origen) => [1, ...[1, 2, 3, 4, 5, 6].map((d) => (diaSemana(n) === d ? 1 : 0)), (n - origen) / 100, promo];

function resolver(A, b) {
  const t = b.length;
  for (let i = 0; i < t; i++) {
    let p = i;
    for (let j = i + 1; j < t; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
    [A[i], A[p]] = [A[p], A[i]];
    [b[i], b[p]] = [b[p], b[i]];
    for (let j = i + 1; j < t; j++) {
      const f = A[j][i] / A[i][i];
      for (let c = i; c < t; c++) A[j][c] -= f * A[i][c];
      b[j] -= f * b[i];
    }
  }
  const x = Array(t).fill(0);
  for (let i = t - 1; i >= 0; i--) {
    let s = b[i];
    for (let c = i + 1; c < t; c++) s -= A[i][c] * x[c];
    x[i] = s / A[i][i];
  }
  return x;
}

// serie: [{ n, q }] ordenada por día. Devuelve una función que predice las unidades de un día.
export function entrenar(serie, k) {
  const origen = serie.at(-1)?.n ?? 0;
  const t = 9;
  const A = Array.from({ length: t }, () => Array(t).fill(0));
  const b = Array(t).fill(0);
  for (const { n, q } of serie) {
    const x = rasgos(n, enPromocion(n, k), origen);
    for (let i = 0; i < t; i++) {
      b[i] += x[i] * q;
      for (let j = 0; j < t; j++) A[i][j] += x[i] * x[j];
    }
  }
  for (let i = 0; i < t; i++) A[i][i] += i === 0 ? 1e-6 : 0.05;
  const w = resolver(A, b);
  return (n, promo = enPromocion(n, k)) => Math.max(0, rasgos(n, promo, origen).reduce((s, v, i) => s + v * w[i], 0));
}

// Error absoluto ponderado de los últimos 28 días, entrenando sin ellos, contra un promedio móvil.
export function evaluar(series) {
  const semanas = Array.from({ length: 4 }, () => ({ error: 0, total: 0 }));
  let modelo = 0;
  let base = 0;
  let total = 0;
  series.forEach(({ serie, k }) => {
    if (serie.length < 56) return;
    const antes = serie.slice(0, -28);
    const pred = entrenar(antes, k);
    const promedio = antes.slice(-28).reduce((s, d) => s + d.q, 0) / 28;
    serie.slice(-28).forEach((d, i) => {
      const e = Math.abs(d.q - pred(d.n));
      modelo += e;
      base += Math.abs(d.q - promedio);
      total += d.q;
      semanas[Math.floor(i / 7)].error += e;
      semanas[Math.floor(i / 7)].total += d.q;
    });
  });
  const pct = (e, t) => (t ? Math.round((e / t) * 1000) / 10 : 0);
  return {
    modelo: pct(modelo, total),
    base: pct(base, total),
    umbral: UMBRAL_ERROR,
    semanas: semanas.map((s, i) => {
      const error = pct(s.error, s.total);
      return { semana: i + 1, error, alerta: error > UMBRAL_ERROR };
    }),
  };
}
