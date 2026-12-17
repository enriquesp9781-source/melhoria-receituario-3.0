# Gerador de Receituário 3.0.2

Evolução do aplicativo HTML existente. Mantém a identidade visual, os campos, o formato de registros e a compatibilidade com os backups HTML/JSON das versões anteriores.

## Arquivos

- `index.html`: interface do aplicativo.
- `servidor.js`: servidor HTTP, API `/lista`, manifesto PWA e Service Worker.
- `package.json`: inicialização no Render com Node.js 18 ou superior.
- `icone.svg`, `icone-192.png`, `icone-512.png`, `apple-touch-icon.png`: ícones.
- `TESTES.md`: resumo dos testes realizados e limitações da validação.

## Melhorias da versão 3.0.2

- Corrigida a injeção do Service Worker: a busca pelo fechamento do documento agora considera somente as tags finais reais, sem corromper o JavaScript do gerador de backups.
- Manifesto, ícones e registro do Service Worker declarados diretamente no HTML.
- Cache da interface e dos recursos PWA; as rotas da API `/lista` e `/ping` não entram no cache.
- Aviso de falta de conexão e salvamento local com sincronização ao reconectar.
- Ajustes de layout para celular e computador.
- Impressão/PDF corrigida para exibir a folha do receituário sem o formulário e a lista de registros.
- Nome sugerido do PDF baseado no procedimento. A geração usa a janela de impressão do navegador; escolha “Salvar como PDF”.
- Sincronização compara a resposta efetivamente confirmada pelo servidor antes de marcar um registro como salvo.
- Desempate determinístico para duas alterações com o mesmo horário, mantendo a mesma decisão no navegador e no servidor; exclusões vencem edições em empate.
- Gravação atômica e backups JSON rotativos no servidor.
- Validação de identificadores e limite de 2 MB por envio à API.
- Compatibilidade com `receitas-local-v2`, `receitas-local-v1`, configuração antiga e backups HTML/JSON.

## Executar localmente

Requer Node.js 18 ou superior. Defina a senha antes de iniciar.

Linux/macOS:

```bash
SENHA='uma-senha-forte' npm start
```

Windows PowerShell:

```powershell
$env:SENHA = 'uma-senha-forte'
npm start
```

Acesse `http://localhost:3000`.

## Publicar no Render

Use os arquivos no mesmo repositório conectado ao serviço Node. O comando de inicialização continua sendo `npm start`.

Configure a variável de ambiente `SENHA` com a senha usada na tela “Servidor e senha”. Mantenha a mesma senha e o endereço do servidor que já estão configurados nos aparelhos.

### Persistência dos dados

O servidor grava `registros.json` e a pasta `backups` dentro de `PASTA_DADOS`. Sem essa variável, o diretório padrão é `dados` dentro do projeto.

**Não considere o sistema de arquivos padrão do Render como armazenamento permanente.** Serviços gratuitos usam sistema de arquivos efêmero e não aceitam disco persistente. Para manter os arquivos JSON após reinicializações e deploys, conecte um disco persistente a um serviço pago compatível e configure `PASTA_DADOS` com o caminho exato do ponto de montagem. Exemplo:

- Mount Path: `/var/data`
- `PASTA_DADOS`: `/var/data`

Como alternativa, use um banco de dados gerenciado. Se usar disco persistente, mantenha o serviço em uma única instância: o disco local persistente do Render é associado a uma instância de serviço.

Documentação oficial:
- https://render.com/docs/free
- https://render.com/docs/disks

### Atualizar sem perder registros

1. Antes de substituir os arquivos, abra o aplicativo atual em **cada aparelho** e use **Backup**. Guarde os arquivos em local seguro.
2. Preserve o arquivo de dados existente (`registros.json`) e a pasta `backups`. Não os apague nem renomeie.
3. Mantenha as variáveis `SENHA` e `PASTA_DADOS` com os mesmos valores já utilizados, salvo se estiver migrando deliberadamente o armazenamento.
4. Substitua os arquivos do projeto pelos desta versão e faça o deploy.
5. Abra o aplicativo com internet e aguarde aparecer “Servidor OK · tudo salvo”. Confira os registros em cada aparelho.
6. Se faltar algum registro local, use **Importar** para recuperar o backup correspondente.

**Não faça o deploy antes de confirmar onde os dados atuais estão armazenados.** Se o serviço atual usa o armazenamento efêmero, faça e guarde os backups antes de atualizar.

## Instalar no dispositivo

- Android/Chrome: abra o endereço HTTPS do aplicativo. Use **Instalar aplicativo** quando aparecer; se não aparecer, abra o menu do navegador e selecione instalar/adicionar à tela inicial.
- iPhone/iPad: abra no Safari, toque em Compartilhar e escolha **Adicionar à Tela de Início**.
- Computador: use o botão de instalação do navegador, quando disponível.

A primeira abertura precisa de internet para baixar a interface e registrar o Service Worker. Depois disso, a interface pode abrir offline. A sincronização com o servidor exige internet.

## Como os dados são armazenados

- Cada aparelho mantém uma cópia no `localStorage` do navegador.
- O servidor mantém a lista compartilhada no arquivo `registros.json`.
- O servidor cria cópias JSON rotativas na pasta `backups`.
- A exclusão é propagada como uma marca de exclusão, para evitar que o registro reapareça numa sincronização posterior.
- O PDF é gerado pela opção de impressão do navegador.

A senha da API continua armazenada no `localStorage`, como na versão anterior. Use uma senha forte e não compartilhe o acesso. Mantenha backups externos periódicos; o armazenamento local do navegador não substitui um backup.
