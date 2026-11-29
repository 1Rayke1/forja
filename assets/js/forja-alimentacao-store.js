/*
  FORJA — persistência da área Alimentação.

  Quatro chaves aditivas, registradas no mesmo store das outras telas para que
  backup, nuvem e isolamento por conta continuem funcionando sem código
  especial. Nenhuma chave antiga muda de nome ou formato, e abrir a tela não
  grava nada: os valores padrão voltam em memória até o usuário interagir.
*/
(function (global) {
  "use strict";

  const F = global.Forja;
  if (!F || !F.registry) return;

  const K = F.KEYS;
  const DIAS = ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"];
  const REFEICOES = ["cafe", "almoco", "jantar"];

  function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function cleanId(value) {
    return typeof value === "string" ? value.trim().slice(0, 80) : "";
  }

  function normalizeList(value, limit) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    const result = [];
    value.forEach(item => {
      const text = cleanId(item);
      if (!text) return;
      const key = text.toLocaleLowerCase("pt-BR");
      if (seen.has(key)) return;
      seen.add(key);
      result.push(text);
      if (result.length >= limit) return;
    });
    return result.slice(0, limit);
  }

  function emptyRoutine() {
    const days = {};
    DIAS.forEach(day => {
      days[day] = {};
      REFEICOES.forEach(meal => { days[day][meal] = ""; });
    });
    return { version: 1, dias: days };
  }

  function normalizeRoutine(value) {
    const result = emptyRoutine();
    if (!isObject(value) || !isObject(value.dias)) return result;
    DIAS.forEach(day => {
      const source = isObject(value.dias[day]) ? value.dias[day] : {};
      REFEICOES.forEach(meal => { result.dias[day][meal] = cleanId(source[meal]); });
    });
    return result;
  }

  function normalizePreferences(value) {
    if (!isObject(value)) return { version: 1, orcamento: 0, periodo: "porcao" };
    const amount = Number(value.orcamento);
    return {
      version: 1,
      orcamento: Number.isFinite(amount) && amount >= 0
        ? Math.min(10000, Math.round(amount * 100) / 100)
        : 0,
      periodo: value.periodo === "semana" ? "semana" : "porcao"
    };
  }

  function readList(key, name, limit) {
    const stored = F.parseStorageValue(key);
    if (!stored.exists) return [];
    if (stored.error || !Array.isArray(stored.value)) {
      if (stored.raw !== undefined) F.archivePreservedValue(key, stored.raw, name + " em formato inválido");
      F.state.bootNotices.push("Os dados de " + name.toLowerCase() + " estavam inválidos. O original foi preservado.");
      return [];
    }
    return normalizeList(stored.value, limit);
  }

  function readObject(key, name, normalize) {
    const stored = F.parseStorageValue(key);
    if (!stored.exists) return normalize(null);
    if (stored.error || !isObject(stored.value)) {
      if (stored.raw !== undefined) F.archivePreservedValue(key, stored.raw, name + " em formato inválido");
      F.state.bootNotices.push("Os dados de " + name.toLowerCase() + " estavam inválidos. O original foi preservado.");
      return normalize(null);
    }
    return normalize(stored.value);
  }

  function assertList(value, name, limit) {
    if (!Array.isArray(value) || normalizeList(value, limit).length !== value.length) {
      throw new Error(name + " inválidos.");
    }
    return true;
  }

  function assertObject(value, name, normalize) {
    if (!isObject(value) || JSON.stringify(normalize(value)) !== JSON.stringify(value)) {
      throw new Error(name + " inválidas.");
    }
    return true;
  }

  F.registry.register({
    id: "alimentacaoFavoritos",
    key: K.alimentacaoFavoritos,
    label: "Receitas favoritas",
    empty: () => [],
    read: () => readList(K.alimentacaoFavoritos, "Favoritos de alimentação", 120),
    validate: value => assertList(value, "Receitas favoritas", 120),
    persist: () => F.saveJSON(K.alimentacaoFavoritos, F.state.alimentacaoFavoritos),
    summarize(value) {
      return { label: "Receitas favoritas", detail: (Array.isArray(value) ? value.length : 0) + " receita(s)" };
    }
  });

  F.registry.register({
    id: "alimentacaoDespensa",
    key: K.alimentacaoDespensa,
    label: "Ingredientes em casa",
    empty: () => [],
    read: () => readList(K.alimentacaoDespensa, "Despensa", 120),
    validate: value => assertList(value, "Ingredientes da despensa", 120),
    persist: () => F.saveJSON(K.alimentacaoDespensa, F.state.alimentacaoDespensa),
    summarize(value) {
      return { label: "Despensa", detail: (Array.isArray(value) ? value.length : 0) + " ingrediente(s)" };
    }
  });

  F.registry.register({
    id: "alimentacaoRotina",
    key: K.alimentacaoRotina,
    label: "Rotina alimentar",
    empty: emptyRoutine,
    read: () => readObject(K.alimentacaoRotina, "Rotina alimentar", normalizeRoutine),
    validate: value => assertObject(value, "Rotina alimentar", normalizeRoutine),
    persist: () => F.saveJSON(K.alimentacaoRotina, F.state.alimentacaoRotina),
    summarize(value) {
      const normalized = normalizeRoutine(value);
      let slots = 0;
      DIAS.forEach(day => REFEICOES.forEach(meal => {
        if (normalized.dias[day][meal]) slots += 1;
      }));
      return { label: "Rotina alimentar", detail: slots + " refeição(ões) organizada(s)" };
    }
  });

  F.registry.register({
    id: "alimentacaoPreferencias",
    key: K.alimentacaoPreferencias,
    label: "Preferências de alimentação",
    empty: () => normalizePreferences(null),
    read: () => readObject(K.alimentacaoPreferencias, "Preferências de alimentação", normalizePreferences),
    validate: value => assertObject(value, "Preferências de alimentação", normalizePreferences),
    persist: () => F.saveJSON(K.alimentacaoPreferencias, F.state.alimentacaoPreferencias),
    summarize(value) {
      const prefs = normalizePreferences(value);
      return {
        label: "Preferências de alimentação",
        detail: prefs.orcamento > 0
          ? "orçamento de R$ " + prefs.orcamento.toFixed(2).replace(".", ",") + " por " + (prefs.periodo === "semana" ? "semana" : "porção")
          : "sem orçamento definido"
      };
    }
  });

  F.alimentacaoStore = Object.freeze({
    DIAS,
    REFEICOES,
    normalizeList,
    normalizeRoutine,
    normalizePreferences,
    emptyRoutine
  });
})(window);
