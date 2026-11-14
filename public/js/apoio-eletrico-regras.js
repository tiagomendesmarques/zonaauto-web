// Regras do apoio de 2027 para famílias carenciadas comprarem carro elétrico, e as contas do simulador.
// Ainda não é lei: tudo o que muda com o regulamento está em RULES. O mesmo ficheiro corre no navegador
// (window.ApoioEletrico) e no servidor (require), para as contas serem as mesmas nos dois lados e nos testes.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ApoioEletrico = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const RULES = {
    refIncome: 11572,      // € líquidos por ano, por adulto equivalente (80% do rendimento mediano)
    wFirst: 1, wOther14: 0.5, wChild: 0.3, // escala da OCDE modificada (pessoas com 14+ anos / crianças)
    monthsPerYear: 14,     // ordenados e pensões com subsídios de férias e de Natal
    nearMargin: 1.10,      // até 10% acima do limite: "perto do limite"
    pct: 0.80,             // percentagem do preço sem IVA (as notícias falaram de 70% a 90%; fica 80%)
    cap: 15000, abateBonus: 1000,
    vat: 1.23,
    // Isenção de IVA para estas famílias, anunciada pela ministra a 12/11/2026 (o IVA é pago por outra fonte do Estado)
    vatExempt: true,
    minPrice: 5000, maxPrice: 37500,
    maxPeople: 10,
    // Prestação indicativa do crédito para o resto: 120 meses, sem entrada, com uma TAEG de referência.
    // 11% ≈ TAEG média do crédito a usados (o Banco de Portugal fixou o máximo em 14,3% no 4.º trimestre de 2026,
    // que é a média do trimestre anterior mais um quarto). Rever quando houver uma proposta real de um banco.
    creditMonths: 120,
    creditRate: 0.11,
  };

  const cents = (n) => Math.round(n * 100) / 100;

  // Soma dos pesos da casa: 1 para a primeira pessoa, 0,5 para cada outra com 14+ anos, 0,3 por criança.
  const weights = (adults, kids) => cents(RULES.wFirst + RULES.wOther14 * Math.max(0, adults - 1) + RULES.wChild * kids);

  // Rendimento líquido anual máximo da casa.
  const houseLimit = (adults, kids) => cents(RULES.refIncome * weights(adults, kids));

  // Apoio para um carro (preço com IVA), com uma percentagem do preço sem IVA, até ao teto.
  function support(price, pct, abate) {
    const cap = RULES.cap + (abate ? RULES.abateBonus : 0);
    return Math.min(Math.round((price / RULES.vat) * pct), cap);
  }

  // Contas de um carro (preço com IVA): apoio de 80% do preço sem IVA até ao teto; se a família estiver isenta
  // de IVA, paga só o preço sem IVA menos o apoio.
  function simulate(price, abate) {
    const base = Math.round(price / RULES.vat);
    const vat = price - base;
    const ref = support(price, RULES.pct, abate);
    const pays = (RULES.vatExempt ? base : price) - ref;
    const capped = ref === RULES.cap + (abate ? RULES.abateBonus : 0);
    return { price, base, vat, ref, pays, capped, monthly: Math.round(monthlyPayment(pays)) };
  }

  // Prestação mensal (sistema francês, prestações iguais) para pagar `amount` em creditMonths meses.
  function monthlyPayment(amount, months = RULES.creditMonths, annualRate = RULES.creditRate) {
    if (!(amount > 0)) return 0;
    const r = annualRate / 12;
    if (!r) return amount / months;
    return (amount * r) / (1 - (1 + r) ** -months);
  }

  // ok = deve ter direito; warn = perto do limite (até 10% acima); no = acima do limite.
  function verdict({ tarifa, adults, kids, income }) {
    const annual = (Number(income) || 0) * RULES.monthsPerYear;
    const limit = houseLimit(adults, kids);
    if (tarifa === 'sim') return { kind: 'ok', via: 'tarifa', annual, limit };
    if (annual <= limit) return { kind: 'ok', via: 'rend', annual, limit };
    if (annual <= cents(limit * RULES.nearMargin)) return { kind: 'warn', annual, limit };
    return { kind: 'no', annual, limit };
  }

  return { RULES, weights, houseLimit, support, simulate, verdict, monthlyPayment };
});
