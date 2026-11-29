/*
  FORJA — tela Alimentação.

  Toda a interação acontece em cima da biblioteca local (forja-alimentacao-dados.js)
  e das chaves registradas em forja-alimentacao-store.js. Nenhuma busca, imagem
  ou substituição depende de rede.
*/
(function (global) {
  "use strict";

  const F = global.Forja;
  if (!F) return;
  const doc = global.document;
  let A = null;
  let mounted = false;
  let currentPanel = "";

  const TITLES = {
    buscar: "Buscar receitas",
    receitas: "Todas as receitas",
    despensa: "Com meus ingredientes",
    orcamento: "Por orçamento",
    substituicoes: "Substituições inteligentes",
    rotina: "Minha rotina alimentar",
    dicas: "Dicas da FORJA"
  };

  function node(tag, options, children) {
    const settings = options || {};
    const element = doc.createElement(tag);
    if (settings.className) element.className = settings.className;
    if (settings.text !== undefined) element.textContent = String(settings.text);
    if (settings.attrs) Object.entries(settings.attrs).forEach(([key, value]) => {
      element.setAttribute(key, String(value));
    });
    (children || []).forEach(child => {
      if (child) element.appendChild(typeof child === "string" ? doc.createTextNode(child) : child);
    });
    return element;
  }

  function clear(target) {
    while (target && target.firstChild) target.removeChild(target.firstChild);
  }

  function byId(id) { return doc.getElementById(id); }

  /* As receitas guardam caminhos da raiz; a tela pode viver em /alimentacao/. */
  function imageSrc(path) {
    const root = (doc.body && doc.body.dataset.root) || "";
    return root + String(path || "").replace(/^\/+/, "");
  }

  const ICONS = {
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 3 5 14h6l-1 7 9-12h-6l1-6Z"/></svg>',
    coin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M14.5 9.5c-.6-.9-1.5-1.3-2.5-1.3-1.4 0-2.5.8-2.5 1.9 0 2.6 5 1.2 5 3.7 0 1.1-1.1 1.9-2.5 1.9-1 0-1.9-.4-2.5-1.2M12 6.5v11"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-9.8A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z"/></svg>'
  };

  function icon(name) {
    const span = node("span", { className: "food-icon" });
    span.innerHTML = ICONS[name] || "";
    return span;
  }

  function favorites() {
    return Array.isArray(F.state.alimentacaoFavoritos) ? F.state.alimentacaoFavoritos : [];
  }

  function pantry() {
    return Array.isArray(F.state.alimentacaoDespensa) ? F.state.alimentacaoDespensa : [];
  }

  function routine() {
    return F.state.alimentacaoRotina || (F.alimentacaoStore && F.alimentacaoStore.emptyRoutine()) ||
      { dias: {} };
  }

  function prefs() {
    return F.state.alimentacaoPreferencias || { orcamento: 0, periodo: "porcao" };
  }

  function persist(key, value, message) {
    F.state[key] = value;
    const ok = F.saveJSON(F.KEYS[key], value);
    if (ok && message) F.showToast(message);
    return ok;
  }

  function isFavorite(id) { return favorites().indexOf(id) !== -1; }

  function substitutionsForRecipe(recipe, name) {
    if (!recipe) return A.substituicoesPara(name);
    const source = Object.keys(recipe.substituicoes || {}).find(key => A.sameIngredient(key, name));
    const entries = source ? recipe.substituicoes[source] : [];
    return (Array.isArray(entries) ? entries : []).map(item => ({
      alternativa: item.alternativa,
      motivo: item.motivo || "Alternativa possível; ajuste o preparo conforme necessário.",
      receita: recipe.nome,
      receitaId: recipe.id
    }));
  }

  function toggleFavorite(id) {
    const wasFavorite = isFavorite(id);
    const next = wasFavorite ? favorites().filter(item => item !== id) : favorites().concat(id);
    if (!persist("alimentacaoFavoritos", next, wasFavorite ? "Receita removida dos favoritos." : "Receita salva nos favoritos.")) return;
    doc.querySelectorAll("[data-fav-id]").forEach(button => {
      if (button.getAttribute("data-fav-id") !== id) return;
      button.setAttribute("aria-pressed", String(!wasFavorite));
      button.setAttribute("aria-label", !wasFavorite ? "Remover dos favoritos" : "Adicionar aos favoritos");
    });
  }

  function recipeCard(recipe, options) {
    const settings = options || {};
    const card = node("article", { className: "food-recipe-card", attrs: { "data-receita-card": recipe.id } });
    const photo = node("div", { className: "food-recipe-photo" });
    const image = node("img", { attrs: { src: imageSrc(recipe.imagem), alt: "Imagem ilustrativa da receita " + recipe.nome, loading: "lazy" } });
    image.addEventListener("error", () => image.classList.add("is-broken"));
    photo.appendChild(image);

    const fav = node("button", {
      className: "food-fav",
      attrs: {
        type: "button",
        "data-fav-id": recipe.id,
        "aria-pressed": String(isFavorite(recipe.id)),
        "aria-label": isFavorite(recipe.id) ? "Remover dos favoritos" : "Adicionar aos favoritos",
        title: "Favoritar receita"
      }
    });
    fav.innerHTML = ICONS.heart;
    photo.appendChild(fav);
    photo.appendChild(node("span", { className: "food-badge", text: recipe.categoria }));
    card.appendChild(photo);

    const info = node("div", { className: "food-recipe-info" });
    info.appendChild(node("h3", { text: recipe.nome }));
    info.appendChild(node("p", { text: recipe.descricao }));
    const meta = node("div", { className: "food-recipe-meta" });
    const time = node("span");
    time.appendChild(icon("clock"));
    time.appendChild(doc.createTextNode(recipe.tempoMin + " min"));
    meta.appendChild(time);
    const estimate = A.estimativa(recipe);
    const kcal = node("span");
    kcal.appendChild(icon("bolt"));
    kcal.appendChild(doc.createTextNode(estimate ? "≈ " + estimate.kcal + " kcal" : "sem estimativa"));
    meta.appendChild(kcal);
    info.appendChild(meta);
    card.appendChild(info);

    if (settings.match) {
      const match = node("p", { className: "food-match" });
      const details = settings.match;
      match.appendChild(doc.createTextNode("Você tem "));
      match.appendChild(node("b", { text: details.tem.length + "/" + details.total + " ingredientes" }));
      if (details.falta.length) {
        match.appendChild(doc.createTextNode(" · Falta: "));
        match.appendChild(node("em", { text: details.falta.join(", ") }));
      } else {
        match.appendChild(doc.createTextNode(" · Receita completa!"));
      }
      card.appendChild(match);
    }

    const open = node("button", {
      className: "food-recipe-open",
      attrs: { type: "button", "data-open-id": recipe.id },
      text: "Ver receita ›"
    });
    card.appendChild(open);
    return card;
  }

  function emptyState(title, message, action) {
    const box = node("div", { className: "food-empty" });
    box.appendChild(node("strong", { text: title }));
    box.appendChild(doc.createTextNode(message));
    if (action) {
      const button = node("button", {
        className: "food-button secondary",
        attrs: { type: "button", "data-food-cmd": action.cmd },
        text: action.label
      });
      if (action.value !== undefined) button.setAttribute("data-value", action.value);
      box.appendChild(button);
    }
    return box;
  }

  function estimateNote() {
    return node("p", {
      className: "food-hint",
      text: "Informação nutricional indisponível: as referências ainda não foram verificadas. Custos são indicativos para comparação, não preços de mercado."
    });
  }

  /* ------------------------------- Home --------------------------------- */

  function renderHome() {
    const list = byId("food-featured-list");
    if (!list) return;
    clear(list);
    A.destaques().forEach(recipe => list.appendChild(recipeCard(recipe)));

    const days = F.alimentacaoStore ? F.alimentacaoStore.DIAS : A.DIAS;
    const meals = F.alimentacaoStore ? F.alimentacaoStore.REFEICOES : A.REFEICOES;
    const active = days.reduce((sum, day) => {
      const slots = routine().dias && routine().dias[day] ? routine().dias[day] : {};
      return sum + meals.filter(meal => slots[meal]).length;
    }, 0);
    const summary = byId("food-routine-summary");
    if (summary) {
      summary.textContent = active
        ? (active === 1 ? "1 refeição organizada" : active + " refeições organizadas") + " nesta semana. Troque o que quiser a qualquer momento."
        : "Monte sua rotina de forma flexível e adapte conforme sua realidade.";
    }
  }

  /* ------------------------------ Painéis -------------------------------- */

  function resetScroll() {
    if (typeof F.scrollPageToTop === "function") F.scrollPageToTop();
    const main = byId("food-views");
    if (main && typeof main.scrollIntoView === "function") {
      try { main.scrollIntoView({ block: "start", behavior: "instant" }); } catch (error) { /* navegador antigo */ }
    }
    try { global.scrollTo(0, 0); } catch (error) { /* ambiente sem rolagem */ }
  }

  function panelShell(title) {
    const panel = byId("food-panel");
    byId("food-panel-title").textContent = title;
    byId("food-home").hidden = true;
    panel.hidden = false;
    const body = byId("food-panel-body");
    clear(body);
    return body;
  }

  function openPanel(action, options) {
    if (!TITLES[action] && action !== "detalhe") return;
    const recipe = action === "detalhe" ? A.receita(options && options.id) : null;
    if (action === "detalhe" && !recipe) return;
    currentPanel = action;
    const body = panelShell(action === "detalhe" ? recipe.nome : TITLES[action]);
    if (action === "buscar") body.appendChild(renderBusca());
    if (action === "receitas") body.appendChild(renderTodas());
    if (action === "despensa") body.appendChild(renderDespensa());
    if (action === "orcamento") body.appendChild(renderOrcamento());
    if (action === "substituicoes") body.appendChild(renderSubstituicoes());
    if (action === "rotina") body.appendChild(renderRotina(options));
    if (action === "dicas") body.appendChild(renderDicas());
    if (action === "detalhe") body.appendChild(renderDetalhe(recipe));
    resetScroll();
  }

  function goHome() {
    currentPanel = "";
    byId("food-panel").hidden = true;
    byId("food-home").hidden = false;
    renderHome();
    resetScroll();
  }

  function categoryChips(selected, cmd) {
    const box = node("div", { className: "food-chips" });
    ["todas"].concat(A.categorias).forEach(category => {
      const label = category === "todas" ? "Todas" : category;
      const button = node("button", {
        className: "food-chip" + (category === selected ? " is-active" : ""),
        attrs: { type: "button", "data-food-cmd": cmd, "data-value": category, "aria-pressed": String(category === selected) },
        text: label
      });
      box.appendChild(button);
    });
    return box;
  }

  function renderBusca() {
    const wrap = node("div");
    const card = node("div", { className: "food-card food-form" });
    const field = node("div", { className: "food-field" });
    field.appendChild(node("label", { attrs: { for: "food-search-input" }, text: "Nome, categoria ou ingrediente" }));
    const input = node("input", {
      attrs: {
        id: "food-search-input", type: "search", maxlength: 90, autocomplete: "off",
        placeholder: "Ex.: frango, econômica, ovo"
      }
    });
    field.appendChild(input);
    card.appendChild(field);
    card.appendChild(categoryChips("todas", "busca-categoria"));
    wrap.appendChild(card);

    const result = node("div", { attrs: { id: "food-search-results", "aria-live": "polite" } });
    wrap.appendChild(result);

    const update = () => {
      const active = byId("food-panel-body").querySelector("[data-food-cmd='busca-categoria'].is-active");
      const category = active ? active.getAttribute("data-value") : "todas";
      const found = A.buscar(input.value, category);
      clear(result);
      result.appendChild(node("p", { className: "food-results-count", text: found.length + " receita(s) encontrada(s)" }));
      if (!found.length) {
        result.appendChild(emptyState("Nenhuma receita encontrada", "Tente outro nome, categoria ou ingrediente.", { cmd: "busca-limpar", label: "Limpar busca" }));
        return;
      }
      const grid = node("div", { className: "food-grid" });
      found.forEach(recipe => grid.appendChild(recipeCard(recipe)));
      result.appendChild(grid);
    };
    input.addEventListener("input", update);
    byId("food-panel-body").setAttribute("data-search-category", "todas");
    update();
    return wrap;
  }

  function renderTodas() {
    const wrap = node("div");
    const toolbar = node("div", { className: "food-row" });
    const favToggle = node("button", {
      className: "food-chip" + (currentPanel === "favoritos" ? " is-active" : ""),
      attrs: { type: "button", "data-food-cmd": "favoritos", "aria-pressed": String(currentPanel === "favoritos") },
      text: "♥ Favoritos"
    });
    toolbar.appendChild(favToggle);
    toolbar.appendChild(node("span", { className: "food-hint", text: A.receitas.length + " receitas na biblioteca local" }));
    wrap.appendChild(toolbar);
    const result = node("div", { attrs: { id: "food-all-list" } });
    wrap.appendChild(result);
    renderLibraryList(result, false);
    return wrap;
  }

  function renderLibraryList(target, onlyFavorites) {
    clear(target);
    const found = onlyFavorites ? A.receitas.filter(recipe => isFavorite(recipe.id)) : A.receitas;
    target.appendChild(node("p", { className: "food-results-count", text: found.length + " receita(s)" }));
    if (!found.length) {
      target.appendChild(emptyState("Nenhum favorito ainda", "Toque no coração de uma receita para guardá-la aqui.", "favoritos"));
      return;
    }
    const grid = node("div", { className: "food-grid" });
    found.forEach(recipe => grid.appendChild(recipeCard(recipe)));
    target.appendChild(grid);
  }

  function renderDespensa() {
    const wrap = node("div");
    const card = node("div", { className: "food-card food-form" });
    const field = node("div", { className: "food-field" });
    field.appendChild(node("label", { attrs: { for: "food-pantry-input" }, text: "O que você tem em casa?" }));
    const input = node("textarea", {
      attrs: {
        id: "food-pantry-input", maxlength: 500,
        placeholder: "arroz, feijão, ovos, tomate, frango..."
      }
    });
    input.value = pantry().join(", ");
    field.appendChild(input);
    card.appendChild(field);
    card.appendChild(node("p", { className: "food-hint", text: "Separe os ingredientes por vírgula. Itens básicos como sal, azeite e alho são considerados disponíveis." }));
    const action = node("button", {
      className: "food-button", attrs: { type: "button", "data-food-cmd": "despensa-salvar" },
      text: "Buscar receitas compatíveis"
    });
    card.appendChild(action);
    wrap.appendChild(card);

    const saved = pantry();
    if (saved.length) {
      const chips = node("div", { className: "food-chips" });
      saved.forEach(item => {
        const chip = node("button", {
          className: "food-chip food-chip-tag",
          attrs: { type: "button", "data-food-cmd": "despensa-remover", "data-value": item, "aria-label": "Remover " + item },
          text: item + " ×"
        });
        chips.appendChild(chip);
      });
      wrap.appendChild(chips);
    }

    const result = node("div", { attrs: { id: "food-despensa-resultado" } });
    wrap.appendChild(result);
    renderPantryResults(result, saved);
    return wrap;
  }

  function renderPantryResults(target, items) {
    clear(target);
    if (!items.length) {
      target.appendChild(emptyState("Sua despensa está vazia", "Informe os ingredientes disponíveis para comparar com as receitas da biblioteca.", null));
      return;
    }
    const ranked = A.receitas.map(recipe => ({ recipe, match: A.compatibilidade(recipe, items) }))
      .filter(item => item.match.correspondencias > 0)
      .sort((a, b) => b.match.proporcao - a.match.proporcao ||
        a.recipe.custoPorPorcao - b.recipe.custoPorPorcao ||
        a.recipe.nome.localeCompare(b.recipe.nome, "pt-BR"));
    if (!ranked.length) {
      target.appendChild(emptyState(
        "Nenhum ingrediente corresponde à biblioteca",
        "Confira a escrita ou informe ingredientes usados nas receitas locais.",
        null
      ));
      return;
    }
    target.appendChild(node("p", {
      className: "food-results-count",
      text: ranked.length + " receita(s) comparadas com seus ingredientes"
    }));
    const grid = node("div", { className: "food-grid" });
    ranked.forEach(item => grid.appendChild(recipeCard(item.recipe, { match: item.match })));
    target.appendChild(grid);
  }

  function renderOrcamento() {
    const wrap = node("div");
    const card = node("div", { className: "food-card food-form" });
    const field = node("div", { className: "food-field" });
    field.appendChild(node("label", { attrs: { for: "food-orcamento-valor" }, text: "Valor disponível (R$)" }));
    const input = node("input", {
      attrs: {
        id: "food-orcamento-valor", type: "number", min: "0", max: "10000", step: "0.5",
        inputmode: "decimal", placeholder: "Ex.: 40"
      }
    });
    input.value = prefs().orcamento || "";
    field.appendChild(input);
    card.appendChild(field);

    const periodField = node("div", { className: "food-field" });
    periodField.appendChild(node("label", { attrs: { for: "food-orcamento-periodo" }, text: "Período" }));
    const select = node("select", { attrs: { id: "food-orcamento-periodo" } });
    [["porcao", "Por porção"], ["semana", "Por semana (14 refeições)"]].forEach(([value, label]) => {
      const option = node("option", { attrs: { value }, text: label });
      if (prefs().periodo === value) option.selected = true;
      select.appendChild(option);
    });
    periodField.appendChild(select);
    card.appendChild(periodField);
    card.appendChild(node("button", {
      className: "food-button", attrs: { type: "button", "data-food-cmd": "orcamento-calcular" },
      text: "Ver sugestões"
    }));
    card.appendChild(estimateNote());
    wrap.appendChild(card);

    const result = node("div", { attrs: { id: "food-orcamento-resultado" } });
    wrap.appendChild(result);
    if (prefs().orcamento > 0) {
      renderBudgetResult(result, A.plano(prefs().orcamento, prefs().periodo));
    } else {
      result.appendChild(emptyState("Defina um valor para começar", "O planejamento usa os custos indicativos por porção da biblioteca local.", null));
    }
    return wrap;
  }

  function renderBudgetResult(target, plan) {
    clear(target);
    if (!plan.valido) {
      target.appendChild(emptyState("Informe um valor maior que zero", "Assim é possível comparar receitas com o seu orçamento.", null));
      return;
    }
    const weekly = plan.periodo === "semana";
    const summary = node("div", { className: "food-card" });
    summary.appendChild(node("h3", { className: "food-card-title", text: weekly ? "Plano sugerido para a semana" : "Receitas dentro do valor" }));
    const total = node("div", { className: "food-budget-total" });
    total.appendChild(node("span", { text: "Custo estimado · " + (weekly ? "14 refeições" : "1 porção") }));
    total.appendChild(node("strong", { text: A.moeda(plan.total) }));
    summary.appendChild(total);
    summary.appendChild(node("p", {
      className: plan.cabe ? "food-hint food-budget-ok" : "food-hint food-budget-over",
      text: plan.cabe
        ? "Cabe no valor informado: sobra aproximadamente " + A.moeda(Math.max(0, plan.orcamento - plan.total)) + "."
        : "Acima do valor informado. Veja as opções mais baratas ou aumente o orçamento."
    }));
    if (weekly) {
      plan.itens.forEach(item => {
        const row = node("div", { className: "food-plan-row" });
        row.appendChild(node("span", {
          text: (A.DIA_NOMES[item.dia] || "") + " · " + (A.REFEICAO_NOMES[item.refeicao] || "") + " — " + item.receita.nome
        }));
        row.appendChild(node("span", { text: A.moeda(item.receita.custoPorPorcao) }));
        summary.appendChild(row);
      });
      summary.appendChild(node("button", {
        className: "food-button small",
        attrs: { type: "button", "data-food-cmd": "orcamento-aplicar" },
        text: "Aplicar plano à rotina"
      }));
    } else if (plan.sugestoes.length) {
      const grid = node("div", { className: "food-grid" });
      plan.sugestoes.forEach(recipe => grid.appendChild(recipeCard(recipe)));
      summary.appendChild(grid);
    } else {
      summary.appendChild(node("p", {
        className: "food-hint",
        text: "Nenhuma receita da biblioteca cabe nesse valor por porção. As mais baratas estão abaixo."
      }));
    }
    target.appendChild(summary);

    const cheap = node("div", { className: "food-card" });
    cheap.appendChild(node("h3", { className: "food-card-title", text: "Menores custos por porção" }));
    plan.maisBaratas.forEach(recipe => {
      const row = node("div", { className: "food-plan-row" });
      row.appendChild(node("span", { text: recipe.nome }));
      row.appendChild(node("span", { text: A.moeda(recipe.custoPorPorcao) }));
      cheap.appendChild(row);
    });
    target.appendChild(cheap);
  }

  function renderSubstituicoes() {
    const wrap = node("div");
    const card = node("div", { className: "food-card food-form" });
    const recipeField = node("div", { className: "food-field" });
    recipeField.appendChild(node("label", { attrs: { for: "food-sub-receita" }, text: "Receita (opcional)" }));
    const recipeSelect = node("select", { attrs: { id: "food-sub-receita" } });
    recipeSelect.appendChild(node("option", { attrs: { value: "" }, text: "Todas as receitas" }));
    A.receitas.forEach(recipe => recipeSelect.appendChild(node("option", { attrs: { value: recipe.id }, text: recipe.nome })));
    recipeField.appendChild(recipeSelect);
    card.appendChild(recipeField);

    const ingredientField = node("div", { className: "food-field" });
    ingredientField.appendChild(node("label", { attrs: { for: "food-sub-ingrediente" }, text: "Ingrediente" }));
    const ingredientSelect = node("select", { attrs: { id: "food-sub-ingrediente" } });
    A.ingredientesUsados().forEach(name => ingredientSelect.appendChild(node("option", { attrs: { value: name }, text: name })));
    ingredientField.appendChild(ingredientSelect);
    card.appendChild(ingredientField);
    card.appendChild(node("p", { className: "food-hint", text: "As trocas consideram o papel do ingrediente na receita, disponibilidade e acessibilidade." }));
    wrap.appendChild(card);

    const result = node("div", { attrs: { id: "food-sub-resultado" } });
    wrap.appendChild(result);

    const refreshIngredientOptions = () => {
      const recipe = A.receita(recipeSelect.value);
      if (!recipe) return;
      const selected = ingredientSelect.value;
      clear(ingredientSelect);
      recipe.ingredientes.forEach(item => {
        ingredientSelect.appendChild(node("option", { attrs: { value: item.nome }, text: item.nome }));
      });
      if (recipe.ingredientes.some(item => A.sameIngredient(item.nome, selected))) {
        ingredientSelect.value = recipe.ingredientes.find(item => A.sameIngredient(item.nome, selected)).nome;
      }
    };

    const update = () => {
      const recipe = A.receita(recipeSelect.value);
      const ingredient = ingredientSelect.value;
      clear(result);
      if (!ingredient) {
        result.appendChild(node("p", { className: "food-hint", text: "Selecione um ingrediente para ver alternativas." }));
        return;
      }
      const options = substitutionsForRecipe(recipe, ingredient);
      const block = node("div", { className: "food-card" });
      block.appendChild(node("h3", { className: "food-card-title", text: ingredient }));
      if (!options.length) {
        block.appendChild(node("p", { text: "Não há uma substituição cadastrada para este ingrediente nesta receita." }));
        result.appendChild(block);
        return;
      }
      options.forEach(item => {
        const sub = node("div", { className: "food-subitem" });
        sub.appendChild(node("strong", { text: item.alternativa }));
        sub.appendChild(node("p", { text: item.motivo }));
        const have = pantry().some(value => A.sameIngredient(value, item.alternativa));
        sub.appendChild(node("small", {
          text: (have ? "✓ Você tem em casa" : "Conferir disponibilidade") + " · " + item.receita
        }));
        block.appendChild(sub);
      });
      result.appendChild(block);
    };
    recipeSelect.addEventListener("change", () => {
      refreshIngredientOptions();
      update();
    });
    ingredientSelect.addEventListener("change", update);
    update();
    return wrap;
  }

  function routineSlotsCount() {
    const days = F.alimentacaoStore.DIAS;
    const meals = F.alimentacaoStore.REFEICOES;
    return days.reduce((sum, day) => {
      const slots = routine().dias && routine().dias[day] ? routine().dias[day] : {};
      return sum + meals.filter(meal => slots[meal]).length;
    }, 0);
  }

  function renderRotina() {
    const wrap = node("div");
    const intro = node("div", { className: "food-card" });
    intro.appendChild(node("p", {
      className: "food-card-title",
      attrs: { id: "food-routine-status" },
      text: routineSlotsCount() + " refeição(ões) organizada(s) nesta semana"
    }));
    intro.appendChild(node("p", { text: "Escolha receitas para cada dia. Trocar uma opção não apaga as outras, e suas escolhas ficam salvas nesta conta." }));
    const actions = node("div", { className: "food-row" });
    actions.appendChild(node("button", {
      className: "food-button small", attrs: { type: "button", "data-food-cmd": "rotina-sugerir" },
      text: "Preencher com sugestões"
    }));
    actions.appendChild(node("button", {
      className: "food-button ghost small", attrs: { type: "button", "data-food-cmd": "rotina-limpar" },
      text: "Limpar rotina"
    }));
    intro.appendChild(actions);
    wrap.appendChild(intro);

    const grid = node("div", { className: "food-routine-grid" });
    F.alimentacaoStore.DIAS.forEach(day => {
      const card = node("div", { className: "food-routine-day", attrs: { "data-dia": day } });
      card.appendChild(node("h3", { text: A.DIA_NOMES[day] }));
      const meals = node("div", { className: "food-routine-meals" });
      F.alimentacaoStore.REFEICOES.forEach(meal => {
        const field = node("div", { className: "food-field" });
        field.appendChild(node("label", {
          attrs: { for: "food-rotina-" + day + "-" + meal }, text: A.REFEICAO_NOMES[meal]
        }));
        const select = node("select", {
          attrs: { id: "food-rotina-" + day + "-" + meal, "data-dia": day, "data-refeicao": meal }
        });
        select.appendChild(node("option", { attrs: { value: "" }, text: "Sem receita" }));
        A.receitas.forEach(recipe => {
          const option = node("option", { attrs: { value: recipe.id }, text: recipe.nome });
          if ((routine().dias[day] || {})[meal] === recipe.id) option.selected = true;
          select.appendChild(option);
        });
        field.appendChild(select);
        meals.appendChild(field);
      });
      card.appendChild(meals);
      grid.appendChild(card);
    });
    wrap.appendChild(grid);
    return wrap;
  }

  function renderDicas() {
    const wrap = node("div");
    A.dicas.forEach(tip => {
      const item = node("article", { className: "food-card food-tip-item" });
      item.appendChild(node("h3", { text: tip.titulo }));
      item.appendChild(node("p", { text: tip.texto }));
      item.appendChild(node("button", {
        className: "food-link", attrs: { type: "button", "data-food-cmd": "dica-acao", "data-value": tip.acao },
        text: tip.rotulo + " ›"
      }));
      wrap.appendChild(item);
    });
    return wrap;
  }

  function renderDetalhe(recipe) {
    const wrap = node("div");
    const hero = node("div", { className: "food-detail-hero" });
    const image = node("img", { attrs: { src: imageSrc(recipe.imagem), alt: "Imagem ilustrativa da receita " + recipe.nome } });
    image.addEventListener("error", () => image.classList.add("is-broken"));
    hero.appendChild(image);
    hero.appendChild(node("span", { className: "food-badge", text: recipe.categoria }));
    wrap.appendChild(hero);

    const body = node("div", { className: "food-detail-body" });
    body.appendChild(node("h3", { text: recipe.nome }));
    body.appendChild(node("p", { text: recipe.descricao }));

    const stats = node("div", { className: "food-stats" });
    const estimate = A.estimativa(recipe);
    [
      [recipe.tempoMin + " min", "preparo"],
      [recipe.porcoes + "", "porções"],
      [estimate ? "≈ " + estimate.kcal : "—", "kcal / porção"],
      [estimate ? "≈ " + estimate.proteina + " g" : "—", "proteína / porção"]
    ].forEach(([value, label]) => {
      const stat = node("div", { className: "food-stat" });
      stat.appendChild(node("strong", { text: value }));
      stat.appendChild(node("span", { text: label }));
      stats.appendChild(stat);
    });
    body.appendChild(stats);
    body.appendChild(node("p", {
      className: "food-hint",
      text: "Custo indicativo: " + A.moeda(recipe.custoPorPorcao) + " por porção. " +
        "Informação nutricional indisponível até que referências confiáveis sejam verificadas."
    }));
    body.appendChild(estimateNote());

    const actions = node("div", { className: "food-row" });
    actions.appendChild(node("button", {
      className: "food-fav", attrs: {
        type: "button", "data-fav-id": recipe.id,
        "aria-pressed": String(isFavorite(recipe.id)),
        "aria-label": isFavorite(recipe.id) ? "Remover dos favoritos" : "Adicionar aos favoritos",
        title: "Favoritar receita"
      }
    }));
    actions.lastChild.innerHTML = ICONS.heart;
    actions.appendChild(node("button", {
      className: "food-button ghost small",
      attrs: { type: "button", "data-food-cmd": "voltar-receitas" },
      text: "Ver todas as receitas"
    }));
    body.appendChild(actions);

    body.appendChild(node("h4", { className: "food-card-title", text: "Ingredientes" }));
    const ingredients = node("ul", { className: "food-list" });
    recipe.ingredientes.forEach(item => ingredients.appendChild(node("li", {
      text: item.rotulo + " de " + item.nome
    })));
    body.appendChild(ingredients);

    body.appendChild(node("h4", { className: "food-card-title", text: "Modo de preparo" }));
    const steps = node("ol", { className: "food-steps" });
    recipe.preparo.forEach(step => steps.appendChild(node("li", { text: step })));
    body.appendChild(steps);

    body.appendChild(node("h4", { className: "food-card-title", text: "Substituições possíveis" }));
    recipe.ingredientes.forEach(item => {
      const options = substitutionsForRecipe(recipe, item.nome).slice(0, 2);
      if (!options.length) return;
      const block = node("div", { className: "food-subitem" });
      block.appendChild(node("strong", { text: item.nome }));
      options.forEach(option => block.appendChild(node("p", {
        text: "→ " + option.alternativa + " — " + option.motivo
      })));
      body.appendChild(block);
    });

    const addCard = node("div", { className: "food-card food-form" });
    addCard.appendChild(node("label", { className: "food-field-label", attrs: { for: "food-detalhe-slot" }, text: "Adicionar à rotina" }));
    const slot = node("select", { attrs: { id: "food-detalhe-slot" } });
    F.alimentacaoStore.DIAS.forEach(day => F.alimentacaoStore.REFEICOES.forEach(meal => {
      slot.appendChild(node("option", {
        attrs: { value: day + ":" + meal },
        text: A.DIA_NOMES[day] + " · " + A.REFEICAO_NOMES[meal]
      }));
    }));
    addCard.appendChild(slot);
    addCard.appendChild(node("button", {
      className: "food-button", attrs: { type: "button", "data-food-cmd": "detalhe-adicionar", "data-value": recipe.id },
      text: "Adicionar à rotina"
    }));
    body.appendChild(addCard);
    wrap.appendChild(body);
    return wrap;
  }

  /* ------------------------------- Ações -------------------------------- */

  function setDayMeal(day, meal, id) {
    const next = F.alimentacaoStore.normalizeRoutine(routine());
    if (!next.dias[day]) return;
    next.dias[day][meal] = id;
    persist("alimentacaoRotina", next);
    const status = byId("food-routine-status");
    if (status) status.textContent = routineSlotsCount() + " refeição(ões) organizada(s) nesta semana";
  }

  async function applyBudgetPlan() {
    const plan = A.plano(prefs().orcamento, prefs().periodo);
    if (!plan.valido || plan.periodo !== "semana") return;

    const previous = F.alimentacaoStore.normalizeRoutine(routine());
    const overwritten = plan.itens.filter(item => previous.dias[item.dia][item.refeicao]).length;
    if (overwritten) {
      const confirmation = await F.showModal({
        title: "Substituir refeições da rotina?",
        message: "O plano vai substituir " + overwritten + " horário(s) de almoço/jantar já preenchido(s). Cafés da manhã e os demais horários fora do plano serão preservados.",
        actions: [
          { id: "replace", label: "Aplicar e substituir", className: "danger-button" },
          { id: "cancel", label: "Manter rotina", className: "secondary-button" }
        ]
      });
      if (confirmation.action !== "replace") return;
    }

    const next = F.alimentacaoStore.normalizeRoutine(previous);
    plan.itens.forEach(item => {
      if (!next.dias[item.dia] || !F.alimentacaoStore.REFEICOES.includes(item.refeicao)) return;
      next.dias[item.dia][item.refeicao] = item.receita.id;
    });
    if (!persist("alimentacaoRotina", next)) return;
    renderHome();

    if (overwritten) {
      const result = await F.showModal({
        title: "Plano aplicado",
        message: "As refeições anteriores foram guardadas nesta tela. Você pode restaurá-las agora.",
        actions: [
          { id: "undo", label: "Desfazer aplicação", className: "secondary-button" },
          { id: "close", label: "Concluir", className: "primary-button" }
        ]
      });
      if (result.action === "undo") {
        if (persist("alimentacaoRotina", previous)) {
          renderHome();
          F.showToast("Rotina anterior restaurada.");
        }
      }
    } else {
      F.showToast("Plano semanal aplicado. Os horários fora do plano foram preservados.");
    }
  }

  function handleCommand(button) {
    const cmd = button.getAttribute("data-food-cmd");
    const value = button.getAttribute("data-value") || "";

    if (cmd === "busca-categoria") {
      const body = byId("food-panel-body");
      body.setAttribute("data-search-category", value);
      body.querySelectorAll("[data-food-cmd='busca-categoria']").forEach(chip => {
        const active = chip.getAttribute("data-value") === value;
        chip.classList.toggle("is-active", active);
        chip.setAttribute("aria-pressed", String(active));
      });
      const input = byId("food-search-input");
      if (input) input.dispatchEvent(new global.Event("input", { bubbles: true }));
      return;
    }
    if (cmd === "busca-limpar") {
      const input = byId("food-search-input");
      if (input) { input.value = ""; input.dispatchEvent(new global.Event("input", { bubbles: true })); }
      return;
    }
    if (cmd === "favoritos" || cmd === "favoritos-ver") {
      currentPanel = "favoritos";
      byId("food-panel-title").textContent = "Receitas favoritas";
      const target = byId("food-panel-body");
      clear(target);
      target.appendChild(renderTodas());
      renderLibraryList(byId("food-all-list"), true);
      return;
    }
    if (cmd === "despensa-salvar") {
      const input = byId("food-pantry-input");
      const items = F.alimentacaoStore.normalizeList(
        String(input ? input.value : "").split(/[\n,;]+/), 120
      );
      if (!persist("alimentacaoDespensa", items, "Ingredientes salvos nesta conta.")) return;
      openPanel("despensa");
      return;
    }
    if (cmd === "despensa-remover") {
      const items = pantry().filter(item => item !== value);
      persist("alimentacaoDespensa", items);
      openPanel("despensa");
      return;
    }
    if (cmd === "orcamento-calcular") {
      const amount = Number(byId("food-orcamento-valor").value);
      const period = byId("food-orcamento-periodo").value;
      if (!Number.isFinite(amount) || amount < 0) {
        F.showToast("Informe um valor válido.", "error");
        return;
      }
      persist("alimentacaoPreferencias", F.alimentacaoStore.normalizePreferences({ orcamento: amount, periodo: period }));
      renderBudgetResult(byId("food-orcamento-resultado"), A.plano(amount, period));
      return;
    }
    if (cmd === "orcamento-aplicar") {
      applyBudgetPlan();
      return;
    }
    if (cmd === "rotina-sugerir") {
      const next = F.alimentacaoStore.normalizeRoutine(routine());
      const cheapest = A.receitas.slice().sort((a, b) => a.custoPorPorcao - b.custoPorPorcao);
      F.alimentacaoStore.DIAS.forEach((day, dayIndex) => {
        F.alimentacaoStore.REFEICOES.forEach((meal, mealIndex) => {
          next.dias[day][meal] = cheapest[(dayIndex * F.alimentacaoStore.REFEICOES.length + mealIndex) % cheapest.length].id;
        });
      });
      persist("alimentacaoRotina", next, "Rotina preenchida com opções econômicas.");
      openPanel("rotina");
      return;
    }
    if (cmd === "rotina-limpar") {
      persist("alimentacaoRotina", F.alimentacaoStore.emptyRoutine(), "Rotina limpa.");
      openPanel("rotina");
      return;
    }
    if (cmd === "dica-acao") {
      if (TITLES[value]) openPanel(value);
      return;
    }
    if (cmd === "voltar-receitas") { openPanel("receitas"); return; }
    if (cmd === "detalhe-adicionar") {
      const slot = byId("food-detalhe-slot");
      if (!slot || !A.receita(value)) return;
      const parts = slot.value.split(":");
      setDayMeal(parts[0], parts[1], value);
      F.showToast("Receita adicionada à rotina.");
    }
  }

  /* ------------------------------ Bootstrap ------------------------------ */

  F.pages.alimentacao = function initAlimentacao() {
    if (mounted) return;
    A = F.alimentos;
    const error = byId("food-error");
    if (!A || !F.alimentacaoStore) {
      if (error) error.hidden = false;
      return;
    }
    try {
      mounted = true;
      document.querySelectorAll("[data-food-action]").forEach(button => {
        button.addEventListener("click", () => openPanel(button.getAttribute("data-food-action")));
      });
      byId("food-back").addEventListener("click", goHome);
      byId("food-retry").addEventListener("click", () => global.location.reload());

      byId("food-views").addEventListener("click", event => {
        const fav = event.target.closest("[data-fav-id]");
        if (fav) {
          event.stopPropagation();
          toggleFavorite(fav.getAttribute("data-fav-id"));
          return;
        }
        const open = event.target.closest("[data-open-id]");
        if (open) { openPanel("detalhe", { id: open.getAttribute("data-open-id") }); return; }
        const command = event.target.closest("[data-food-cmd]");
        if (command) { handleCommand(command); return; }
        const card = event.target.closest("[data-receita-card]");
        if (card) openPanel("detalhe", { id: card.getAttribute("data-receita-card") });
      });

      byId("food-views").addEventListener("change", event => {
        const target = event.target;
        if (target.matches("select[data-dia][data-refeicao]")) {
          setDayMeal(target.getAttribute("data-dia"), target.getAttribute("data-refeicao"), target.value);
        }
      });

      renderHome();
      if (error) error.hidden = true;
    } catch (failure) {
      mounted = false;
      console.error("Falha ao iniciar Alimentação:", failure);
      if (error) error.hidden = false;
    }
  };
})(window);
