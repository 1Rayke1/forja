# Cliente antigo (fixture de teste)

Cópias **byte a byte** dos arquivos da base `0ac4521` (merge do PR #86 na `main`),
anterior ao protocolo de sincronização:

- `assets/js/forja-core.js`
- `assets/js/forja-auth.js`
- `assets/js/forja-auth-data.js`
- `assets/js/forja-cloud.js`

O harness (`tests/helpers/harness.mjs`) serve estes arquivos no lugar dos atuais
quando uma janela é iniciada com `{ root: legacyRoot }` (`tests/helpers/legacy-client.mjs`).
Os demais arquivos continuam vindo do repositório. Assim os testes de "cliente
antigo" e "aba antiga" exercitam o código antigo de verdade, em vez de simular
o comportamento dele no servidor.

Não edite estes arquivos. Para conferir que continuam idênticos à base:

```bash
for f in forja-core.js forja-auth.js forja-auth-data.js forja-cloud.js; do
  git show 0ac45218f0fdf49e09c891a5d41db22d6b0f89e8:assets/js/$f | cmp - tests/fixtures/legacy-client/assets/js/$f
done
```

Quando o protocolo for incorporado à `main`, esta fixture pode ser removida e os
testes que dependem dela passam a usar o cliente atual como "antigo" apenas se
houver uma versão anterior congelada; enquanto isso, mantenha a fixture.
