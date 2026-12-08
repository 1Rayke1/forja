/*
  FORJA — núcleo compartilhado.

  Carregado por todas as páginas. Define o espaço de nomes global `Forja`
  (um único objeto em `window`, sem escopos globais soltos), utilitários de
  formatação, navegação entre páginas, armazenamento seguro (localStorage),
  avisos (toast) e diálogos (modal).

  Não há bundler: os arquivos são scripts clássicos carregados em ordem
  por cada página HTML. Os caminhos são relativos, para funcionar tanto na
  raiz local quanto em https://1rayke1.github.io/forja/.
*/
(function (global) {
  "use strict";

  const F = global.Forja = global.Forja || {};
  const doc = global.document;

  /* Rotas (relativas à raiz do site; cada página informa seu data-root). */
  F.ROUTES = Object.freeze({
    inicio: "index.html",
    login: "login.html",
    alimentacao: "alimentacao/index.html",
    treino: "treino/index.html",
    calistenia: "treino/calistenia.html",
    musculacao: "treino/musculacao.html",
    biblioteca: "treino/biblioteca.html",
    /*
      "Explorar" é a Biblioteca: a aba da barra inferior abre direto a lista
      de exercícios, sem tela intermediária. O antigo hub de descoberta
      continua existindo em `descobrir`.
    */
    explorar: "treino/biblioteca.html",
    descobrir: "explorar/index.html",
    atlas: "explorar/atlas.html",
    rotina: "treino/rotina.html",
    executar: "treino/executar.html",
    progresso: "progresso/index.html",
    /*
      A aba "Perfil" da barra inferior abre direto a tela de Configurações:
      não existe mais página intermediária. "perfil" permanece como alias da
      rota para links e favoritos antigos (mesmo padrão de explorar/biblioteca).
    */
    perfil: "configuracoes/index.html",
    onboarding: "onboarding/index.html",
    configuracoes: "configuracoes/index.html"
  });

  /*
    Chaves de armazenamento. Os nomes das chaves antigas são preservados:
    nenhuma chave existente mudou de nome ou de formato, e as novas
    (`goals`) são aditivas. A definição de como cada chave é lida, normalizada
    e validada fica no registro de `forja-store.js`.
  */
  F.KEYS = Object.freeze({
    legacyExercises: "forja-treino-exercicios-v1",
    history: "forja-treino-historico-v1",
    active: "forja-treino-sessao-ativa-v1",
    routines: "forja-treino-rotinas-v1",
    migration: "forja-treino-migracao-v1",
    legacyActiveArchive: "forja-treino-sessao-ativa-legada-v1",
    preserved: "forja-treino-dados-preservados-v1",
    safety: "forja-backup-seguranca-v1",
    library: "forja-treino-biblioteca-v1",
    preferences: "forja-preferencias-v1",
    appearance: "forja-aparencia-v1",
    goals: "forja-treino-metas-v1",
    rotation: "forja-treino-rotacao-v1",
    profile: "forja-perfil-v1",
    alimentacaoFavoritos: "forja-alimentacao-favoritos-v1",
    alimentacaoDespensa: "forja-alimentacao-despensa-v1",
    alimentacaoRotina: "forja-alimentacao-rotina-v1",
    alimentacaoPreferencias: "forja-alimentacao-preferencias-v1"
  });

  /* Versão publicada do aplicativo (package.json). Não é a versão do formato
     de dados: F.DATA_VERSION continua controlando migrações e backups. */
  F.APP_VERSION = "2.0.0";

  /*
    Protocolo de sincronização: contrato de transporte das ESCRITAS com o
    servidor. É independente da versão publicada do aplicativo
    (F.APP_VERSION) e do formato do conteúdo das linhas (`data.format`): só
    muda quando a maneira de gravar muda de forma incompatível. O cliente
    declara o número em cada escrita; o servidor pode recusar o que não aceita.

    NÃO é prova de autenticidade do cliente: qualquer pessoa pode enviar o
    cabeçalho. Autorização e isolamento entre contas continuam a cargo do JWT
    verificado e das políticas RLS.
  */
  F.SYNC_PROTOCOL = 1;
  F.SYNC_PROTOCOL_HEADER = "x-forja-sync-protocol";
  /* Marcador devolvido pelo servidor quando recusa o protocolo de uma escrita. */
  F.SYNC_PROTOCOL_CODE = "FJ001";
  F.SYNC_PROTOCOL_MARKER = "FORJA_SYNC_PROTOCOL_INCOMPATIBLE";
  F.SYNC_PROTOCOL_MESSAGE =
    "Não foi possível sincronizar: o servidor não aceita o protocolo de sincronização desta versão do aplicativo. " +
    "Recarregue a página para atualizar. Nada foi apagado: seus dados locais, a fila e a cópia de segurança continuam preservados.";

  /* Reconhece a recusa de protocolo em qualquer forma de erro do PostgREST. */
  F.syncProtocolIncompatible = function syncProtocolIncompatible(error) {
    if (!error || typeof error !== "object") return false;
    if (error.code === F.SYNC_PROTOCOL_CODE) return true;
    return [error.message, error.details, error.hint].some(
      value => typeof value === "string" && value.includes(F.SYNC_PROTOCOL_MARKER)
    );
  };

  /* Erro local que interrompe o envio sem descartar nada e sem nova tentativa. */
  F.syncProtocolError = function syncProtocolError() {
    return Object.assign(new Error(F.SYNC_PROTOCOL_MESSAGE), { protocol: true });
  };

  F.BACKUP_FORMAT = "forja-backup";
  F.BACKUP_VERSION = 1;
  F.MAX_BACKUP_BYTES = 5 * 1024 * 1024;
  F.HISTORY_LIMIT = 200;

  F.MODE_NAMES = Object.freeze({
    calisthenics: "Calistenia",
    weights: "Musculação"
  });

  F.MODE_DESCRIPTIONS = Object.freeze({
    calisthenics: "Treinos com peso corporal, barras e chão.",
    weights: "Treinos com cargas, halteres e máquinas."
  });

  F.MODE_PAGES = Object.freeze({
    calisthenics: "calistenia",
    weights: "musculacao"
  });

  F.SECTION_ORDER = Object.freeze(["warmup", "main", "abs", "finisher"]);

  F.SECTION_NAMES = Object.freeze({
    warmup: "Aquecimento",
    main: "Treino principal",
    abs: "Abdômen",
    finisher: "Finalizador"
  });

  /*
    Identificador opcional de demonstração visual (formato 3, aditivo).

    Fica no próprio objeto do exercício — nenhuma chave nova de armazenamento.
    É apenas um rótulo curto: a procedência, a licença e os hashes moram no
    manifesto do catálogo, nunca nos dados do usuário. O valor "none" é a
    escolha explícita "Sem demonstração".

    A validação de EXISTÊNCIA do id é feita por F.demos.resolve(): um id
    antigo ou desconhecido cai no padrão/fallback sem imagem quebrada.
  */
  F.DEMO_NONE = "none";
  F.normalizeDemoId = function normalizeDemoId(value) {
    if (value === F.DEMO_NONE) return F.DEMO_NONE;
    if (typeof value !== "string") return null;
    const clean = value.trim();
    return /^[a-z0-9][a-z0-9:_-]{0,78}$/.test(clean) ? clean : null;
  };

  /*
    Vídeo de demonstração do YouTube associado ao exercício da rotina (formato 3,
    aditivo). Fica no próprio exercício dentro da rotina — nenhuma chave nova de
    localStorage é criada, garantindo independência por rotina e compatibilidade
    com exportação/importação de backup.

    Só entram vídeos CONVENCIONAIS e HORIZONTAIS (16:9) de até 60 segundos.
    YouTube Shorts não são aceitos em nenhuma etapa: nem por pesquisa, nem por
    link colado, e nenhum recurso de zoom/corte é usado para transformar um
    vídeo vertical em horizontal.
  */
  F.YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
  F.YOUTUBE_MAX_DURATION = 60;
  /* Único enquadramento produzido hoje: o original do vídeo. */
  F.YOUTUBE_FRAMING_VALUES = Object.freeze(["original"]);
  /*
    "zoom" existiu para Shorts verticais e foi removido do produto. Continua
    sendo ACEITO na leitura de dados já salvos (rotinas e backups antigos) para
    não invalidar um treino do usuário; ao normalizar, vira "original".
  */
  F.YOUTUBE_LEGACY_FRAMING_VALUES = Object.freeze(["original", "zoom"]);
  F.YOUTUBE_ORIENTATIONS = Object.freeze(["horizontal", "vertical", "unknown"]);
  F.YOUTUBE_ORIENTATION_REQUIRED = "horizontal";
  /* #shorts, ou um link /shorts/ citado no título, descrição ou tags. */
  F.YOUTUBE_SHORTS_MARKER_RE = /(?:#shorts?\b|(?:youtube\.com|youtu\.be)\/shorts\/)/i;

  const YOUTUBE_HOSTS = Object.freeze([
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "youtu.be",
    "www.youtu.be",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com"
  ]);
  const YOUTUBE_THUMB_RE =
    /^https:\/\/(i\.ytimg\.com|img\.youtube\.com)\/vi\/[A-Za-z0-9_-]{11}\/[A-Za-z0-9_.-]+(\?[A-Za-z0-9_=&.-]*)?$/;
  const YOUTUBE_ALLOWED_KEYS = Object.freeze([
    "videoId",
    "title",
    "channelTitle",
    "durationSeconds",
    "thumbnailUrl",
    "framing"
  ]);

  F.isValidYouTubeId = function isValidYouTubeId(value) {
    return typeof value === "string" && F.YOUTUBE_ID_RE.test(value.trim());
  };

  F.parseYouTubeUrl = function parseYouTubeUrl(input) {
    if (typeof input !== "string") return null;
    const trimmed = input.trim();
    if (!trimmed) return null;

    if (F.YOUTUBE_ID_RE.test(trimmed)) {
      return { videoId: trimmed, isShort: false };
    }

    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (error) {
      return null;
    }

    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = parsed.hostname.toLowerCase();
    if (YOUTUBE_HOSTS.indexOf(host) === -1) return null;

    const pathname = parsed.pathname || "";
    if (/\/(live|playlist|channel|c|user)(\/|$)/i.test(pathname)) {
      return null;
    }

    let candidate = "";
    let isShort = false;
    if (host === "youtu.be" || host === "www.youtu.be") {
      const parts = pathname.split("/").filter(Boolean);
      if (parts.length !== 1) return null;
      candidate = parts[0];
    } else if (pathname === "/watch") {
      candidate = parsed.searchParams.get("v") || "";
    } else if (/^\/embed\/([^/?#]+)\/?$/.test(pathname)) {
      candidate = pathname.replace(/^\/embed\//, "").replace(/\/$/, "");
    } else if (/^\/shorts\/([^/?#]+)\/?$/i.test(pathname)) {
      candidate = pathname.replace(/^\/shorts\//i, "").replace(/\/$/, "");
      isShort = true;
    } else {
      return null;
    }

    if (!F.YOUTUBE_ID_RE.test(candidate)) return null;
    return { videoId: candidate, isShort };
  };

  F.parseIsoDurationSeconds = function parseIsoDurationSeconds(iso) {
    if (typeof iso !== "string") return null;
    const match = iso.trim().match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
    if (!match) return null;
    const hours = Number(match[1] || 0);
    const minutes = Number(match[2] || 0);
    const seconds = Number(match[3] || 0);
    const total = hours * 3600 + minutes * 60 + seconds;
    return total > 0 ? total : null;
  };

  F.isValidYouTubeVideoShape = function isValidYouTubeVideoShape(value) {
    if (!F.isPlainObject(value)) return false;
    const keys = Object.keys(value);
    if (keys.some(key => YOUTUBE_ALLOWED_KEYS.indexOf(key) === -1)) return false;
    if (typeof value.videoId !== "string" || !F.YOUTUBE_ID_RE.test(value.videoId)) {
      return false;
    }
    if (value.title !== undefined &&
        (typeof value.title !== "string" || value.title.length > 200)) {
      return false;
    }
    if (value.channelTitle !== undefined &&
        (typeof value.channelTitle !== "string" || value.channelTitle.length > 160)) {
      return false;
    }
    if (value.durationSeconds !== undefined && value.durationSeconds !== null) {
      const dur = Number(value.durationSeconds);
      if (!Number.isInteger(dur) || dur < 1 || dur > F.YOUTUBE_MAX_DURATION) {
        return false;
      }
    }
    if (value.thumbnailUrl !== undefined &&
        value.thumbnailUrl !== "" &&
        (typeof value.thumbnailUrl !== "string" || !YOUTUBE_THUMB_RE.test(value.thumbnailUrl))) {
      return false;
    }
    if (value.framing !== undefined &&
        F.YOUTUBE_LEGACY_FRAMING_VALUES.indexOf(value.framing) === -1) {
      return false;
    }
    return true;
  };

  F.normalizeYouTubeVideo = function normalizeYouTubeVideo(raw) {
    if (!F.isPlainObject(raw)) return null;
    const videoId = typeof raw.videoId === "string" ? raw.videoId.trim() : "";
    if (!F.YOUTUBE_ID_RE.test(videoId)) return null;

    let durationSeconds = null;
    if (raw.durationSeconds !== undefined && raw.durationSeconds !== null && raw.durationSeconds !== "") {
      const dur = Number(raw.durationSeconds);
      if (!Number.isFinite(dur) || Math.round(dur) < 1 || Math.round(dur) > F.YOUTUBE_MAX_DURATION) {
        return null;
      }
      durationSeconds = Math.round(dur);
    }

    if (raw.framing !== undefined &&
        raw.framing !== null &&
        raw.framing !== "" &&
        F.YOUTUBE_LEGACY_FRAMING_VALUES.indexOf(raw.framing) === -1) {
      return null;
    }

    /*
      "zoom" (herança dos Shorts) é aceito na leitura, mas nunca reproduzido:
      todo vídeo normalizado volta ao enquadramento original.
    */
    const framing = "original";
    const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 160) : "";
    const channelTitle = typeof raw.channelTitle === "string"
      ? raw.channelTitle.trim().slice(0, 120)
      : "";
    const rawThumb = typeof raw.thumbnailUrl === "string" ? raw.thumbnailUrl.trim() : "";
    const thumbnailUrl = YOUTUBE_THUMB_RE.test(rawThumb)
      ? rawThumb
      : "https://i.ytimg.com/vi/" + videoId + "/mqdefault.jpg";

    return Object.assign(
      {
        videoId,
        title,
        channelTitle,
        thumbnailUrl,
        framing
      },
      durationSeconds ? { durationSeconds } : {}
    );
  };

  /* ------------------------------------------------------------------ */
  /* Shorts: detecção e exigência de orientação horizontal confirmada     */
  /* ------------------------------------------------------------------ */

  /* Marcador textual de Short (#shorts ou link /shorts/ em título/descrição/tags). */
  F.hasYouTubeShortsMarker = function hasYouTubeShortsMarker(...texts) {
    return texts.some(text => typeof text === "string" && F.YOUTUBE_SHORTS_MARKER_RE.test(text));
  };

  /* Um link /shorts/ é reconhecido só pelo endereço, sem depender da API. */
  F.isYouTubeShortsUrl = function isYouTubeShortsUrl(input) {
    const parsed = F.parseYouTubeUrl(input);
    return Boolean(parsed && parsed.isShort);
  };

  /*
    Amostras de miniatura com largura/altura numéricas, na ordem de qualidade.
    Vídeos convencionais devolvem a escada padrão do YouTube (120x90, 320x180,
    480x360, 640x480, 1280x720 — sempre mais larga do que alta); Shorts devolvem
    miniaturas verticais.
  */
  F.youtubeThumbnailSamples = function youtubeThumbnailSamples(thumbnails) {
    if (!F.isPlainObject(thumbnails)) return [];
    const samples = [];
    ["maxres", "standard", "high", "medium", "default"].forEach(key => {
      const thumb = thumbnails[key];
      if (!F.isPlainObject(thumb)) return;
      const width = Number(thumb.width);
      const height = Number(thumb.height);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
      samples.push({ key, width, height, ratio: width / height });
    });
    return samples;
  };

  /*
    Confirmação exigida antes de oferecer um vídeo para seleção: só um vídeo
    explicitamente horizontal passa. Sem o campo `orientation`, com orientação
    "vertical"/"unknown", com marcador de Short ou com qualquer miniatura mais
    alta do que larga, o resultado é recusado — nada de "talvez".
  */
  F.isConfirmedHorizontalVideo = function isConfirmedHorizontalVideo(value) {
    if (!F.isPlainObject(value)) return false;
    if (value.orientation !== F.YOUTUBE_ORIENTATION_REQUIRED) return false;
    if (F.hasYouTubeShortsMarker(value.title, value.description, value.channelTitle)) return false;

    const samples = F.youtubeThumbnailSamples(value.thumbnails);
    if (samples.some(sample => sample.ratio < 1)) return false;

    const width = Number(value.width);
    const height = Number(value.height);
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
      if (height > width) return false;
    }

    const duration = Number(value.durationSeconds);
    if (Number.isFinite(duration) && duration > 0 && duration > F.YOUTUBE_MAX_DURATION) return false;

    return F.isValidYouTubeId(value.videoId);
  };

  /*
    Como o exercício é medido. É orthogonal a `type` (que diz se a meta é por
    repetição ou por tempo) e define quais campos de registro aparecem durante
    a execução e o que entra no cálculo de volume.
  */
  F.MEASURE_NAMES = Object.freeze({
    reps: "Repetições",
    load: "Carga e repetições",
    time: "Tempo",
    distance: "Distância",
    mixed: "Livre"
  });

  F.UNITS = Object.freeze({
    distance: ["m", "km"],
    load: ["kg", "lb"]
  });

  /* Estado compartilhado entre módulos (carregado do armazenamento). */
  F.state = {
    legacyExercises: { calisthenics: [], weights: [] },
    legacyExercisesCorrupt: false,
    routines: { calisthenics: [], weights: [] },
    history: [],
    activeWorkout: null,
    library: { calisthenics: [], weights: [] },
    preferences: { soundOnRest: true, vibrateOnRest: true },
    appearance: { theme: "default", reducedMotion: false },
    goals: null,
    rotation: null,
    profile: null,
    alimentacaoFavoritos: [],
    alimentacaoDespensa: [],
    alimentacaoRotina: null,
    alimentacaoPreferencias: null,
    /* Metadados por chave: existia, estava corrompido, perdeu itens. */
    storageInfo: {},
    bootNotices: [],
    lastExportAt: null
  };

  /* Utilitários gerais */

  F.isPlainObject = function isPlainObject(value) {
    return value !== null &&
      typeof value === "object" &&
      !Array.isArray(value);
  };

  F.cloneData = function cloneData(value) {
    if (value === undefined || value === null) return value;
    return JSON.parse(JSON.stringify(value));
  };

  F.createId = function createId(prefix = "id") {
    return prefix + "-" + Date.now().toString(36) + "-" +
      Math.random().toString(36).slice(2, 9);
  };

  F.clampInteger = function clampInteger(value, min, max, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, Math.round(number)));
  };

  F.escapeHtml = function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  };

  F.byId = function byId(id) {
    return doc.getElementById(id);
  };

  /* Formata segundos como MM:SS (ou HH:MM:SS a partir de 1 hora). */
  F.formatClock = function formatClock(totalSeconds) {
    const seconds = Math.max(0, Math.floor(totalSeconds || 0));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;

    if (hours > 0) {
      return String(hours).padStart(2, "0") + ":" +
        String(minutes).padStart(2, "0") + ":" +
        String(remainder).padStart(2, "0");
    }

    return String(minutes).padStart(2, "0") + ":" +
      String(remainder).padStart(2, "0");
  };

  F.formatRest = function formatRest(seconds) {
    const value = Math.max(0, Number(seconds) || 0);
    if (value === 0) return "Sem descanso";
    if (value < 60) return value + " s";

    const minutes = Math.floor(value / 60);
    const remainder = value % 60;
    return remainder
      ? minutes + " min " + remainder + " s"
      : minutes + " min";
  };

  F.formatRestValue = function formatRestValue(seconds) {
    const value = Math.max(0, Math.floor(Number(seconds) || 0));
    if (value < 60) return value + " s";
    const minutes = Math.floor(value / 60);
    const remainder = value % 60;
    return remainder ? minutes + "m " + remainder + "s" : minutes + "m";
  };

  F.formatPlanned = function formatPlanned(exercise) {
    if (!exercise) return "—";
    if (exercise.type === "duration") {
      return F.formatRestValue(Number(exercise.duration) || 0);
    }
    return exercise.reps || "—";
  };

  F.formatExerciseMeta = function formatExerciseMeta(exercise) {
    const amount = exercise.type === "duration"
      ? F.formatRestValue(exercise.duration)
      : (exercise.reps || "—") + " reps";
    return exercise.sets + " × " + amount;
  };

  F.formatDurationLong = function formatDurationLong(ms) {
    const totalSeconds = Math.floor((Number(ms) || 0) / 1000);
    return F.formatClock(totalSeconds);
  };

  F.pluralize = function pluralize(count, singular, plural) {
    const value = Number(count) || 0;
    return value + " " + (value === 1 ? singular : plural);
  };

  /*
    Texto do que falta para uma meta semanal. Verbo e unidade concordam com o
    número: "Falta 1 série", "Faltam 3 séries", "Falta 1 treino", "Faltam 45 min".
    A mesma função é usada na Home e no Progresso.
  */
  F.formatGoalRemaining = function formatGoalRemaining(item) {
    const remaining = Math.max(0, Math.round(Number(item && item.remaining) || 0));
    const verb = remaining === 1 ? "Falta " : "Faltam ";
    const unit = item && item.unit;

    if (unit === "sessions") return verb + F.pluralize(remaining, "treino", "treinos");
    if (unit === "sets") return verb + F.pluralize(remaining, "série", "séries");
    if (unit === "minutes") return verb + remaining + " min";
    return verb + remaining;
  };

  /* Número com separador de milhar pt-BR, sem casas quando é inteiro. */
  F.formatNumber = function formatNumber(value, digits) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "—";

    return number.toLocaleString("pt-BR", {
      minimumFractionDigits: 0,
      maximumFractionDigits: digits === undefined ? (Number.isInteger(number) ? 0 : 1) : digits
    });
  };

  /* Quilogramas: só faz sentido quando o valor é numérico. */
  F.formatKg = function formatKg(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "—";
    return F.formatNumber(number, 2) + " kg";
  };

  F.formatDistance = function formatDistance(meters) {
    const number = Number(meters);
    if (!Number.isFinite(number) || number <= 0) return "—";

    if (number < 1000) return F.formatNumber(Math.round(number)) + " m";
    return F.formatNumber(number / 1000, 2) + " km";
  };

  /* Minutos inteiros a partir de milissegundos (usado em metas e resumos). */
  F.minutesFromMs = function minutesFromMs(ms) {
    const value = Number(ms) || 0;
    return Math.round(value / 60000);
  };

  F.formatMinutes = function formatMinutes(minutes) {
    const value = Math.round(Number(minutes) || 0);
    if (value < 60) return value + (value === 1 ? " min" : " min");
    const hours = Math.floor(value / 60);
    const rest = value % 60;
    return rest ? hours + " h " + rest + " min" : hours + " h";
  };

  /* "hoje", "ontem", "há 3 dias" — nunca uma data futura disfarçada. */
  F.relativeDayText = function relativeDayText(date, today) {
    const base = today || new Date();
    const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const now = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    const days = Math.round((now - target) / 86400000);

    if (days === 0) return "hoje";
    if (days === 1) return "ontem";
    if (days > 1) return "há " + days + " dias";
    if (days === -1) return "amanhã";
    return "em " + Math.abs(days) + " dias";
  };

  F.dateKey = function dateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  F.formatDate = function formatDate(date, options = {}) {
    return date.toLocaleDateString("pt-BR", options);
  };

  F.parseDateKey = function parseDateKey(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
    return new Date(
      Number(value.slice(0, 4)),
      Number(value.slice(5, 7)) - 1,
      Number(value.slice(8, 10))
    );
  };

  /*
    Rola até um elemento respeitando "reduzir movimento". O bloco padrão é
    "nearest" (rola o mínimo necessário); quem precisa de outro alinhamento
    passa `block`, como o painel de descanso, que reserva espaço para a barra
    inferior e para o toast via `scroll-margin`.
  */
  F.safeScrollIntoView = function safeScrollIntoView(element, options = {}) {
    if (!element || typeof element.scrollIntoView !== "function") return;

    let behavior = options.behavior === "auto" || options.behavior === "smooth"
      ? options.behavior
      : "smooth";

    if (F.state && F.state.appearance && F.state.appearance.reducedMotion === true) {
      behavior = "auto";
    }
    if (typeof global.matchMedia === "function") {
      try {
        if (global.matchMedia("(prefers-reduced-motion: reduce)").matches) behavior = "auto";
      } catch (error) {
        // matchMedia indisponível: segue com a rolagem suave.
      }
    }

    try {
      element.scrollIntoView({ behavior, block: options.block || "nearest" });
    } catch (error) {
      // Navegadores antigos podem não aceitar opções.
    }
  };

  F.scrollPageToTop = function scrollPageToTop() {
    try {
      doc.documentElement.scrollTop = 0;
      doc.body.scrollTop = 0;
    } catch (error) {
      // Ambiente sem layout: nada a fazer.
    }
  };

  /* Rotas e navegação */

  /*
    Monta o caminho de uma página a partir da raiz do site. A página informa
    sua profundidade em <body data-root="../">, por isso os links funcionam
    tanto em /forja/ quanto em qualquer subpasta.
  */
  F.url = function url(name, params) {
    const root = (doc.body && doc.body.getAttribute("data-root")) || "";
    let target = root + (F.ROUTES[name] || name);

    if (params) {
      const query = new URLSearchParams(params).toString();
      if (query) target += "?" + query;
    }

    return target;
  };

  F.modalityUrl = function modalityUrl(modality) {
    return F.url(F.MODE_PAGES[modality] || "treino");
  };

  /*
    Resolve a URL de um endpoint de backend (/api/*).

    - Se o site está hospedado na Netlify de produção
      (prismatic-parfait-be3644.netlify.app), usa caminhos relativos — a
      Netlify os redireciona para /.netlify/functions/*.
    - Se está no GitHub Pages (1rayke1.github.io/forja/), em localhost,
      file:// ou qualquer outro host estático, aponta para a URL absoluta do
      backend de produção da Netlify. Isso evita que chamadas como
      /api/workout-plan ou /api/youtube-search sejam resolvidas contra o host
      estático do Pages (que não executa funções e serviria /forja/api/...).

    O valor pode ser sobrescrito em desenvolvimento com
    `window.FORJA_API_BASE` antes do carregamento dos scripts.
  */
  F.apiUrl = function apiUrl(path) {
    const cleanPath = path.replace(/^\/+/, "");
    // Sobrescrita explícita para desenvolvimento/testes:
    //   window.FORJA_API_BASE = "http://localhost:8888"  → absoluta
    //   window.FORJA_API_BASE = ""                        → mesmo host (caminho relativo /)
    if (global.FORJA_API_BASE != null) {
      const base = String(global.FORJA_API_BASE).replace(/\/$/, "");
      return base ? base + "/" + cleanPath : "/" + cleanPath;
    }

    const host = (global.location && global.location.hostname) || "";
    const isNetlifyProd = host === "prismatic-parfait-be3644.netlify.app";
    // No domínio de teste jsdom (harness) usamos caminhos relativos para que os
    // interceptores de fetch do teste funcionem como no domínio da Netlify.
    const isTestHarness = host === "forja.test";
    if (isNetlifyProd || isTestHarness) {
      return "/" + cleanPath;
    }
    return "https://prismatic-parfait-be3644.netlify.app/" + cleanPath;
  };

  /*
    Navegação real entre páginas: um link programático, clicado pelo próprio
    navegador. Assim o comportamento é idêntico ao de um link comum.
  */
  F.navigate = function navigate(href) {
    const anchor = doc.createElement("a");
    anchor.href = href;
    anchor.hidden = true;
    doc.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  /* Mensagens/rascunhos também são separados por UID depois da autenticação. */
  F.tabStorage = function tabStorage() {
    return F.authData ? F.authData.session : global.sessionStorage;
  };

  /* Mensagens que sobrevivem à navegação para outra página (sessionStorage). */
  F.flash = function flash(message, tone = "info") {
    try {
      F.tabStorage().setItem("forja-flash", JSON.stringify({
        message: String(message),
        tone
      }));
    } catch (error) {
      // Modo privado sem sessionStorage: o aviso simplesmente não aparece.
    }
  };

  F.consumeFlash = function consumeFlash() {
    let raw = null;

    try {
      raw = F.tabStorage().getItem("forja-flash");
      F.tabStorage().removeItem("forja-flash");
    } catch (error) {
      return null;
    }

    if (!raw) return null;

    try {
      const parsed = JSON.parse(raw);
      return F.isPlainObject(parsed) ? parsed : null;
    } catch (error) {
      return null;
    }
  };

  /*
    Armazenamento: a leitura, a escrita e o arquivamento de conteúdo inválido
    moram em `forja-store.js` (carregado logo depois deste arquivo). Os nomes
    `F.parseStorageValue`, `F.saveJSON`, `F.removeStorageKey`,
    `F.archivePreservedValue` e `F.recordMigration` continuam os mesmos, mas
    são definidos ali — este núcleo não conhece mais o meio de persistência.
  */

  /* Avisos (toast) */

  let toastTimeoutId = null;

  F.showToast = function showToast(message, tone = "info", duration = 3400) {
    const toast = F.byId("toast");
    if (!toast) return;

    if (toastTimeoutId) {
      clearTimeout(toastTimeoutId);
      toastTimeoutId = null;
    }

    toast.textContent = message;
    toast.classList.toggle("error", tone === "error");
    toast.hidden = false;

    toastTimeoutId = global.setTimeout(() => {
      toast.hidden = true;
      toastTimeoutId = null;
    }, duration);
  };

  /* Diálogos modais (Promise com a ação escolhida) */

  let openModalState = null;

  function closeOpenModal(result) {
    if (!openModalState) return;

    const state = openModalState;
    openModalState = null;

    doc.removeEventListener("keydown", state.keyHandler);
    if (state.backdrop && state.backdrop.parentNode) {
      state.backdrop.parentNode.removeChild(state.backdrop);
    }
    doc.body.classList.remove("modal-open");

    if (state.lastFocused && typeof state.lastFocused.focus === "function") {
      try {
        state.lastFocused.focus();
      } catch (error) {
        // Elemento pode ter saído do documento.
      }
    }

    state.resolve(result);
  }

  F.closeOpenModal = closeOpenModal;

  function collectModalValues(backdrop, fields) {
    const values = {};
    fields.forEach(field => {
      const input = backdrop.querySelector('[data-modal-field="' + field.id + '"]');

      if (!input) {
        values[field.id] = "";
        return;
      }

      values[field.id] = field.type === "checkbox" ? input.checked : input.value;
    });
    return values;
  }

  function renderModalErrors(backdrop, fields, errors) {
    fields.forEach(field => {
      const holder = backdrop.querySelector('[data-modal-error="' + field.id + '"]');
      const input = backdrop.querySelector('[data-modal-field="' + field.id + '"]');
      const message = errors && errors[field.id] ? String(errors[field.id]) : "";

      if (holder) {
        holder.textContent = message;
        holder.hidden = !message;
      }

      if (input) {
        input.setAttribute("aria-invalid", message ? "true" : "false");
      }
    });
  }

  function buildModalField(field) {
    const wrapper = doc.createElement("div");
    const isCheck = field.type === "checkbox";

    wrapper.className = "modal-field" + (isCheck ? " modal-field-check" : "");

    const inputId = "modal-field-" + field.id;
    let input;

    if (field.type === "select") {
      input = doc.createElement("select");
      (field.options || []).forEach(option => {
        const item = doc.createElement("option");
        item.value = option.value;
        item.textContent = option.label;
        if (String(option.value) === String(field.value)) item.selected = true;
        input.appendChild(item);
      });
    } else if (field.type === "textarea") {
      input = doc.createElement("textarea");
      input.rows = field.rows || 3;
      input.maxLength = field.maxlength || 300;
      input.value = field.value || "";
      input.placeholder = field.placeholder || "";
    } else if (isCheck) {
      input = doc.createElement("input");
      input.type = "checkbox";
      input.checked = Boolean(field.value);
    } else {
      input = doc.createElement("input");
      input.type = field.type || "text";
      input.value = field.value || "";
      input.maxLength = field.maxlength || (field.type === "number" ? undefined : 120);
      input.placeholder = field.placeholder || "";

      if (field.type === "number") {
        if (field.min !== undefined) input.min = field.min;
        if (field.max !== undefined) input.max = field.max;
        if (field.step !== undefined) input.step = field.step;
        input.inputMode = "decimal";
      }
    }

    input.id = inputId;
    input.setAttribute("data-modal-field", field.id);
    if (field.autocomplete) input.autocomplete = field.autocomplete;
    if (field.required) input.required = true;

    const label = doc.createElement("label");
    label.className = "field-label";
    label.htmlFor = inputId;
    label.textContent = field.label || "";

    if (isCheck) {
      const row = doc.createElement("label");
      row.className = "check-row";
      row.htmlFor = inputId;
      const text = doc.createElement("span");
      text.textContent = field.label || "";
      row.append(input, text);
      wrapper.appendChild(row);
    } else {
      if (field.label) wrapper.appendChild(label);
      wrapper.appendChild(input);
    }

    const describedBy = [];

    if (field.hint) {
      const hint = doc.createElement("p");
      hint.className = "field-hint";
      hint.id = inputId + "-hint";
      hint.textContent = field.hint;
      wrapper.appendChild(hint);
      describedBy.push(hint.id);
    }

    const error = doc.createElement("p");
    error.className = "field-error";
    error.id = inputId + "-error";
    error.setAttribute("data-modal-error", field.id);
    error.setAttribute("role", "status");
    error.hidden = true;
    wrapper.appendChild(error);
    describedBy.push(error.id);

    input.setAttribute("aria-describedby", describedBy.join(" "));

    return { wrapper, input };
  }

  F.showModal = function showModal(options) {
    if (openModalState) {
      closeOpenModal({ action: "cancel", values: {} });
    }

    const settings = {
      title: "Confirmar",
      message: "",
      details: null,
      fields: [],
      actions: [
        { id: "cancel", label: "Cancelar", className: "secondary-button" }
      ],
      validate: null,
      submitActions: null,
      dismissible: true,
      ...options
    };

    return new Promise(resolve => {
      const backdrop = doc.createElement("div");
      backdrop.className = "modal-backdrop";

      const card = doc.createElement("div");
      card.className = "modal-card";
      card.setAttribute("role", "dialog");
      card.setAttribute("aria-modal", "true");
      card.setAttribute("aria-labelledby", "modal-title");

      const title = doc.createElement("h2");
      title.id = "modal-title";
      title.textContent = settings.title;
      card.appendChild(title);

      if (settings.message) {
        const message = doc.createElement("p");
        message.className = "modal-message";
        message.textContent = settings.message;
        card.appendChild(message);
      }

      if (settings.details) {
        card.appendChild(settings.details);
      }

      const fieldInputs = [];
      settings.fields.forEach(field => {
        const built = buildModalField(field);
        card.appendChild(built.wrapper);
        fieldInputs.push(built.input);

        if (typeof field.onChange === "function") {
          built.input.addEventListener("input", () => {
            field.onChange(collectModalValues(backdrop, settings.fields), built.input);
          });
          built.input.addEventListener("change", () => {
            field.onChange(collectModalValues(backdrop, settings.fields), built.input);
          });
        }
      });

      const actions = doc.createElement("div");
      actions.className = "modal-actions";

      /*
        `validate` mantém o diálogo aberto quando algo está errado, mostrando o
        motivo em cada campo — em vez de fechar e devolver o usuário para a
        página com um aviso que já desapareceu.
      */
      function attempt(actionId, label) {
        const values = collectModalValues(backdrop, settings.fields);
        const mustValidate = typeof settings.validate === "function" &&
          (!settings.submitActions || settings.submitActions.indexOf(actionId) !== -1);

        if (mustValidate) {
          const outcome = settings.validate(values) || {};
          if (outcome.ok === false) {
            renderModalErrors(backdrop, settings.fields, outcome.errors || {});
            const firstBad = settings.fields.find(field => outcome.errors && outcome.errors[field.id]);
            const focusTarget = firstBad
              ? backdrop.querySelector('[data-modal-field="' + firstBad.id + '"]')
              : null;
            if (focusTarget) focusTarget.focus();
            if (outcome.message) F.showToast(outcome.message, "error", 4200);
            return;
          }
        }

        closeOpenModal({ action: actionId, values });
      }

      settings.actions.forEach(action => {
        const button = doc.createElement("button");
        button.type = "button";
        button.className = action.className || "secondary-button";
        button.textContent = action.label;
        button.setAttribute("data-modal-action", action.id);

        button.addEventListener("click", () => {
          attempt(action.id, action.label);
        });

        actions.appendChild(button);
      });

      card.appendChild(actions);
      backdrop.appendChild(card);

      const keyHandler = event => {
        if (event.key === "Escape" && settings.dismissible) {
          event.preventDefault();
          closeOpenModal({ action: "cancel", values: collectModalValues(backdrop, settings.fields) });
          return;
        }

        if (event.key === "Tab") {
          const focusable = Array.from(card.querySelectorAll(
            "button, input, select, textarea, [tabindex]:not([tabindex='-1'])"
          )).filter(element => !element.disabled);

          if (focusable.length === 0) return;

          const first = focusable[0];
          const last = focusable[focusable.length - 1];

          if (event.shiftKey && doc.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && doc.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      };

      if (settings.dismissible) {
        backdrop.addEventListener("mousedown", event => {
          if (event.target === backdrop) {
            closeOpenModal({ action: "cancel", values: collectModalValues(backdrop, settings.fields) });
          }
        });
      }

      openModalState = {
        backdrop,
        resolve,
        keyHandler,
        lastFocused: doc.activeElement
      };

      F.byId("modal-root").appendChild(backdrop);
      doc.body.classList.add("modal-open");
      doc.addEventListener("keydown", keyHandler);

      const preferredAction = settings.actions.find(action => action.id !== "cancel");
      const preferredButton = preferredAction
        ? actions.querySelector('[data-modal-action="' + preferredAction.id + '"]')
        : actions.querySelector("button");

      if (fieldInputs.length > 0) {
        const first = fieldInputs[0];
        first.focus({ preventScroll: true });
        /* `select()` só existe em campo de texto: select e checkbox não têm. */
        if (typeof first.select === "function") first.select();
      } else if (preferredButton) {
        preferredButton.focus({ preventScroll: true });
      }
      card.scrollTop = 0;
    });
  };

  /* Elemento de confirmação simples de uma ação destrutiva ou informativa. */
  F.showNotice = function showNotice(title, message) {
    return F.showModal({
      title,
      message,
      actions: [
        { id: "close", label: "Fechar", className: "secondary-button" }
      ]
    });
  };

  /* Registro das páginas: cada módulo adiciona a função de inicialização da sua. */
  F.pages = {};

  /* Um único ponto de entrada para ler o nome da página atual. */
  F.pageName = function pageName() {
    return (doc.body && doc.body.getAttribute("data-page")) || "";
  };
})(window);
