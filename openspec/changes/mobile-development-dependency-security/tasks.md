## 1. Correção e regressão
- [x] 1.1 Reproduzir os alertas e conferir os consumidores reais e licenças.
- [x] 1.2 Fixar versões e atualizar o lock, sem atualizar o Capacitor ou o runtime.
- [x] 1.3 Cobrir extração dos modelos reais e impedir auditoria com dev omitido.

## 2. Integração
- [x] 2.1 Validar sync Android/iOS, licenças, gates e build Android local.
  - 23 testes unitários Android, sem falhas ou skips; debug e release compilados.
    Release assinada só com a chave de teste local: 18.899.163 bytes, abaixo de 19 MiB.
    Gate completo inclui E2E em portas isoladas; auditoria npm completa com zero achados.
- [ ] 2.2 Abrir PR separado e acompanhar CI; não publicar app nem contornar checks.
- [ ] 2.3 Confirmar os builds e testes nativos Android/iOS no CI antes de integrar.
  - Não houve build iOS local; sync e extração de modelos não substituem xcodebuild.
