# Relatório de testes — Gerador de Receituário 3.0.2

Os testes foram executados em ambiente local e isolado, com dados fictícios e diretórios temporários. Nenhum registro real do usuário foi acessado ou alterado.

## Resultados

| Grupo | Resultado |
|---|---:|
| API Node.js e rotas HTTP | 22 aprovados / 0 reprovados |
| Interface em Chromium headless com API simulada | 20 aprovados / 0 reprovados |
| Lógica do Service Worker em ambiente simulado | 5 aprovados / 0 reprovados |
| Sintaxe JavaScript do servidor e scripts HTML | Aprovada |
| Verificação de IDs HTML e referências JavaScript | 35 IDs, sem duplicados; 34 referências, nenhuma ausente |
| Teste da injeção alternativa do PWA no servidor | Aprovado |

## O que foi exercitado

- Inicialização do servidor e respostas de `/`, `/ping`, `/manifest.json`, `/sw.js` e ícones.
- Rejeição de senha ausente/incorreta, JSON inválido, corpo que não é lista, ID vazio e envio acima de 2 MB.
- Criação e leitura de registros, atualização antiga, desempate de atualizações no mesmo milissegundo e exclusão.
- Criação de `registros.json`, backup automático e leitura dos dados depois de reiniciar o processo usando o mesmo diretório de dados.
- Cadastro pela interface, prévia, armazenamento local, regras de impressão, chamada do diálogo de impressão e exportação de backup HTML.
- Importação de backup HTML e JSON.
- Sincronização simulada entre dois perfis de navegador, propagação de edição e exclusão.
- Salvamento local offline e envio após o evento de reconexão.
- Pré-cache do shell PWA, limpeza de cache antigo, desvio das rotas de API e fallback da página inicial offline.
- Teste da correção que impede o servidor de inserir o script PWA dentro do código JavaScript de exportação de backups.

## Limites desta validação

- A interface foi exercitada em Chromium headless com uma API simulada; a API Node.js real foi testada separadamente por HTTP local.
- O Service Worker foi testado com simulação de `CacheStorage` e eventos. Não foi possível executar a instalação PWA real em um navegador de aparelho nesta sessão.
- O PDF foi validado quanto à chamada de `window.print()` e às regras CSS de impressão. A geração física do arquivo depende do diálogo de impressão e da opção “Salvar como PDF” no navegador.
- Não foi possível confirmar o estado do endereço de produção no Render nesta sessão. Portanto, este relatório não confirma que a versão 3.0.2 já está publicada.
- Não foi possível verificar o plano do serviço Render, o valor de `PASTA_DADOS`, a existência de disco persistente ou o conteúdo atual de `registros.json`.

## Conclusão

Os testes locais aprovados indicam que o pacote 3.0.2 está tecnicamente consistente para uma implantação controlada. Antes de publicar, faça backup em cada aparelho e confirme a configuração de persistência do armazenamento no Render. A implantação e o teste final no endereço público ainda são etapas pendentes.
