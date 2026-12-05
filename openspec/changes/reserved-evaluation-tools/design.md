# Desenho das ferramentas reservadas

## Fronteiras e decisões confirmadas
Preservar dinheiro e ferramentas em Go. O conversor Python usa os validadores e o
manifesto do exportador existente; não infere livro, taxas ou histórico de respostas.
O coletor Go usa `advisor.Answer`, `systemWrapper` e os mesmos tipos do replay. Não aplica
propostas nem persiste dados financeiros. Os limites do comparador continuam valendo.

O adaptador `llm.NewOllama` usa cliente HTTP privado compartilhado, com proxy de ambiente
e sem comprovação de `done`. Para não alterar `internal/`, o laboratório mantém um codec
local pequeno para `/api/chat`, com o formato e a amostragem atuais do adaptador, cliente
próprio sem proxy/redirect e leitura limitada. A diferença deliberada é `keep_alive: 0`,
para liberar o modelo após cada pedido, e emissão de texto só após stream íntegro.
Quando o servidor não fornece IDs de ferramenta, o laboratório inclui a rodada no ID
interno para evitar colisões no replay. Esses IDs não são enviados no HTTP, como no
adaptador atual. Erros recuperáveis preservam classes sanitizadas e texto oculto recebe
filtro equivalente, com regressão contra o adaptador nativo no mesmo servidor falso.
Isso afeta latência; não comparar tempos com os benchmarks históricos como se fossem
equivalentes. Conferir compatibilidade e tamanho em tokens antes de autorizar coleta
real: o limite de bytes e o fim íntegro não provam que a janela8192 não truncou o prompt.

## Testes e aceite
Unitários de conversão e integração de arquivos temporários; servidor `httptest` para
identidade, redirecionamento, limites, cancelamento, stream incompleto e fluxo real do
consultor. Conferir replay após wrapper e todas as rodadas. Nenhum teste acessa o Ollama
instalado. `make test`, Python, OpenSpec e gate affected verificam a entrega.

## Decisões ainda abertas
Modelo-base e critério de erro residual são propostas em `PROPOSTA-AVALIACAO.md`.
Casos e rubrica são rascunhos, não gold aprovado. Falta autorização separada para coleta
e seleção do conjunto final. RAG, revisão especializada, treino e runtime ficam fora.
Não marcar a comparação 5.2.6 como concluída só porque a infraestrutura passou.

## Prazos após a revisão do Claude
App/replay conservam os limites anteriores. Coleta tem padrão90s por caso, global
derivado do número de casos mais15s, máximo3min por caso e2h de captura. Isso acomoda
o split valid sem assumir o desempenho do benchmark antigo; coleta real continua
sem autorização. Lotes acima do teto são recusados antes de conectar.
Timeout/cancelamento permite apenas verificação local adicional de5s, sem modelo;
se a integridade permanecer conferível, salva diagnóstico com todos os casos reprovados
e identidade posterior não verificada. Caso contrário, recusa a saída. Nenhum resultado
parcial vira aprovação. Servidor falso lento testa o término e a preservação do diagnóstico.
