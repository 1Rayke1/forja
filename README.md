# FORJA

Aplicativo estático multipágina de treinos, calendário e missões, com acesso
**obrigatório por Google via Supabase Auth** (PKCE). Não há senha própria,
modo visitante nem autenticação anônima. O perfil guiado continua obrigatório.

O cache local e as operações pendentes pertencem ao UID verificado. O FORJA
recupera os dados do Supabase antes do onboarding e sincroniza alterações e
exclusões com o JWT da conta. Aguarde **Sincronizado** antes de limpar o navegador.
Veja [persistência e homologação](docs/persistencia.md). Continue exportando backups.
O isolamento remoto depende do JWT do usuário e do RLS existente, não do guard
da interface. HTML/JS estáticos são públicos; armazenamento local não é criptografia.

GitHub Pages sob `/forja/` e Netlify continuam suportados. O preparo do artefato
injeta somente a configuração pública por variáveis de ambiente. Confira
[`docs/autenticacao-google.md`](docs/autenticacao-google.md) para variáveis,
redirects, recuperação e homologação manual, e
[`docs/entrega-google-auth.md`](docs/entrega-google-auth.md) para a entrega/testes.

## Executar

Requer Node.js **22 ou superior**. Configure no ambiente (não em arquivos
versionados) `FORJA_SUPABASE_URL` e `FORJA_SUPABASE_ANON_KEY`, conforme
`.env.example`. A chave deve ser **publishable/anon**, nunca uma chave privada.
O build não carrega `.env` automaticamente: disponibilize as variáveis pelo seu
shell ou pelo provedor de hospedagem.

```sh
npm ci
npm run build           # gera .site-publish com configuração pública; falha se ausente/inválida
npm run serve           # http://localhost:8080/ — serve apenas .site-publish, não o repositório
npm test                # regressão + Auth/config: SDK real, serviços simulados; zero SQL
npm run test:auth:e2e    # Chromium: login, sessão, contas, legado e recuperação simulados
npm run test:e2e         # Chromium: regressão multipágina sob /forja/, Auth HTTP simulado
npm run test:cloud:protocol      # protocolo de sincronização: cliente compatível, antigo, recusa e preservação
npm run test:cloud:protocol:e2e  # Chromium: cabeçalho nas escritas (preflight CORS) e recusa com instrução
npm run test:cloud:protocol:sql  # SQL dos triggers em PostgreSQL isolado; sem banco, marca PENDENTE
```

Os testes não precisam de credenciais reais e **não homologam Google nem RLS
remotos**. O fonte mantém a chave vazia de propósito; abrir o repositório sem
preparar a configuração não libera acesso. A publicação exige aprovação
separada; não é feita pelos comandos de teste/build acima.

IA real e pesquisa de vídeos por API continuam opcionais e usam Netlify
Functions (veja `docs/planejamento-inteligente.md`, `docs/videos-youtube.md` e
`docs/backend-e-cors.md`). A pesquisa requer `YOUTUBE_API_KEY` no ambiente
privado do backend, nunca no frontend. Sem essas Functions, após autenticar com
Google, o app mantém o plano local, os vídeos oficiais e as ilustrações.

## Alimentação

A tela `alimentacao/index.html` faz parte do casco do app: mesma autenticação,
barra inferior, backup, sincronização e tema das demais páginas. A navegação
inferior é Início, Treino, **Alimentação**, Metas e Perfil; o Explorar continua
acessível na tela Início (atalho para a Biblioteca e links para o hub/atlas).

Toda a funcionalidade roda sem serviços externos: a biblioteca de receitas,
as substituições e as dicas moram em `assets/js/forja-alimentacao-dados.js`.
Os cálculos nutricionais ficam indisponíveis enquanto não houver referências
confiáveis verificadas por alimento e unidade. Busca por nome/categoria,
despensa, orçamento, substituições, rotina semanal, favoritos e planos são
implementados em `assets/js/forja-alimentacao.js`. Custos são **indicativos**,
não preços de mercado.

Favoritos, ingredientes em casa, rotina e preferências de orçamento usam
chaves aditivas (`forja-alimentacao-*-v1`), registradas em
`assets/js/forja-alimentacao-store.js`. Elas entram no backup e na nuvem como
qualquer outro dado da conta; abrir a tela não cria chaves.

## Ilustrações de exercícios

As demonstrações visuais usam um subconjunto do catálogo livre da RepDB.

