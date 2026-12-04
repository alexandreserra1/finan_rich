## 1. Regressões
- [x] 1.1 Cobrir os guards Go por entradas negativas com motivo explícito e controle válido.
- [x] 1.2 Reproduzir e corrigir a combinação ausente em validação.
- [x] 1.3 Medir os operadores novos, distinguindo morte, equivalência e execução inválida.

## 2. Entrega
- [x] 2.1 Executar testes Go/Wasm, Python, OpenSpec e gates.
- [x] 2.2 Abrir PR sem merge, acompanhar CI e gerar pacote sem autorização de treino.
  - Entrega histórica #81 e pacote corpus-review-fgp7p3h9 na worktree cobertura-guardas-corpus.
    O job engineering do PR permaneceu reprovado pelo cross-spawn; o #82 corrigiu a
    dependência na main. Não declarar esse CI antigo inteiramente verde. O #83 passou
    nas 12 verificações, sem transferir aprovação semântica ao corpus posterior.

## 3. Sobras da revisão do Claude ao #81, autorizadas em 03/12/2026
- [x] 3.1 Cobrir alvo não citado, duplicado apagado e descrição incompleta; as três mutações
  correspondentes sobreviviam aos testes anteriores e agora falham.
- [x] 3.2 Manter uma só guarda de pedido vazio na validação de injeção. O corpus não muda.
