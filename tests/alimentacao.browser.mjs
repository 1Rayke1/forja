/* Fluxos críticos da Alimentação em Chromium real, com Auth HTTP de teste. */
import assert from "node:assert/strict";
import { launchBrowser, startServer, waitReady } from "./helpers/browser.mjs";
import { AuthFixture } from "./helpers/auth-fixture.mjs";
import { seedBrowserAuth, respondAuth } from "./helpers/browser-auth.mjs";

const { server, origin, close } = await startServer();
const browser = await launchBrowser({ enforceWebSecurity: true });
const fixture = new AuthFixture();
const page = await browser.newPage();
const errors = [];
page.on("pageerror", error => errors.push(error.message));
page.on("console", message => {
  if (message.type() === "error") errors.push(message.text());
});

try {
  await seedBrowserAuth(page, fixture);
  await page.setRequestInterception(true);
  page.on("request", async request => {
    try {
      if (await respondAuth(request, fixture)) return;
      if (new URL(request.url()).origin === origin || request.url().startsWith("data:")) {
        await request.continue();
      } else {
        await request.respond({ status: 404, contentType: "text/plain", body: "external network isolated" });
      }
    } catch (error) {
      if (!request.isInterceptResolutionHandled()) await request.abort();
    }
  });

  await page.setViewport({ width: 390, height: 844 });
  await page.goto(origin + "/forja/alimentacao/index.html", { waitUntil: "networkidle0" });
  await waitReady(page);

  const layout = [];
  for (const width of [320, 360, 390, 430]) {
    await page.setViewport({ width, height: 844 });
    layout.push(await page.evaluate(() => ({
      width: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bannerHeight: Math.round(document.querySelector(".food-banner").getBoundingClientRect().height)
    })));
  }
  layout.forEach(item => {
    assert.equal(item.documentWidth, item.width, "overflow horizontal em " + item.width + "px");
    assert.ok(item.bannerHeight <= 270, "banner mobile continua alto: " + item.bannerHeight + "px");
  });

  await page.setViewport({ width: 390, height: 844 });
  assert.equal(await page.$eval('.bottom-nav-link[aria-current="page"]', item => item.dataset.nav), "alimentacao");
  await page.evaluate(() => document.querySelector('[data-food-action="receitas"]').click());
  await page.waitForSelector("#food-all-list img");
  await page.evaluate(() => document.querySelectorAll("#food-all-list img").forEach(image => { image.loading = "eager"; }));
  await page.waitForFunction(() => {
    const images = [...document.querySelectorAll("#food-all-list img")];
    return images.length === 12 && images.every(image => image.complete && image.naturalWidth > 0);
  }, { timeout: 10000 });
  const imageDescriptions = await page.$$eval("#food-all-list img", items => items.map(item => item.alt));
  assert.ok(imageDescriptions.every(alt => alt.startsWith("Imagem ilustrativa da receita ")),
    "as imagens devem estar identificadas como ilustrativas");
  const targets = await page.$$eval("#food-all-list .food-fav, #food-all-list .food-recipe-open", items =>
    items.map(item => Math.round(item.getBoundingClientRect().height))
  );
  assert.equal(targets.length, 24);
  assert.ok(targets.every(height => height >= 44), "controle de receita com área de toque menor que 44px");

  await page.evaluate(() => document.querySelector("#food-back").click());
  await page.evaluate(() => document.querySelector('[data-food-action="rotina"]').click());
  await page.evaluate(() => document.querySelector('[data-food-cmd="rotina-sugerir"]').click());
  await page.waitForFunction(() => Object.values(Forja.state.alimentacaoRotina.dias)
    .flatMap(Object.values).filter(Boolean).length === 21);
  const before = await page.evaluate(() => structuredClone(Forja.state.alimentacaoRotina));

  await page.evaluate(() => document.querySelector("#food-back").click());
  await page.evaluate(() => document.querySelector('[data-food-action="orcamento"]').click());
  await page.$eval("#food-orcamento-valor", input => { input.value = "80"; });
  await page.$eval("#food-orcamento-periodo", select => { select.value = "semana"; });
  await page.evaluate(() => document.querySelector('[data-food-cmd="orcamento-calcular"]').click());
  assert.ok(await page.$eval('[data-food-cmd="orcamento-aplicar"]', button =>
    Math.round(button.getBoundingClientRect().height) >= 44), "botão pequeno de orçamento deve ter ao menos 44px de altura");
  await page.evaluate(() => document.querySelector('[data-food-cmd="orcamento-aplicar"]').click());
  await page.waitForSelector(".modal-backdrop");
  assert.match(await page.$eval(".modal-card", item => item.innerText), /substituir 14 horário\(s\)/);
  await page.click('[data-modal-action="cancel"]');
  assert.deepEqual(await page.evaluate(() => Forja.state.alimentacaoRotina), before,
    "cancelar não preservou os 21 horários");

  await page.evaluate(() => document.querySelector('[data-food-cmd="orcamento-aplicar"]').click());
  await page.click('[data-modal-action="replace"]');
  await page.waitForFunction(() => !!document.querySelector('[data-modal-action="undo"]'));
  const applied = await page.evaluate(() => ({
    routine: Forja.state.alimentacaoRotina,
    expected: Forja.alimentos.plano(80, "semana").itens,
    previous: Forja.state.alimentacaoRotina
  }));
  assert.equal(Object.values(applied.routine.dias).flatMap(Object.values).filter(Boolean).length, 21,
    "o plano apagou cafés da manhã ou refeições fora do plano");
  applied.expected.forEach(item => {
    assert.equal(applied.routine.dias[item.dia][item.refeicao], item.receita.id,
      "horário não corresponde ao dia/refeição do plano");
  });
  await page.click('[data-modal-action="undo"]');
  assert.deepEqual(await page.evaluate(() => Forja.state.alimentacaoRotina), before,
    "desfazer não recuperou a rotina completa");

  assert.deepEqual(errors, [], "erros de console/página no fluxo de Alimentação");
  console.log("ALIMENTAÇÃO Chromium — banner 320/360/390/430, 12 imagens, toque 44px e orçamento semanal com confirmação/desfazer: OK");
} finally {
  await browser.close();
  await close();
  void server;
}
