/* FORJA — Alimentação: tela, biblioteca local e integração com o casco do app. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { boot, wait, repoRoot } from "./helpers/harness.mjs";

const PAGE = "alimentacao/index.html";
const KEYS = {
  favoritos: "forja-alimentacao-favoritos-v1",
  despensa: "forja-alimentacao-despensa-v1",
  rotina: "forja-alimentacao-rotina-v1",
  preferencias: "forja-alimentacao-preferencias-v1"
};

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log("✅ " + name);
  } catch (error) {
    failed += 1;
    console.log("❌ " + name);
    console.log(String(error && error.stack ? error.stack : error).split("\n").slice(0, 10).join("\n   "));
  }
}

async function food(seed = {}) {
  const app = await boot(seed, PAGE);
  await wait(30);
  assert.deepEqual(app.errors, [], "erros no console da Alimentação");
  return app;
}

function open(app, action) {
  app.click(`[data-food-action="${action}"]`);
  assert.equal(app.$("#food-home").hidden, true, "painel não abriu");
  assert.equal(app.$("#food-panel").hidden, false);
}

function back(app) {
  app.click("#food-back");
  assert.equal(app.$("#food-home").hidden, false);
  assert.equal(app.$("#food-panel").hidden, true);
}

/* ------------------------------------------------------------------ */

await test("A1. A tela abre com a identidade FORJA, banner, atalhos e barra de cinco destinos", async () => {
  const app = await food();
  assert.equal(app.d.body.dataset.page, "alimentacao");
  assert.match(app.text("#food-banner-title"), /ALIMENTAÇÃO\s*TAMBÉM É\s*DISCIPLINA/);
  assert.match(app.text(".food-banner-content p"), /simples, real e acessível/i);
  assert.equal(app.$$(".food-shortcuts button").length, 4);
  assert.deepEqual(app.$$(".food-shortcuts button span").map(node => node.textContent), [
    "Buscar receitas", "Com meus ingredientes", "Por orçamento", "Substituições inteligentes"
  ]);
  assert.match(app.text("#food-routine-title"), /Minha rotina alimentar/);
  assert.match(app.text(".food-tip-eyebrow"), /DICA DA FORJA/);
  assert.equal(app.$$(".food-shortcuts button[data-food-action]").length, 4);

  const labels = app.$$(".bottom-nav-label").map(node => node.textContent.trim());
  assert.deepEqual(labels, ["Início", "Treino", "Alimentação", "Metas", "Perfil"]);
  assert.equal(app.$('.bottom-nav-link[aria-current="page"]').dataset.nav, "alimentacao");
  assert.match(app.$(".food-brand").getAttribute("href"), /index\.html$/);
  assert.ok(app.$('a.food-avatar[href="../configuracoes/index.html"]'), "acesso ao Perfil ausente");
  assert.deepEqual(Object.keys(app.data(KEYS.favoritos, null) || {}).length, 0);
  app.close();
});