> **Exercise data by [RepDB (repdb.co)](https://repdb.co)** — usado sob a
> [RepDB Free Tier License v1.0](assets/demonstracoes/LICENSE-DATA.md), com
> atribuição visível. © 2026 Sergei Argutin (RepDB).

- Procedência, restrições e hashes: [`assets/demonstracoes/NOTICE.md`](assets/demonstracoes/NOTICE.md)
  e [`assets/demonstracoes/manifest.json`](assets/demonstracoes/manifest.json).
- Mapeamento, status (`exact`/`review`/`none`) e revisões visuais:
  [`docs/demonstracoes-revisao.md`](docs/demonstracoes-revisao.md).
- Créditos completos: [`docs/creditos-repdb.md`](docs/creditos-repdb.md).

```sh
node tools/sincronizar-repdb.mjs --check   # valida hashes, tamanho e bundle
```

Ferramenta de revisão visual: `tools/revisao-demonstracoes.html` (abrir por
HTTP, não `file://`). Nenhuma imagem de `premium-samples/`, nenhuma fonte
externa e nenhum processamento por IA generativa foram usados. Observação de
procedência: o próprio RepDB declara que as ilustrações foram criadas com
ferramentas de IA sob encomenda; o FORJA apenas as copia, sem derivação
generativa.

A figura anatômica do atlas é um recurso separado, com aviso próprio em
`assets/anatomia/NOTICE.md`.

## Demonstrações dos exercícios

O FORJA **não tem personagens 3D**: não existe modelo, rig, clipe, visualizador
nem dependência 3D no repositório.

As demonstrações reais de execução funcionam por incorporação oficial do YouTube
no modo de privacidade aprimorada (`youtube-nocookie.com`), em container `16:9`
horizontal, sem reprodução automática, com controles visíveis e **sempre sem
áudio** (`mute=1`):

- **Vídeos oficiais**: 26 tutoriais curtos (até 60 s, `16:9`, enquadramento
  original) mapeados em `assets/js/forja-videos-dados.js`. Não são substituídos
  pela pesquisa.
- **Treinos personalizados**: no editor de rotinas (`treino/rotina.html`), o
  botão **"Procurar vídeo"** abre um modal com o exercício identificado, campo de
  pesquisa por nome/termo relacionado, resultados com título, miniatura, canal e
  duração, prévia `16:9` silenciosa e os botões **Visualizar**, **Cancelar** e
  **Confirmar vídeo**. A escolha vale somente para aquele treino.
- **Pesquisa via YouTube Data API v3**: feita exclusivamente pelo proxy
  `netlify/functions/youtube-search.mjs` (rota `/api/youtube-search`), que guarda
  `YOUTUBE_API_KEY` no ambiente do backend, aplica cache, controla a quota diária
  e trata erros. Nenhuma chave existe no JavaScript público. Detalhes,
  configuração externa pendente e limitações em
  [`docs/videos-youtube.md`](docs/videos-youtube.md).
- **Somente vídeos convencionais horizontais**: YouTube Shorts **não** são
  aceitos — nem nos resultados, nem por link colado — e o antigo ajuste de "zoom
  e corte 16:9" foi removido. Um vídeo cuja orientação horizontal não puder ser
  confirmada não é oferecido para seleção.
- **Fallback automático**: quando um exercício ainda não possui vídeo ou o
  vídeo está indisponível/removido, o FORJA exibe automaticamente a ilustração
  de referência da RepDB com aviso discreto (`"Vídeo de demonstração ainda não
  disponível"`). Nenhum vídeo do YouTube é baixado ou salvo no repositório.

### Proibido: vídeo renderizado a partir de personagem 3D

Nenhum vídeo gerado por Blender/Cycles, manequim, retarget de mocap ou
renderizador 3D pode entrar em `assets/videos/exercicios/`. A regra é verificada
automaticamente em três pontos:

| Verificação | Onde |
| --- | --- |
| Nenhum arquivo de vídeo (`mp4`, `webm`, `mov`, `m4v`, `ogv`) pode existir sem estar listado no manifesto | `tests/exercicio-apresentacao.test.mjs` |
| O pacote publicado é montado a partir do manifesto e recusa vídeo órfão | `tools/preparar-site.sh` |
| A pasta de vídeos deve conter apenas `README.md` e `manifest.json` enquanto não houver vídeo aprovado | `tests/exercicio-apresentacao.test.mjs` |

Na remoção do sistema 3D (2026-11) foram apagados **4 MP4** renderizados em
Blender/Cycles a partir do personagem 3D masculino — dois do piloto abdominal
(16:9 e 9:16) em `avaliacao-piloto-3d/midia/` e duas cópias idênticas em
`docs/validacao-3d/piloto-abdominal-masculino/`. O relatório completo está em
[`docs/remocao-sistema-3d.md`](docs/remocao-sistema-3d.md).

## Documentação

- `docs/autenticacao-google.md` — Google/PKCE, configuração pública, redirects, isolamento e recuperação sem SQL.
- `docs/protocolo-sincronizacao.md` — protocolo de sincronização das escritas, rollout em etapas e SQL preparado (não aplicado).
- `docs/entrega-google-auth.md` — escopo reconstruído da main, arquivos, resultados dos testes e pendências reais.
- `docs/videos-youtube.md` — vídeos de demonstração, pesquisa via YouTube Data API v3, segurança da chave, exclusão de Shorts e quota.
- `docs/forja-rotinas-e-backup.md` — formato de dados, migração e backup JSON.
- `docs/catalogo-exercicios.md` — catálogo central, critérios editoriais, distribuição e compatibilidade de IDs.
- `docs/youtube-exercicios.md` — administração segura, Netlify Blobs, revisão e player de demonstrações YouTube.
- `docs/fotografias-exercicios.md` — contrato de fotos do catálogo (nenhuma publicada).
- `docs/fotografias-explorar.md` — fotografias reais da tela Explorar: procedência, licença, contrato e validação.
- `docs/atlas-anatomico.md` — classificação muscular e figuras.
- `docs/tela-grupo-muscular.md` — tela do grupo (região → grupo), filtros derivados do catálogo e contrato de endereço.
- `docs/testes-paridade.md` — suíte de paridade.
