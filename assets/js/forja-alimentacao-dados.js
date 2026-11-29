/*
  FORJA — biblioteca local de Alimentação.

  Tudo o que a tela precisa está neste arquivo: receitas com ingredientes,
  quantidades, preparo, custo indicativo e substituições; dicas e funções de
  busca, compatibilidade e planejamento. Números nutricionais ficam ocultos
  enquanto não houver referências verificáveis para os alimentos e unidades.
  Nenhum serviço externo é necessário para usar a área.
*/
(function (global) {
  "use strict";

  const F = global.Forja;
  if (!F) return;
  const A = F.alimentos = {};

  /*
    Não há tabela com procedência verificável anexada a esta biblioteca. Para
    não exibir números genéricos como se fossem confiáveis, estimativas
    nutricionais ficam indisponíveis até que as referências sejam validadas.
    Custos também permanecem indicativos, não nutricionais.
  */
  const TABELA = Object.freeze({});

  /* Itens considerados sempre disponíveis na cozinha. */
  const BASICOS = Object.freeze(["sal", "pimenta", "azeite", "alho", "água"]);

  const RECEITAS = Object.freeze([
    {
      id: "frango-arroz-brocolis",
      nome: "Frango com arroz e brócolis",
      descricao: "Simples, barato e completo.",
      categoria: "Econômica",
      tags: ["proteico", "almoço", "caseiro"],
      tempoMin: 25,
      porcoes: 2,
      custoPorPorcao: 6.4,
      imagem: "assets/alimentacao/frango-arroz-brocolis.jpg",
      destaque: true,
      ingredientes: [
        { nome: "peito de frango", gramas: 300, rotulo: "300 g" },
        { nome: "arroz", gramas: 160, rotulo: "¾ xícara crua" },
        { nome: "brócolis", gramas: 200, rotulo: "1 maço pequeno" },
        { nome: "azeite", gramas: 10, rotulo: "1 colher de sopa" },
        { nome: "alho", gramas: 6, rotulo: "2 dentes" },
        { nome: "sal", gramas: 2, rotulo: "a gosto" }
      ],
      preparo: [
        "Cozinhe o arroz e cozinhe o brócolis no vapor até ficar al dente.",
        "Tempere o frango com alho, sal e pimenta; grelhe em fogo médio até dourar.",
        "Monte o prato com arroz, brócolis e frango fatiado."
      ],
      substituicoes: {
        "peito de frango": [
          { alternativa: "ovo", motivo: "Uma omelete simples pode substituir o frango como fonte de proteína nesta refeição." },
          { alternativa: "grão-de-bico", motivo: "Opção sem carne e com boa proteína." }
        ],
        "brócolis": [
          { alternativa: "cenoura", motivo: "Use o legume que estiver disponível." },
          { alternativa: "abobrinha", motivo: "Cozinha rápido e aceita os mesmos temperos." }
        ]
      }
    },
    {
      id: "macarrao-atum",
      nome: "Macarrão proteico de atum",
      descricao: "Rápido e nutritivo.",
      categoria: "Prática",
      tags: ["proteico", "jantar", "rápida"],
      tempoMin: 20,
      porcoes: 2,
      custoPorPorcao: 5.8,
      imagem: "assets/alimentacao/macarrao-atum.jpg",
      destaque: true,
      ingredientes: [
        { nome: "macarrão", gramas: 180, rotulo: "180 g" },
        { nome: "atum", gramas: 160, rotulo: "1 lata escorrida" },
        { nome: "tomate", gramas: 150, rotulo: "2 unidades" },
        { nome: "cebola", gramas: 80, rotulo: "½ unidade" },
        { nome: "azeite", gramas: 8, rotulo: "1 colher de sopa" },
        { nome: "salsinha", gramas: 5, rotulo: "a gosto" },
        { nome: "sal", gramas: 2, rotulo: "a gosto" }
      ],
      preparo: [
        "Cozinhe o macarrão em água com sal e reserve um pouco da água do cozimento.",
        "Refogue a cebola no azeite, acrescente o tomate e cozinhe até formar um molho.",
        "Misture o atum e o macarrão; use a água reservada para deixar o molho cremoso. Finalize com salsinha."
      ],
      substituicoes: {
        "atum": [
          { alternativa: "ovo", motivo: "Mexido direto no molho, mantém a proteína da refeição." },
          { alternativa: "grão-de-bico", motivo: "Versão sem peixe, com mais fibra." }
        ],
        "macarrão": [
          { alternativa: "arroz", motivo: "Aproveite o que já tiver em casa." },
          { alternativa: "batata", motivo: "Cozida em cubos, substitui a massa no prato." }
        ]
      }
    },
    {
      id: "omelete-completa",
      nome: "Omelete completa",
      descricao: "Use o que tiver em casa.",
      categoria: "Flexível",
      tags: ["proteico", "café", "rápida"],
      tempoMin: 15,
      porcoes: 1,
      custoPorPorcao: 4.9,
      imagem: "assets/alimentacao/omelete-completa.jpg",
      destaque: true,
      ingredientes: [
        { nome: "ovo", gramas: 150, rotulo: "3 unidades" },
        { nome: "tomate", gramas: 80, rotulo: "1 unidade" },
        { nome: "cebola", gramas: 50, rotulo: "½ unidade" },
        { nome: "queijo", gramas: 30, rotulo: "1 fatia" },
        { nome: "azeite", gramas: 5, rotulo: "1 colher de chá" },
        { nome: "sal", gramas: 2, rotulo: "a gosto" }
      ],
      preparo: [
        "Bata os ovos com sal e misture os vegetais picados.",
        "Aqueça o azeite em frigideira antiaderente e despeje a mistura.",
        "Quando firme, vire a omelete e finalize com queijo derretido."
      ],
      substituicoes: {
        "queijo": [
          { alternativa: "iogurte", motivo: "Use um iogurte natural como creme no recheio." },
          { alternativa: "tomate", motivo: "Retire o queijo e reforce o tomate: a omelete continua boa." }
        ],
        "tomate": [
          { alternativa: "espinafre", motivo: "Folhas refogadas aproveitam sobras de salada." },
          { alternativa: "abobrinha", motivo: "Rale e refogue rapidamente antes de misturar aos ovos." }
        ]
      }
    },
    {
      id: "feijao-arroz-ovo",
      nome: "Feijão, arroz e ovo",
      descricao: "A base da comida caseira resolve o dia.",
      categoria: "Econômica",
      tags: ["caseiro", "almoço", "proteico"],
      tempoMin: 25,
      porcoes: 3,
      custoPorPorcao: 3.9,
      imagem: "assets/alimentacao/feijao-arroz-caseiro.jpg",
      ingredientes: [
        { nome: "feijão", gramas: 300, rotulo: "1½ xícara cozido" },
        { nome: "arroz", gramas: 240, rotulo: "1 xícara crua" },
        { nome: "ovo", gramas: 150, rotulo: "3 unidades" },
        { nome: "cenoura", gramas: 100, rotulo: "1 unidade" },
        { nome: "alho", gramas: 6, rotulo: "2 dentes" },
        { nome: "sal", gramas: 3, rotulo: "a gosto" }
      ],
      preparo: [
        "Cozinhe o arroz e aqueça o feijão com alho e um fio de azeite.",
        "Cozinhe os ovos e refogue a cenoura ralada.",
        "Sirva tudo junto; sobras de feijão viram base para o próximo dia."
      ],
      substituicoes: {
        "ovo": [
          { alternativa: "atum", motivo: "Se houver lata em casa, misture ao feijão." },
          { alternativa: "queijo", motivo: "Um pouco de queijo ralado pode complementar o prato quando não houver ovo; não é uma troca nutricional equivalente." }
        ],
        "feijão": [
          { alternativa: "grão-de-bico", motivo: "Mesmo papel na refeição, com outro sabor." }
        ]
      }
    },
    {
      id: "salada-grao-de-bico",
      nome: "Salada de grão-de-bico",
      descricao: "Fresca, prática e boa para levar.",
      categoria: "Prática",
      tags: ["fibra", "almoço", "sem carne"],
      tempoMin: 15,
      porcoes: 2,
      custoPorPorcao: 4.6,
      imagem: "assets/alimentacao/salada-grao-de-bico.jpg",
      ingredientes: [
        { nome: "grão-de-bico", gramas: 240, rotulo: "1½ xícara cozido" },
        { nome: "tomate", gramas: 120, rotulo: "1 unidade" },
        { nome: "pepino", gramas: 100, rotulo: "½ unidade" },
        { nome: "cebola", gramas: 60, rotulo: "½ unidade" },
        { nome: "limão", gramas: 30, rotulo: "1 colher de sopa" },
        { nome: "azeite", gramas: 8, rotulo: "1 colher de sopa" },
        { nome: "salsinha", gramas: 5, rotulo: "a gosto" }
      ],
      preparo: [
        "Escorra e enxágue o grão-de-bico cozido.",
        "Pique os vegetais e misture tudo em uma tigela.",
        "Tempere com limão, azeite e salsinha; conserve gelado."
      ],
      substituicoes: {
        "grão-de-bico": [
          { alternativa: "feijão", motivo: "Use o feijão que sobrou, frio, na salada." },
          { alternativa: "milho", motivo: "Muda o sabor e mantém a praticidade." }
        ],
        "pepino": [
          { alternativa: "cenoura", motivo: "Cenoura ralada dá crocância quando não houver pepino." }
        ]
      }
    },
    {
      id: "frango-batata-forno",
      nome: "Frango com batata no forno",
      descricao: "Uma assadeira, várias porções.",
      categoria: "Econômica",
      tags: ["proteico", "almoço", "forno"],
      tempoMin: 40,
      porcoes: 4,
      custoPorPorcao: 5.2,
      imagem: "assets/alimentacao/frango-batata-forno.jpg",
      ingredientes: [
        { nome: "peito de frango", gramas: 500, rotulo: "500 g" },
        { nome: "batata", gramas: 500, rotulo: "4 unidades médias" },
        { nome: "cebola", gramas: 120, rotulo: "1 unidade" },
        { nome: "azeite", gramas: 12, rotulo: "1 colher de sopa" },
        { nome: "alho", gramas: 8, rotulo: "3 dentes" },
        { nome: "sal", gramas: 3, rotulo: "a gosto" }
      ],
      preparo: [
        "Corte as batatas em cubos e tempere com azeite, alho e sal.",
        "Coloque o frango e as batatas na mesma assadeira.",
        "Asse em forno preaquecido a 200 °C por cerca de 35 minutos."
      ],
      substituicoes: {
        "batata": [
          { alternativa: "arroz", motivo: "Se não houver forno, cozinhe arroz para acompanhar." },
          { alternativa: "abobrinha", motivo: "Cozinha mais rápido e reduz o tempo no forno." }
        ]
      }
    },
    {
      id: "arroz-ovo-vegetais",
      nome: "Arroz com ovo e vegetais",
      descricao: "Aproveite as sobras da geladeira.",
      categoria: "Prática",
      tags: ["rápida", "jantar", "aproveitamento"],
      tempoMin: 18,
      porcoes: 2,
      custoPorPorcao: 3.6,
      imagem: "assets/alimentacao/arroz-ovo-vegetais.jpg",
      ingredientes: [
        { nome: "arroz", gramas: 160, rotulo: "¾ xícara crua" },
        { nome: "ovo", gramas: 100, rotulo: "2 unidades" },
        { nome: "cenoura", gramas: 100, rotulo: "1 unidade" },
        { nome: "brócolis", gramas: 100, rotulo: "metade de um maço" },
        { nome: "cebola", gramas: 60, rotulo: "½ unidade" },
        { nome: "sal", gramas: 2, rotulo: "a gosto" }
      ],
      preparo: [
        "Cozinhe o arroz e pique os vegetais em cubos pequenos.",
        "Refogue cebola e cenoura, junte o brócolis e cozinhe por poucos minutos.",
        "Misture os vegetais ao arroz e finalize com os ovos mexidos."
      ],
      substituicoes: {
        "brócolis": [
          { alternativa: "espinafre", motivo: "Folhas murchas viram refogado em minutos." },
          { alternativa: "milho", motivo: "Use a lata ou a sobra cozida." }
        ]
      }
    },
    {
      id: "sopa-legumes-frango",
      nome: "Sopa de legumes com frango",
      descricao: "Aquece, rende e aproveita talos.",
      categoria: "Flexível",
      tags: ["caseiro", "jantar", "aproveitamento"],
      tempoMin: 30,
      porcoes: 4,
      custoPorPorcao: 3.4,
      imagem: "assets/alimentacao/sopa-legumes-frango.jpg",
      ingredientes: [
        { nome: "peito de frango", gramas: 300, rotulo: "300 g" },
        { nome: "batata", gramas: 250, rotulo: "2 unidades" },
        { nome: "cenoura", gramas: 150, rotulo: "2 unidades" },
        { nome: "abobrinha", gramas: 150, rotulo: "1 unidade" },
        { nome: "cebola", gramas: 80, rotulo: "½ unidade" },
        { nome: "alho", gramas: 6, rotulo: "2 dentes" },
        { nome: "sal", gramas: 3, rotulo: "a gosto" }
      ],
      preparo: [
        "Refogue alho e cebola, acrescente o frango em cubos e doure.",
        "Junte os legumes picados e cubra com água quente.",
        "Cozinhe até os legumes ficarem macios e ajuste o sal."
      ],
      substituicoes: {
        "peito de frango": [
          { alternativa: "grão-de-bico", motivo: "Deixe a sopa vegetariana sem perder consistência." },
          { alternativa: "ovo", motivo: "Coe o caldo e misture ovo batido no final." }
        ],
        "batata": [
          { alternativa: "arroz", motivo: "Um punhado de arroz cru engrossa o caldo." }
        ]
      }
    },
    {
      id: "tapioca-ovo-queijo",
      nome: "Tapioca com ovo e queijo",
      descricao: "Café da manhã em poucos minutos.",
      categoria: "Prática",
      tags: ["café", "rápida", "proteico"],
      tempoMin: 10,
      porcoes: 1,
      custoPorPorcao: 4.1,
      imagem: "assets/alimentacao/tapioca-ovo-queijo.jpg",
      ingredientes: [
        { nome: "tapioca", gramas: 80, rotulo: "½ xícara de polvilho" },
        { nome: "ovo", gramas: 100, rotulo: "2 unidades" },
        { nome: "queijo", gramas: 30, rotulo: "1 fatia" },
        { nome: "leite", gramas: 50, rotulo: "¼ xícara" },
        { nome: "sal", gramas: 2, rotulo: "a gosto" }
      ],
      preparo: [
        "Hidrate o polvilho com o leite e uma pitada de sal.",
        "Despeje em frigideira quente e vire quando firmar.",
        "Coloque o ovo e o queijo por cima e sirva."
      ],
      substituicoes: {
        "tapioca": [
          { alternativa: "pão", motivo: "Se houver pão em casa, use-o como base." },
          { alternativa: "aveia", motivo: "Faça uma panqueca de aveia no lugar da tapioca." }
        ],
        "queijo": [
          { alternativa: "iogurte", motivo: "Use iogurte natural como creme, sem derreter." }
        ]
      }
    },
    {
      id: "cuscuz-ovo",
      nome: "Cuscuz com ovo",
      descricao: "Barato, simples e sacia.",
      categoria: "Econômica",
      tags: ["café", "caseiro", "barato"],
      tempoMin: 12,
      porcoes: 1,
      custoPorPorcao: 3.2,
      imagem: "assets/alimentacao/cuscuz-ovo.jpg",
      ingredientes: [
        { nome: "farinha de milho", gramas: 100, rotulo: "100 g (a xícara varia conforme a moagem)" },
        { nome: "ovo", gramas: 100, rotulo: "2 unidades" },
        { nome: "leite", gramas: 80, rotulo: "⅓ xícara" },
        { nome: "sal", gramas: 2, rotulo: "a gosto" }
      ],
      preparo: [
        "Umedeça a farinha de milho com água e sal e cozinhe na cuscuzeira ou em banho-maria.",
        "Cozinhe os ovos até ficarem firmes.",
        "Sirva o cuscuz com os ovos e um pouco de leite ou café."
      ],
      substituicoes: {}
    },
    {
      id: "salada-atum-batata",
      nome: "Salada de atum com batata",
      descricao: "Sem fogão, boa para levar.",
      categoria: "Flexível",
      tags: ["proteico", "almoço", "sem fogão"],
      tempoMin: 15,
      porcoes: 2,
      custoPorPorcao: 5.1,
      imagem: "assets/alimentacao/salada-atum-batata.jpg",
      ingredientes: [
        { nome: "atum", gramas: 160, rotulo: "1 lata escorrida" },
        { nome: "batata", gramas: 250, rotulo: "2 unidades" },
        { nome: "tomate", gramas: 120, rotulo: "1 unidade" },
        { nome: "cebola", gramas: 60, rotulo: "½ unidade" },
        { nome: "azeite", gramas: 8, rotulo: "1 colher de sopa" },
        { nome: "limão", gramas: 20, rotulo: "1 colher de chá" },
        { nome: "sal", gramas: 2, rotulo: "a gosto" }
      ],
      preparo: [
        "Cozinhe as batatas em cubos e deixe amornar.",
        "Misture com atum, tomate e cebola picados.",
        "Tempere com azeite, limão e sal."
      ],
      substituicoes: {
        "atum": [
          { alternativa: "ovo", motivo: "Cozinhe e pique ovos para a mesma salada." },
          { alternativa: "grão-de-bico", motivo: "Versão vegetariana com mais fibra." }
        ],
        "batata": [
          { alternativa: "macarrão", motivo: "Salada de macarrão com atum usa o mesmo tempero." }
        ]
      }
    },
    {
      id: "panqueca-banana-aveia",
      nome: "Panqueca de banana e aveia",
      descricao: "Café prático com poucos ingredientes.",
      categoria: "Prática",
      tags: ["café", "rápida", "aproveitamento"],
      tempoMin: 15,
      porcoes: 2,
      custoPorPorcao: 3.8,
      imagem: "assets/alimentacao/panqueca-banana-aveia.jpg",
      ingredientes: [
        { nome: "banana", gramas: 200, rotulo: "2 unidades" },
        { nome: "aveia", gramas: 100, rotulo: "1 xícara" },
        { nome: "ovo", gramas: 100, rotulo: "2 unidades" },
        { nome: "leite", gramas: 100, rotulo: "½ xícara" }
      ],
      preparo: [
        "Amasse as bananas e misture com ovo, leite e aveia.",
        "Despeje pequenas porções em frigideira antiaderente quente.",
        "Vire quando aparecerem bolhas e sirva."
      ],
      substituicoes: {
        "banana": [
          { alternativa: "maçã ralada", motivo: "A maçã ralada também adoça e dá umidade à massa; ajuste a textura se necessário." }
        ],
        "leite": [
          { alternativa: "água", motivo: "A aveia também funciona com água; a textura fica mais firme." }
        ]
      }
    }
  ]);

  const DICAS = Object.freeze([
    {
      id: "planejamento",
      titulo: "Planeje antes de comprar",
      texto: "Escolha as refeições da semana e revise a despensa. Isso evita compras por impulso e reduz desperdício.",
      acao: "rotina",
      rotulo: "Montar rotina"
    },
    {
      id: "aproveitamento",
      titulo: "Aproveite o que já está em casa",
      texto: "Talos, folhas e sobras de arroz ou feijão viram sopa, refogado ou omelete no dia seguinte.",
      acao: "despensa",
      rotulo: "Informar ingredientes"
    },
    {
      id: "substituicoes",
      titulo: "Troque sem complicar",
      texto: "Faltou um ingrediente? Troque por uma opção parecida da lista de substituições e mantenha a refeição equilibrada.",
      acao: "substituicoes",
      rotulo: "Ver substituições"
    },
    {
      id: "orcamento",
      titulo: "Compare custos por porção",
      texto: "Pense no valor da porção, não no total da embalagem. A diferença ajuda a montar uma semana possível dentro do orçamento.",
      acao: "orcamento",
      rotulo: "Planejar orçamento"
    }
  ]);

  function normalize(text) {
    return String(text || "")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().trim();
  }

  function ingredientName(item) {
    return typeof item === "string" ? item : (item && item.nome) || "";
  }

  const TABELA_NORMALIZADA = Object.freeze(Object.fromEntries(
    Object.entries(TABELA).map(([name, values]) => [normalize(name), values])
  ));

  A.TABELA = TABELA;
  A.BASICOS = BASICOS;
  A.DIAS = F.alimentacaoStore ? F.alimentacaoStore.DIAS.slice() :
    ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"];
  A.REFEICOES = F.alimentacaoStore ? F.alimentacaoStore.REFEICOES.slice() :
    ["cafe", "almoco", "jantar"];
  A.DIA_NOMES = Object.freeze({
    segunda: "Segunda", terca: "Terça", quarta: "Quarta", quinta: "Quinta",
    sexta: "Sexta", sabado: "Sábado", domingo: "Domingo"
  });
  A.REFEICAO_NOMES = Object.freeze({ cafe: "Café", almoco: "Almoço", jantar: "Jantar" });
  A.receitas = RECEITAS;
  A.dicas = DICAS;
  A.categorias = Object.freeze(["Econômica", "Prática", "Flexível"]);
  A.normalize = normalize;

  A.receita = function receita(id) {
    return RECEITAS.find(item => item.id === id) || null;
  };

  A.destaques = function destaques() {
    return RECEITAS.filter(item => item.destaque);
  };

  A.buscar = function buscar(termo, categoria) {
    const query = normalize(termo);
    const cat = !categoria || categoria === "todas" ? "" : normalize(categoria);
    return RECEITAS.filter(item => {
      if (cat && normalize(item.categoria) !== cat) return false;
      if (!query) return true;
      const haystack = normalize([
        item.nome, item.descricao, item.categoria,
        (item.tags || []).join(" "),
        item.ingredientes.map(ingredientName).join(" ")
      ].join(" "));
      return query.split(/\s+/).every(word => haystack.includes(word));
    });
  };

  function sameIngredient(a, b) {
    const first = normalize(a);
    const second = normalize(b);
    if (!first || !second) return false;
    if (first === second) return true;
    return (first.length >= 4 && second.includes(first)) ||
      (second.length >= 4 && first.includes(second));
  }

  A.isBasic = function isBasic(name) {
    return BASICOS.some(item => sameIngredient(item, name));
  };
  A.sameIngredient = sameIngredient;

  A.compatibilidade = function compatibilidade(receita, disponiveis) {
    if (!receita) return { tem: [], falta: [], total: 0, proporcao: 0, correspondencias: 0 };
    const pantry = (Array.isArray(disponiveis) ? disponiveis : []).map(ingredientName);
    const tem = [];
    const falta = [];
    let correspondencias = 0;
    receita.ingredientes.forEach(item => {
      const name = ingredientName(item);
      const matched = pantry.some(value => sameIngredient(value, name));
      if (matched) correspondencias += 1;
      if (A.isBasic(name) || matched) tem.push(name);
      else falta.push(name);
    });
    const total = receita.ingredientes.length;
    return {
      tem,
      falta,
      total,
      correspondencias,
      proporcao: total ? tem.length / total : 0
    };
  };

  /* Só calcula quando cada ingrediente tiver referência verificável na tabela. */
  A.estimativa = function estimativa(receita) {
    if (!receita || !receita.ingredientes.length) return null;
    const porcoes = Number(receita.porcoes) || 1;
    let kcal = 0;
    let proteina = 0;
    for (const item of receita.ingredientes) {
      const reference = TABELA_NORMALIZADA[normalize(ingredientName(item))];
      const grams = Number(item.gramas);
      if (!reference || !Number.isFinite(grams)) return null;
      kcal += reference.kcal * grams / 100;
      proteina += reference.proteina * grams / 100;
    }
    return {
      kcal: Math.round(kcal / porcoes / 10) * 10,
      proteina: Math.round(proteina / porcoes * 10) / 10
    };
  };

  A.moeda = function moeda(value) {
    const number = Number(value) || 0;
    try {
      return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(number);
    } catch (error) {
      return "R$ " + number.toFixed(2).replace(".", ",");
    }
  };

  A.substituicoesPara = function substituicoesPara(name) {
    const key = normalize(name);
    const found = [];
    RECEITAS.forEach(receita => {
      const list = receita.substituicoes && receita.substituicoes[ingredientName(name)];
      if (!Array.isArray(list)) return;
      list.forEach(item => {
        if (!item || !item.alternativa) return;
        if (found.some(entry => normalize(entry.alternativa) === normalize(item.alternativa))) return;
        found.push({
          alternativa: item.alternativa,
          motivo: item.motivo || "Alternativa adequada para a receita.",
          receita: receita.nome,
          receitaId: receita.id
        });
      });
    });
    /* Substituições declaradas em outra grafia também entram na lista. */
    if (!found.length) {
      RECEITAS.forEach(receita => {
        Object.keys(receita.substituicoes || {}).forEach(origem => {
          if (!sameIngredient(origem, key)) return;
          (receita.substituicoes[origem] || []).forEach(item => {
            if (!item || !item.alternativa) return;
            if (found.some(entry => normalize(entry.alternativa) === normalize(item.alternativa))) return;
            found.push({
              alternativa: item.alternativa,
              motivo: item.motivo || "Alternativa adequada para a receita.",
              receita: receita.nome,
              receitaId: receita.id
            });
          });
        });
      });
    }
    return found;
  };

  A.ingredientesUsados = function ingredientesUsados() {
    const names = [];
    RECEITAS.forEach(receita => receita.ingredientes.forEach(item => {
      const name = ingredientName(item);
      if (!names.some(value => normalize(value) === normalize(name))) names.push(name);
    }));
    return names.sort((a, b) => normalize(a).localeCompare(normalize(b), "pt-BR"));
  };

  /*
    Planejamento por orçamento: sempre em cima de custos INDICATIVOS por
    porção. "semana" monta 14 refeições (almoço e jantar) com as opções mais
    baratas, repetindo apenas quando a biblioteca acaba.
  */
  A.plano = function plano(orcamento, periodo) {
    const value = Number(orcamento);
    const valid = Number.isFinite(value) && value > 0;
    const weekly = periodo === "semana";
    const slots = weekly ? 14 : 1;
    const cheapest = RECEITAS.slice().sort((a, b) => a.custoPorPorcao - b.custoPorPorcao);
    const items = [];
    let total = 0;
    for (let index = 0; index < slots; index += 1) {
      const recipe = cheapest[index % cheapest.length];
      total += recipe.custoPorPorcao;
      items.push({ receita: recipe, dia: weekly ? A.DIAS[Math.floor(index / 2)] : null,
        refeicao: weekly ? (index % 2 === 0 ? "almoco" : "jantar") : null });
    }
    const rounded = Math.round(total * 100) / 100;
    return {
      valido: valid,
      periodo: weekly ? "semana" : "porcao",
      orcamento: valid ? value : 0,
      itens: items,
      total: rounded,
      cabe: valid && rounded <= value,
      sugestoes: valid ? RECEITAS.filter(item => item.custoPorPorcao <= value) : [],
      maisBaratas: cheapest.slice(0, 4)
    };
  };
})(window);