await test("A2. Explorar continua na Início e todas as abas inferiores resolvem", async () => {
  const app = await boot({}, "index.html");
  await wait(20);
  const shortcut = app.$('.home-shortcuts a[data-nav="explorar"]');
  assert.ok(shortcut, "atalho Explorar ausente na Início");
  assert.equal(new URL(shortcut.href, app.w.location.href).pathname, "/forja/treino/biblioteca.html");
  assert.ok(app.$('#home-explore a[href="explorar/index.html"]'), "hub Explorar removido da Início");

  for (const anchor of app.$$(".bottom-nav-link")) {
    const target = new URL(anchor.getAttribute("href"), app.w.location.href);
    const file = path.join(repoRoot, target.pathname.replace(/^\/forja\//, "").split("#")[0]);
    assert.ok(fs.existsSync(file), "destino quebrado: " + anchor.getAttribute("href"));
  }
  const foodNav = app.$('.bottom-nav-link[data-nav="alimentacao"]');
  assert.equal(new URL(foodNav.getAttribute("href"), app.w.location.href).pathname, "/forja/alimentacao/index.html");
  app.close();

  const hub = await boot({}, "explorar/index.html");
  assert.equal(hub.d.body.dataset.page, "explorar", "hub Explorar deixou de existir");
  hub.close();
});

await test("A3. Busca por nome e por categoria filtra a biblioteca local", async () => {
  const app = await food();
  open(app, "buscar");
  const input = app.$("#food-search-input");
  input.value = "atum";
  input.dispatchEvent(new app.w.Event("input", { bubbles: true }));
  assert.match(app.text("#food-search-results"), /Macarrão proteico de atum/);
  assert.match(app.text("#food-search-results"), /Salada de atum com batata/);
  assert.doesNotMatch(app.text("#food-search-results"), /Frango com arroz e brócolis/);

  input.value = "";
  input.dispatchEvent(new app.w.Event("input", { bubbles: true }));
  app.click('[data-food-cmd="busca-categoria"][data-value="Econômica"]');
  assert.match(app.text("#food-search-results"), /Feijão, arroz e ovo/);
  assert.doesNotMatch(app.text("#food-search-results"), /Macarrão proteico de atum/);

  input.value = "xyz-inexistente";
  input.dispatchEvent(new app.w.Event("input", { bubbles: true }));
  assert.match(app.text("#food-search-results"), /Nenhuma receita encontrada/);
  app.click('[data-food-cmd="busca-limpar"]');
  assert.match(app.text("#food-search-results"), /receita\(s\) encontrada\(s\)/);
  back(app);
  app.close();
});

await test("A4. Com meus ingredientes prioriza receitas compatíveis e mostra o que falta", async () => {
  const app = await food();
  open(app, "despensa");
  const input = app.$("#food-pantry-input");
  input.value = "peito de frango, arroz, brócolis";
  app.click('[data-food-cmd="despensa-salvar"]');
  await wait(20);

  assert.deepEqual(app.data(KEYS.despensa).slice(0, 3), ["peito de frango", "arroz", "brócolis"]);
  assert.match(app.text("#food-despensa-resultado"), /Você tem/);
  assert.match(app.text("#food-despensa-resultado"), /Frango com arroz e brócolis/);
  const first = app.$("#food-despensa-resultado .food-recipe-card");
  assert.equal(first.getAttribute("data-receita-card"), "frango-arroz-brocolis", "a receita compatível deve vir primeiro");
  assert.match(first.textContent, /Receita completa/);

  app.click('[data-food-cmd="despensa-remover"][data-value="brócolis"]');
  await wait(20);
  assert.equal(app.data(KEYS.despensa).includes("brócolis"), false);
  assert.match(app.text("#food-despensa-resultado"), /Falta: brócolis/);

  app.$("#food-pantry-input").value = "ingrediente-que-nao-existe";
  app.click('[data-food-cmd="despensa-salvar"]');
  await wait(20);
  assert.match(app.text("#food-despensa-resultado"), /Nenhum ingrediente corresponde/);
  assert.equal(app.$$("#food-despensa-resultado .food-recipe-card").length, 0);
  back(app);
  app.close();
});

await test("A5. Orçamento calcula estimativas, avisa quando não cabe e aplica plano à rotina", async () => {
  const app = await food();
  open(app, "orcamento");
  app.$("#food-orcamento-valor").value = "6";
  app.click('[data-food-cmd="orcamento-calcular"]');
  await wait(20);
  assert.match(app.text("#food-orcamento-resultado"), /Custo estimado/);
  assert.match(app.text("#food-orcamento-resultado"), /Cabe no valor informado/);
  assert.match(app.text("#food-orcamento-resultado"), /Feijão, arroz e ovo/);

  app.$("#food-orcamento-valor").value = "1";
  app.click('[data-food-cmd="orcamento-calcular"]');
  assert.match(app.text("#food-orcamento-resultado"), /Acima do valor informado/);
  assert.match(app.text("#food-orcamento-resultado"), /Menores custos por porção/);

  app.$("#food-orcamento-valor").value = "80";
  app.$("#food-orcamento-periodo").value = "semana";
  app.click('[data-food-cmd="orcamento-calcular"]');
  assert.equal(app.$$("#food-orcamento-resultado .food-plan-row").length >= 14, true);
  app.click('[data-food-cmd="orcamento-aplicar"]');
  await wait(20);
  const routine = app.data(KEYS.rotina);
  const slots = Object.values(routine.dias).flatMap(day => Object.values(day));
  assert.equal(slots.filter(Boolean).length, 14, "o plano semanal cobre almoço e jantar de 7 dias");
  assert.match(app.text("#food-routine-summary"), /14 refeições organizadas/);
  assert.equal(app.data(KEYS.preferencias).orcamento, 80);
  back(app);
  app.close();
});

await test("A5b. Aplicar plano semanal mapeia almoço/jantar, confirma sobrescrita e permite desfazer", async () => {
  const days = ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"];
  const meals = ["cafe", "almoco", "jantar"];
  const makeRoutine = fill => {
    const value = { version: 1, dias: {} };
    days.forEach((day, dayIndex) => {
      value.dias[day] = {};
      meals.forEach((meal, mealIndex) => {
        const selected = fill === "full" ||
          (fill === "partial" && ((day === "segunda" && meal === "cafe") ||
            (day === "segunda" && meal === "almoco") ||
            (day === "quinta" && meal === "jantar")));
        value.dias[day][meal] = selected
          ? ["omelete-completa", "frango-arroz-brocolis", "salada-grao-de-bico"][(dayIndex + mealIndex) % 3]
          : "";
      });
    });
    return value;
  };
  const setup = async seeded => {
    const app = await food(seeded ? { [KEYS.rotina]: seeded } : {});
    open(app, "orcamento");
    app.$("#food-orcamento-valor").value = "80";
    app.$("#food-orcamento-periodo").value = "semana";
    app.click('[data-food-cmd="orcamento-calcular"]');
    return app;
  };
  const assertPlanMapping = app => {
    const plan = app.F.alimentos.plano(80, "semana");
    const routine = app.data(KEYS.rotina);
    assert.equal(plan.itens.length, 14);
    plan.itens.forEach(item => {
      assert.equal(item.refeicao === "almoco" || item.refeicao === "jantar", true);
      assert.equal(routine.dias[item.dia][item.refeicao], item.receita.id,
        item.dia + " " + item.refeicao + " não corresponde ao plano exibido");
    });
  };

  const empty = await setup(null);
  empty.click('[data-food-cmd="orcamento-aplicar"]');
  await wait(25);
  assert.equal(empty.$(".modal-backdrop"), null, "rotina vazia não deve pedir confirmação de sobrescrita");
  assertPlanMapping(empty);
  assert.equal(days.reduce((sum, day) => sum + Boolean(empty.data(KEYS.rotina).dias[day].cafe), 0), 0);
  empty.close();

  const partialBefore = makeRoutine("partial");
  const partial = await setup(partialBefore);
  partial.click('[data-food-cmd="orcamento-aplicar"]');
  assert.match(partial.text(".modal-card"), /substituir 2 horário\(s\)/);
  partial.click('[data-modal-action="cancel"]');
  await wait(20);
  assert.deepEqual(partial.data(KEYS.rotina), partialBefore, "cancelar alterou a rotina parcialmente preenchida");

  partial.click('[data-food-cmd="orcamento-aplicar"]');
  partial.click('[data-modal-action="replace"]');
  await wait(20);
  assertPlanMapping(partial);
  assert.deepEqual(days.map(day => partial.data(KEYS.rotina).dias[day].cafe),
    days.map(day => partialBefore.dias[day].cafe), "o café da manhã deve ser preservado");
  assert.ok(partial.$(".modal-backdrop"), "opção de desfazer não foi apresentada após sobrescrita");
  partial.click('[data-modal-action="undo"]');
  await wait(20);
  assert.deepEqual(partial.data(KEYS.rotina), partialBefore, "desfazer não restaurou a rotina anterior");
  partial.close();

  const fullBefore = makeRoutine("full");
  const full = await setup(fullBefore);
  full.click('[data-food-cmd="orcamento-aplicar"]');
  assert.match(full.text(".modal-card"), /substituir 14 horário\(s\)/);
  full.click('[data-modal-action="replace"]');
  await wait(20);
  assertPlanMapping(full);
  assert.deepEqual(days.map(day => full.data(KEYS.rotina).dias[day].cafe),
    days.map(day => fullBefore.dias[day].cafe), "os sete cafés da manhã foram alterados");
  full.click('[data-modal-action="undo"]');
  await wait(20);
  assert.deepEqual(full.data(KEYS.rotina), fullBefore, "desfazer não restaurou a rotina totalmente preenchida");
  full.close();
});

await test("A6. Substituições inteligentes respeitam receita, ingrediente e despensa", async () => {
  const app = await food({ [KEYS.despensa]: ["ovo", "grão-de-bico"] });
  open(app, "substituicoes");
  const ingredient = app.$("#food-sub-ingrediente");
  ingredient.value = "peito de frango";
  ingredient.dispatchEvent(new app.w.Event("change", { bubbles: true }));
  assert.match(app.text("#food-sub-resultado"), /grão-de-bico/);
  assert.match(app.text("#food-sub-resultado"), /Conferir disponibilidade|Você tem em casa/);

  ingredient.value = "atum";
  ingredient.dispatchEvent(new app.w.Event("change", { bubbles: true }));
  assert.match(app.text("#food-sub-resultado"), /Você tem em casa/);

  const recipe = app.$("#food-sub-receita");
  recipe.value = "macarrao-atum";
  recipe.dispatchEvent(new app.w.Event("change", { bubbles: true }));
  assert.match(app.text("#food-sub-resultado"), /atum/);
  assert.match(app.text("#food-sub-resultado"), /Você tem em casa/);
  assert.doesNotMatch(app.text("#food-sub-resultado"), /Salada de atum com batata/);

  const ingredientSelect = app.$("#food-sub-ingrediente");
  ingredientSelect.value = "macarrão";
  ingredientSelect.dispatchEvent(new app.w.Event("change", { bubbles: true }));
  assert.deepEqual(app.$$("#food-sub-resultado .food-card-title").map(item => item.textContent), ["macarrão"]);
  assert.match(app.text("#food-sub-resultado"), /arroz|batata/);
  assert.doesNotMatch(app.text("#food-sub-resultado"), /atum\n/);

  recipe.value = "omelete-completa";
  recipe.dispatchEvent(new app.w.Event("change", { bubbles: true }));
  ingredientSelect.value = "queijo";
  ingredientSelect.dispatchEvent(new app.w.Event("change", { bubbles: true }));
  assert.deepEqual(app.$$("#food-sub-resultado .food-card-title").map(item => item.textContent), ["queijo"]);
  assert.match(app.text("#food-sub-resultado"), /iogurte/);
  assert.doesNotMatch(app.text("#food-sub-resultado"), /grão-de-bico/);

  recipe.value = "cuscuz-ovo";
  recipe.dispatchEvent(new app.w.Event("change", { bubbles: true }));
  ingredientSelect.value = "farinha de milho";
  ingredientSelect.dispatchEvent(new app.w.Event("change", { bubbles: true }));
  assert.match(app.text("#food-sub-resultado"), /Não há uma substituição cadastrada.*nesta receita/);
  assert.doesNotMatch(app.text("#food-sub-resultado"), /grão-de-bico|atum|frango/);
  back(app);
  app.close();
});

await test("A7. Rotina alimentar salva escolhas, preenche e limpa sem apagar dados de treino", async () => {
  const app = await food();
  open(app, "rotina");
  const select = app.$('#food-rotina-segunda-almoco');
  select.value = "salada-grao-de-bico";
  select.dispatchEvent(new app.w.Event("change", { bubbles: true }));
  assert.equal(app.data(KEYS.rotina).dias.segunda.almoco, "salada-grao-de-bico");
  assert.match(app.text("#food-routine-status"), /1 refeição/);

  app.click('[data-food-cmd="rotina-sugerir"]');
  await wait(20);
  const filled = Object.values(app.data(KEYS.rotina).dias).flatMap(day => Object.values(day));
  assert.equal(filled.filter(Boolean).length, 21);

  app.click('[data-food-cmd="rotina-limpar"]');
  await wait(20);
  assert.equal(Object.values(app.data(KEYS.rotina).dias).flatMap(day => Object.values(day)).filter(Boolean).length, 0);
  assert.equal(app.data("forja-treino-rotinas-v1", null), null);
  back(app);
  app.close();
});

await test("A8. Detalhe da receita mostra dados calculados, favoritos e adiciona à rotina", async () => {
  const app = await food();
  open(app, "receitas");
  app.click('[data-open-id="frango-arroz-brocolis"]');
  assert.equal(app.text("#food-panel-title"), "Frango com arroz e brócolis");
  const detail = app.$("#food-panel-body");
  assert.match(detail.textContent, /300 g de peito de frango/);
  assert.match(detail.textContent, /Cozinhe o arroz/);
  assert.match(detail.textContent, /proteína \/ porção/);
  assert.match(detail.textContent, /informação nutricional indisponível/i);
  assert.doesNotMatch(detail.textContent, /≈\s*\d+\s*kcal/);

  app.click('[data-fav-id="frango-arroz-brocolis"]');
  await wait(20);
  assert.deepEqual(app.data(KEYS.favoritos), ["frango-arroz-brocolis"]);
  assert.equal(app.$('[data-fav-id="frango-arroz-brocolis"]').getAttribute("aria-pressed"), "true");

  app.$("#food-detalhe-slot").value = "terca:jantar";
  app.click('[data-food-cmd="detalhe-adicionar"]');
  assert.equal(app.data(KEYS.rotina).dias.terca.jantar, "frango-arroz-brocolis");

  app.click('[data-food-cmd="voltar-receitas"]');
  assert.equal(app.text("#food-panel-title"), "Todas as receitas");
  app.click('[data-food-cmd="favoritos"]');
  assert.match(app.text("#food-all-list"), /Frango com arroz e brócolis/);
  assert.doesNotMatch(app.text("#food-all-list"), /Macarrão proteico de atum/);

  await app.reload();
  await wait(30);
  assert.deepEqual(app.data(KEYS.favoritos), ["frango-arroz-brocolis"], "favoritos não sobreviveram ao recarregamento");
  assert.equal(app.data(KEYS.rotina).dias.terca.jantar, "frango-arroz-brocolis");
  assert.match(app.text("#food-routine-summary"), /refeição organizada/);
  app.close();
});

await test("A9. Dicas da FORJA são acionáveis e voltam para os fluxos reais", async () => {
  const app = await food();
  open(app, "dicas");
  assert.equal(app.$$(".food-tip-item").length, 4);
  assert.match(app.text("#food-panel-body"), /Planeje antes de comprar/);
  app.click('[data-food-cmd="dica-acao"][data-value="despensa"]');
  assert.equal(app.text("#food-panel-title"), "Com meus ingredientes");
  back(app);
  open(app, "dicas");
  app.click('[data-food-cmd="dica-acao"][data-value="orcamento"]');
  assert.equal(app.text("#food-panel-title"), "Por orçamento");
  back(app);
  app.close();
});

await test("A10. Biblioteca local tem dados completos, nutrição indisponível sem fonte verificada e substituições coerentes", async () => {
  const app = await food();
  const F = app.F;
  const A = F.alimentos;
  assert.ok(A.receitas.length >= 10, "biblioteca inicial muito pequena");
  A.receitas.forEach(recipe => {
    assert.ok(recipe.id && recipe.nome && recipe.descricao && recipe.categoria);
    assert.ok(A.categorias.includes(recipe.categoria));
    assert.ok(recipe.tempoMin > 0 && recipe.porcoes > 0 && recipe.custoPorPorcao > 0);
    assert.ok(recipe.ingredientes.length >= 3 && recipe.preparo.length >= 2);
    recipe.ingredientes.forEach(item => assert.ok(Number(item.gramas) > 0));
    assert.equal(A.estimativa(recipe), null, "não deve haver números nutricionais sem referência validada");
    assert.ok(fs.existsSync(path.join(repoRoot, recipe.imagem)), "imagem local ausente: " + recipe.id);
    Object.keys(recipe.substituicoes || {}).forEach(source => {
      assert.ok(recipe.ingredientes.some(item => A.sameIngredient(item.nome, source)),
        "substituição associada a ingrediente ausente: " + recipe.id + "/" + source);
    });
    const text = JSON.stringify(recipe.substituicoes || {}).toLowerCase();
    assert.doesNotMatch(text, /mesma acompanhamento|use a queijo|panqueca salada/);
  });
  assert.deepEqual(Object.keys(A.TABELA), [], "tabela sem procedência não deve publicar valores nutricionais");
  const couscous = A.receita("cuscuz-ovo");
  assert.equal(couscous.ingredientes[0].nome, "farinha de milho");
  assert.equal(couscous.ingredientes[0].gramas, 100);
  assert.match(couscous.ingredientes[0].rotulo, /a xícara varia conforme a moagem/);
  assert.equal(A.estimativa(couscous), null);
  const specificImages = {
    "frango-batata-forno": "assets/alimentacao/frango-batata-forno.jpg",
    "sopa-legumes-frango": "assets/alimentacao/sopa-legumes-frango.jpg",
    "tapioca-ovo-queijo": "assets/alimentacao/tapioca-ovo-queijo.jpg",
    "cuscuz-ovo": "assets/alimentacao/cuscuz-ovo.jpg",
    "arroz-ovo-vegetais": "assets/alimentacao/arroz-ovo-vegetais.jpg",
    "salada-atum-batata": "assets/alimentacao/salada-atum-batata.jpg",
    "panqueca-banana-aveia": "assets/alimentacao/panqueca-banana-aveia.jpg"
  };
  Object.entries(specificImages).forEach(([id, image]) => assert.equal(A.receita(id).imagem, image));
  assert.equal(A.receita("inexistente"), null);
  assert.equal(A.buscar("frango", "Prática").length, 0, "filtro por categoria falhou");
  const compat = A.compatibilidade(A.receita("omelete-completa"), ["ovo", "tomate", "cebola", "sal", "azeite"]);
  assert.equal(compat.falta.join(), "queijo");
  assert.ok(A.plano(100, "semana").cabe);
  assert.equal(A.plano(2, "porcao").sugestoes.length, 0);
  app.close();
});

await test("A13. Ordenação da despensa preserva compatibilidade, desempata por custo e ignora consulta sem correspondência", async () => {
  const app = await food();
  open(app, "despensa");
  const input = app.$("#food-pantry-input");
  input.value = "ovo";
  app.click('[data-food-cmd="despensa-salvar"]');
  await wait(20);
  const ids = app.$$("#food-despensa-resultado .food-recipe-card").map(card => card.dataset.receitaCard);
  const ranked = ids.map(id => ({ recipe: app.F.alimentos.receita(id), match: app.F.alimentos.compatibilidade(app.F.alimentos.receita(id), ["ovo"]) }));
  assert.ok(ranked.length > 1);
  ranked.slice(1).forEach((current, index) => {
    const previous = ranked[index];
    assert.ok(previous.match.proporcao >= current.match.proporcao, "compatibilidade principal fora de ordem");
    if (previous.match.proporcao === current.match.proporcao) {
      assert.ok(previous.recipe.custoPorPorcao <= current.recipe.custoPorPorcao,
        "empate não foi desempatado pelo custo crescente");
    }
  });

  app.$("#food-pantry-input").value = "ovo, item-sem-correspondencia";
  app.click('[data-food-cmd="despensa-salvar"]');
  await wait(20);
  assert.deepEqual(app.$$("#food-despensa-resultado .food-recipe-card").map(card => card.dataset.receitaCard), ids,
    "item desconhecido alterou a classificação das correspondências reais");

  app.$("#food-pantry-input").value = "item-sem-correspondencia";
  app.click('[data-food-cmd="despensa-salvar"]');
  await wait(20);
  assert.match(app.text("#food-despensa-resultado"), /Nenhum ingrediente corresponde/);
  assert.equal(app.$$("#food-despensa-resultado .food-recipe-card").length, 0);
  back(app);
  app.close();
});

await test("A14. Chaves de Alimentação entram no backup e no codec de sincronização", async () => {
  const days = ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"];
  const routine = { version: 1, dias: {} };
  days.forEach(day => { routine.dias[day] = { cafe: "", almoco: "", jantar: "" }; });
  routine.dias.segunda.almoco = "frango-arroz-brocolis";
  const seed = {
    [KEYS.favoritos]: ["frango-arroz-brocolis"],
    [KEYS.despensa]: ["arroz", "ovo"],
    [KEYS.rotina]: routine,
    [KEYS.preferencias]: { version: 1, orcamento: 25, periodo: "semana" }
  };
  const app = await boot(seed, "configuracoes/index.html");
  await wait(30);
  assert.deepEqual(app.errors, []);
  const backup = app.F.buildBackupObject();
  Object.values(KEYS).forEach(key => assert.ok(Object.hasOwn(backup.keys, key), "chave ausente do backup: " + key));
  const encoded = app.F.cloudCodec.encode(Object.fromEntries(Object.values(KEYS)
    .map(key => [key, JSON.stringify(backup.keys[key])] )));
  const decoded = app.F.cloudCodec.decode(encoded);
  Object.values(KEYS).forEach(key => {
    assert.equal(app.F.isAccountDataKey(key), true, "chave não é dado por conta: " + key);
    assert.deepEqual(JSON.parse(decoded[key]), JSON.parse(JSON.stringify(backup.keys[key])),
      "round-trip de nuvem falhou: " + key);
  });
  app.close();
});

await test("A11. Chaves da Alimentação são registradas, validadas e não criam dados só ao abrir", async () => {
  const app = await food();
  const F = app.F;
  const REGISTROS = {
    alimentacaoFavoritos: KEYS.favoritos,
    alimentacaoDespensa: KEYS.despensa,
    alimentacaoRotina: KEYS.rotina,
    alimentacaoPreferencias: KEYS.preferencias
  };
  for (const [id, key] of Object.entries(REGISTROS)) {
    assert.ok(F.registry.get(id), "registro ausente: " + id);
    assert.equal(F.registry.get(id).key, key);
    assert.ok(F.registry.summarizeKey(key, F.registry.get(id).empty()), "sem resumo de backup: " + id);
  }
  assert.deepEqual(app.keys().filter(key => key.startsWith("forja-alimentacao-")), []);
  assert.throws(() => F.registry.validateKey(KEYS.favoritos, ["  "]), /inválid/);
  assert.throws(() => F.registry.validateKey(KEYS.preferencias, { orcamento: -1 }), /inválid/);
  assert.equal(F.registry.validateKey(KEYS.rotina, F.alimentacaoStore.emptyRoutine()), true);
  app.close();
});

await test("A12. Dados inválidos de Alimentação são preservados e a tela continua utilizável", async () => {
  const app = await food({ [KEYS.favoritos]: "{corrompido" });
  await wait(20);
  assert.equal(app.raw(KEYS.favoritos), "{corrompido");
  assert.equal(app.F.state.alimentacaoFavoritos.length, 0);
  assert.ok(app.F.state.bootNotices.some(note => /favoritos/i.test(note)));
  assert.equal(app.$("#food-featured-list").querySelectorAll(".food-recipe-card").length, 3);
  assert.equal(app.$("#food-error").hidden, true);
  app.close();
});

console.log("\n" + "=".repeat(62));
console.log(`ALIMENTAÇÃO — ${passed}/${passed + failed} testes aprovados`);
if (failed) console.log(`Falhas: ${failed}`);
console.log("=".repeat(62));
process.exit(failed ? 1 : 0);
