## Visão geral

A operação Capaxero tem três partes: a tela do totem que o motociclista usa, o painel do operador escondido no próprio totem, e o site Capaxero Cloud, onde dono e administrador acompanham tudo a distância.

| Parte | O que é | Quem usa | Como acessar |
| --- | --- | --- | --- |
| Tela do totem | App Android em tela de toque, em modo quiosque | Cliente (motociclista) | Já aberta na máquina |
| Painel do operador | Área de manutenção dentro do app do totem: atuadores, sensores, preços, rede | Técnico / operador | 3 toques no logotipo + login |
| Capaxero Cloud | Site de gestão: estações, vendas, OMs, insumos, cupons, relatórios | Administrador e donos | capaxero.cloud com usuário e senha |

O totem envia telemetria (estado, ciclos, vendas, sensores) para o Capaxero Cloud pela internet e recebe de volta preços, cupons, vídeos e comandos remotos. Sem internet a máquina continua higienizando, mas PIX, validação de cupom online e o acompanhamento pelo site param.

**Sobre os prints:** todos são capturas reais do app do totem versão 2.0.3 (build 6) e do site Capaxero Cloud. As telas do totem foram tiradas num emulador 1280×800 (mesma resolução do totem) em modo simulação de hardware, e as do site num servidor de teste. Por isso os valores, o totem `CPX-TUTORIAL` e o cupom `TUTORIAL100` são dados de teste.

# 1. Como usar a máquina (cliente)

O cliente escolhe o plano, paga, coloca o capacete e aperta iniciar; o ciclo dura de 6 a 8 minutos. Cada passo abaixo mostra a tela real do totem.

### Passo 1 — Tela inicial

Com a máquina livre aparece o selo verde **Máquina Pronta**. Toque em **Iniciar higienização** para começar. O botão **Destravar porta** serve para abrir a cabine antes de pagar (por exemplo, para o cliente colocar o capacete).

![Tela inicial do totem](totem/01_home.png)

### Passo 2 — Escolher o plano

Selecione um dos três planos. O contador no topo (45 s) é o tempo de inatividade: se ninguém tocar, a máquina volta à tela inicial.

| Plano | Para quê | Duração | Preço (exemplo) |
| --- | --- | --- | --- |
| Básica | Uso diário | 6 min | R$ 14,00 |
| Intermediária (mais popular) | Ciclo completo balanceado | 7 min | R$ 17,00 |
| Avançada | Limpeza pesada | 8 min | R$ 20,00 |

Preços e tempos são configurados por máquina (ver seção 2, aba **Planos & Tempos**, e a seção 5, **Configurar estação** no site). Os valores acima são os do teste.

![Seleção de plano](totem/02_modos.png)

### Passo 3 — Pagar

A tela mostra o resumo do pedido e três formas de pagamento: **PIX** (QR Code na tela), **Crédito** e **Débito** (aproximação ou chip no pinpad). Só aparecem as formas ativadas no painel do operador (aba **Pagamentos**). Aqui o contador é de 90 s.

![Tela de pagamento](totem/03_pagamento.png)

Se o cartão não for lido, a máquina mostra **Pagamento não aprovado** e o motivo; toque em **Cancelar Pagamento** e tente de novo. Neste print o pinpad não estava conectado (emulador).

![Pagamento não aprovado no crédito](totem/03c_credito.png)

### Passo 3b — Usar cupom (opcional)

No quadro amarelo **Tem cupom?** toque em **Digitar**, escreva o código (ou aproxime o QR Code do leitor EM2003X) e toque em **Aplicar Cupom**. O app valida o cupom online no Capaxero Cloud. Se o desconto for de 100%, a máquina pula o pagamento e vai direto para a colocação do capacete.

![Janela de cupom](totem/03b_cupom.png)

### Passo 4 — Colocar o capacete

Siga as três instruções da tela: capacete com a abertura para baixo, de preferência com a viseira fechada, e porta da cabine bem fechada. A faixa verde no rodapé mostra o **sensor físico da porta**: *Porta Fechada (Pronta)* quando está travada, ou *Porta Aberta (Aguardando Fechamento)*. Se precisar abrir de novo, use **Destravar Porta**.

![Coloque seu capacete](totem/04_inserir.png)

Ao tocar em **Iniciar higienização**, a máquina pergunta se a porta está fechada. Responda **Sim** só se estiver. Se o sensor ainda indicar porta aberta, aparece o aviso **Porta da cabine aberta**: empurre a porta até travar e toque em **Verificar & Iniciar**.

![Aviso de porta aberta](totem/04c_confirma_porta.png)

### Passo 5 — Acompanhar o ciclo

O ciclo tem quatro fases, mostradas em ordem na parte de baixo, com o tempo restante no círculo:

1. **UV-C Germicida** — esterilização com luz ultravioleta.
2. **Névoa Sanitizante** — saturação com líquido sanitizante.
3. **Secagem Térmica** — ar quente.
4. **Ozônio / Fragrância** — neutraliza odores e aplica o aroma.

A área de cima é o espaço de vídeo publicitário, enviado pelo painel Cloud (sem vídeo enviado, aparece o aviso para enviar).

![Fase 1 UV-C](totem/05_ciclo.png)

![Fase 2 Névoa](totem/05b_ciclo.png)

![Fase 3 Secagem](totem/05c_ciclo.png)

![Fase 4 Ozônio](totem/05d_ciclo.png)

### Parar o ciclo no meio

Toque em **Parar**. A máquina pede confirmação: **Continuar Ciclo** mantém tudo como está; **Parar Agora** desliga na hora as lâmpadas UV e os aquecedores, faz 5 segundos de exaustão para tirar os vapores e só então destrava a porta.

![Confirmar parada](totem/06_parar.png)

### Passo 6 — Retirar o capacete

Ao fim das quatro fases a máquina destrava a porta, o cliente retira o capacete e a tela volta ao início. *(Esta tela final não tem print: não consegui capturá-la no teste.)*

Se a porta for aberta à força durante o ciclo, o intertravamento de segurança desliga UV, aquecedor e névoa imediatamente.

# 2. Painel administrativo e teste de atuadores

O painel do operador fica dentro do app do totem e serve para testar cada relé, ler os sensores, ajustar preços e configurar a rede. Use-o com a máquina vazia: ligar UV, névoa ou aquecedor com alguém ou algo na cabine é perigoso.

### Como entrar

1. Na tela inicial, toque **3 vezes seguidas no logotipo Capaxero** (canto superior esquerdo). O mesmo gesto funciona em qualquer tela do cliente.
2. Na janela **Acesso Administrativo**, digite o **login do operador** e a **senha de acesso** (fornecidos pela Capaxero; não estão neste documento). O olho à direita mostra a senha.
3. Toque em **Entrar no Painel**. Login ou senha errados mostram *Credenciais incorretas*.

![Acesso administrativo](totem/08_login_adm.png)

![Login preenchido](totem/08b_login_preenchido.png)

### As seis abas

No topo do painel ficam o nome do totem, o ID da máquina e o estado da porta serial (**UART Conectada** em verde quando a placa de relés responde). Abaixo, as abas:

| Aba | Para que serve |
| --- | --- |
| Faturamento | Total acumulado, número de ciclos, divisão por plano e por forma de pagamento, e as transações recentes |
| Planos & Tempos | Preço e duração de cada fase dos três planos |
| Pagamentos | Liga/desliga PIX, crédito e débito e testa o pinpad |
| Atuadores | Teste manual de relés e leitura de sensores (esta seção) |
| Identificação | Nome, ID, servidor, porta serial, polaridade da porta e fixação de tela |
| Logs | Console em tempo real com tudo que a máquina faz |

![Painel aba Faturamento](totem/09_painel_faturamento.png)

### Aba Atuadores — teste de relés

A coluna da esquerda, **Atuadores & Relés (0xE1)**, lista os nove relés da placa. Cada linha tem um interruptor: ligado fica azul com a bolinha amarela; desligado fica cinza. O botão vermelho **Desligar Todos** corta todos de uma vez.

| Relé (nome na tela) | Canal | O que é | O que você deve observar ao ligar |
| --- | --- | --- | --- |
| Electronic Lock | CH4 | Trava da porta | Estalo da trava; porta solta. Muda o sensor de porta |
| Inlet Fan | CH6 | Insuflador de entrada de ar | Ventoinha soprando ar para dentro da cabine |
| Heater | CH7 | Soprador térmico (ar quente) | Saída de ar quente (cuidado: queima) |
| Exhaust Fan | CH8 | Exaustão | Ar sendo puxado para fora |
| Smoke Machine Control | CH9 | Gatilho da névoa | Disparo da névoa (no ciclo normal o CH12 liga antes, para pré-aquecer o fogger) |
| Sterilization Lamp 3 | CH10 | Lâmpadas UV-C | Luz UV acesa. **Não olhar** |
| Purifier | CH11 | Gerador de ozônio/plasma | Gerador ligado; cheiro característico de ozônio |
| Smoke Machine Power | CH12 | Alimentação do fogger | Fogger energizado e aquecendo |
| Perfume | CH13 | Válvula de fragrância | Estalo curto da válvula e borrifada do aroma |

![Aba Atuadores](totem/12_atuadores.png)

**Passo a passo do teste**

1. Confira que a cabine está vazia e a porta fechada.
2. Toque no interruptor do relé que quer testar. Ele fica azul.
3. Confirme na máquina o efeito da coluna «O que você deve observar».
4. Desligue o interruptor (ou toque em **Desligar Todos**) antes de passar ao próximo.
5. Role a lista para baixo para chegar até **Perfume (CH13)**, o último relé.

![Relés ligados](totem/12b_atuadores_ligados.png)

![Depois de Desligar Todos](totem/12c_desligar_todos.png)

O print acima mostra **Inlet Fan** e **Heater** ligados e depois o resultado de **Desligar Todos**. Para testar a trava, ligue o Electronic Lock: a porta deve destravar e o sensor de porta, na coluna da direita, deve passar de Fechada para Aberta. *(No print do emulador o sensor ficou em Fechada porque a polaridade estava invertida e a porta é simulada; na máquina física confira a mudança de estado.)*

![Teste da trava](totem/12d_trava_destravada.png)

> **Atenção:** UV-C (CH10), névoa (CH9) e aquecedor (CH7) são desligados pelo intertravamento de segurança se o sensor indicar porta aberta. Teste esses três sempre com a porta fechada e não os deixe ligados sem necessidade.

### Coluna da direita — sensores e leitor

- **Sensores em tempo real (0xD2):** a máquina tem dois sensores físicos. **Sensor de Porta (canal 4)** mostra *Fechada (Travada/Pronta)* ou *Aberta*; **Nível Sanitizante (canal 1)** mostra *Líquido OK (Cheio)* ou reservatório baixo. O botão **Ler Agora** força uma nova leitura.
- **Polaridade de Porta & Trava:** se o sensor mostrar o contrário da realidade (porta fechada aparecendo como aberta), ligue **Sensor Invertido**. Se a trava destravar quando deveria travar, ligue **Acionamento Invertido**. Os mesmos botões estão na aba Identificação.
- **Câmera / Leitor Óptico (EM2003X):** o botão **Detectar** procura a câmera/leitor de QR Code de cupom e lista os cupons sincronizados com o uso de cada um.

### Onde conferir o resultado

Cada acionamento aparece na aba **Logs**, por exemplo *Relé Inlet Fan (CH6) -> LIGADO*. Se o interruptor mudou na tela mas nada aconteceu na máquina, o log mostra se o comando saiu; se a porta serial estiver desconectada, veja a seção 3.

![Aba Logs](totem/14_logs.png)

### Outras abas de apoio

- **Planos & Tempos:** mostra se a fonte é *Parametrização Online (Nuvem)* ou *da Máquina (Local)*. No modo online as alterações são sincronizadas com o servidor; toque em **Salvar Alterações de Preços e Tempos** para gravar.
- **Pagamentos:** liga e desliga PIX, crédito e débito, mostra o ambiente da Cielo (homologação ou produção) e tem o botão **Testar Pinpad**, que verifica a conexão USB com o pinpad Gertec PPC930.

![Aba Planos e Tempos](totem/10_planos.png)

![Aba Pagamentos](totem/11_pagamentos.png)

# 3. Conectar a máquina à internet

O app do totem não tem tela própria de Wi-Fi: a rede é configurada nos ajustes do Android do aparelho. Como o app trava a tela em modo quiosque, o caminho é liberar a tela, ligar a rede no Android e depois voltar ao app para testar. Se o totem usa cabo de rede (Ethernet), basta conectar o cabo e pular direto para o passo 5.

**Aviso sobre os prints desta seção:** as telas do Android (passos 3 e 4) são do emulador, Android 15 em português. No totem real a placa roda Android 11 ou superior e os menus podem ter outro visual, mas os nomes (Wi-Fi, Adicionar rede) são os mesmos.

1. **Entre no painel do operador** (seção 2) e abra a aba **Identificação**. Na parte de baixo o cartão verde mostra **Fixação de Tela Nativa (Lock Task): ATIVA**, ou seja, a barra de notificações e os botões do Android estão bloqueados.

![Aba Identificação, tela fixada](totem/13_identificacao.png)

2. Toque em **Desafixar (Liberar)**. O cartão fica laranja com **DESAFIXADA** e a mensagem *Tela desafixada — botões do Android liberados para manutenção*. Se o botão não liberar, o próprio app indica o jeito manual: manter pressionados **Voltar** e **Recentes** ao mesmo tempo.

![Tela desafixada](totem/13d_desafixado.png)

3. Abra as **Configurações do Android** (barra de notificações ou tela inicial do Android) e entre em **Rede e Internet → Internet (Wi-Fi)**. Confira que o interruptor **Wi-Fi** está ligado e toque na rede da loja. Digite a senha e conecte; a rede conectada aparece com o status **Conectada**.

![Lista de Wi-Fi do Android](totem/16_wifi_lista.png)

4. Se a rede estiver oculta ou não aparecer na lista, toque em **Adicionar rede**, digite o nome exato no campo **Nome da rede** (SSID), escolha a **Segurança** (normalmente WPA/WPA2) e toque em **Salvar**.

![Adicionar rede](totem/16b_wifi_adicionar.png)

5. Volte ao app Capaxero, abra o painel na aba **Identificação** e confira o campo **URL do Servidor / Backend Web**. O padrão de fábrica é `https://capaxero.cloud/api/v1`. Servidores públicos exigem `https://`; o `http://` só funciona em servidor da rede local (por exemplo `http://192.168.x.x:3000`).
6. Toque em **Testar Conexão** para validar (veja a seção 4).
7. **Antes de sair, toque em Fixar Tela** no mesmo cartão de Fixação de Tela. Sem isso, qualquer cliente consegue sair do app e mexer no Android.

> **Dica:** os prints desta seção usam um servidor de teste local (`http://10.0.2.2:3000`, o endereço do computador visto pelo emulador). Na máquina real use o endereço do seu servidor Capaxero Cloud.

# 4. Verificar a conexão

Há três formas de confirmar que a máquina está falando com o Capaxero Cloud: o botão de teste no totem, os logs do totem e o painel no site.

### No totem: botão Testar Conexão

No painel do operador, aba **Identificação**, toque em **Testar Conexão**. O resultado aparece em uma linha logo abaixo do endereço do servidor:

- **Verde — *Conectado ao Capaxero Cloud com sucesso! (HTTP 200 • 663ms)*:** a internet e o servidor estão ok. O tempo em milissegundos mostra a velocidade da resposta.
- **Vermelho — *Falha na conexão (2065ms): Failed to connect to ...*:** o totem não alcançou o servidor. Veja a lista de causas abaixo.

![Teste de conexão com sucesso](totem/13b_testar_conexao.png)

![Teste de conexão com falha](totem/17_conexao_falhou.png)

### No totem: aba Logs

Quando a conexão está boa, a aba **Logs** repete a cada cerca de 16 segundos a linha *Sincronizados 4 cupons online da central Cloud* (o número muda com a quantidade de cupons). Se essa linha parou de aparecer, o totem está sem acesso ao servidor. Na aba **Planos & Tempos**, o botão **Sincronizar Agora** força a sincronização de preços e tempos.

### O que o cliente vê sem conexão

Sem internet a máquina continua abrindo, mas o **PIX** não gera o QR Code e mostra *Não foi possível gerar o QR Code PIX agora (serviço indisponível). Verifique a conexão do totem e tente novamente.* Cartão no pinpad e cupons já sincronizados continuam disponíveis conforme o que está salvo na máquina; a validação online de cupom novo e o envio das vendas ao site só voltam com a rede.

![PIX sem conexão](totem/18_pix_falha_conexao.png)

### No site: a estação está online?

Na página **Estações** do Capaxero Cloud:

- O quadro **Máquinas ativas** mostra *quantas estão online / total* (por exemplo **1/1 online**) e quantas estão higienizando agora.
- O cartão da máquina mostra o status (*Disponível*, *Ocupado*, *Manutenção* ou *Offline*) e, durante um ciclo, a fase em andamento.
- Ao clicar no cartão, o detalhe mostra o estado da trava da porta, o estoque de sanitizante, a **última leitura** com data e hora e a versão do app instalada.

![Estações no site](site/s02_estacoes.png)

![Detalhe da máquina](site/s04_detalhe_totem.png)

### Se a conexão falhar

1. **Wi-Fi do Android:** abra os ajustes (seção 3) e confirme que a rede está *Conectada*. Abra qualquer página no navegador do aparelho para ver se há internet de verdade (algumas redes pedem login).
2. **Endereço do servidor:** confira a URL na aba Identificação. Endereço público precisa de `https://`; um `http://` para domínio público é recusado pelo Android.
3. **Servidor:** confirme que o Capaxero Cloud está no ar abrindo o site em outro aparelho.
4. **Rede da loja:** roteadores com filtro ou firewall podem bloquear o domínio; teste com o hotspot do celular.
5. Após corrigir, toque de novo em **Testar Conexão** e depois em **Fixar Tela**.

# 5. Como usar o site (Capaxero Cloud)

O site é onde o administrador e os donos acompanham máquinas, vendas, manutenção e custos. Funciona no computador e no celular. Os prints desta seção vêm de um servidor de teste com uma única máquina (`CPX-TUTORIAL`) e dois ciclos feitos com cupom, por isso o faturamento aparece zerado ou baixo.

### Entrar

Abra capaxero.cloud, informe **e-mail, CNPJ ou usuário** e a **senha**, e toque em **Entrar**. O olho no campo de senha mostra o que foi digitado. O ícone de lua/sol no canto troca entre tema escuro e claro. Donos de máquina veem só as próprias máquinas; o administrador (selo **Admin** no topo) vê toda a rede e tem páginas e ações extras marcadas como *Somente admin*.

![Login do site](site/s01_login.png)

### Como a tela é organizada

- **Menu lateral:** Estações, Locais, Manutenção, Insumos, Dashboard, Custos, Cupons & Vouchers, Cadastros e Funcionários.
- **Filtrar por vínculo** (topo): *Todos*, *Franqueados* ou *Próprias*. O filtro vale para todas as páginas.
- **Busca:** procura por totem, local, dono ou OM.
- **Seu nome** (canto direito): abre o menu da conta.

### Estações — visão em tempo real

A página inicial mostra quatro indicadores (faturamento de hoje, ciclos de hoje, máquinas ativas e alertas técnicos) e, abaixo, as máquinas agrupadas por local. Quando uma máquina está higienizando, o cartão mostra a fase atual em tempo real.

![Estações durante um ciclo](site/s03_estacoes_ciclo.png)

Clique em um cartão para abrir o detalhe da máquina. Na aba **Visão geral** você vê dono, ponto de instalação, estado atual, trava da porta, faturamento e ciclos do dia, estoque de sanitizante e versão do app. Os botões no rodapé:

| Botão | O que faz |
| --- | --- |
| Atualizar (no estoque) | Lê de novo o nível do sanitizante |
| Atualizar app | Envia a versão do app publicada no Cloud para a máquina |
| Configurar | Abre preços, tempos e formas de pagamento da estação |
| Parametrizar Cielo | Credenciais da Cielo daquela máquina |
| Manutenção | Abre uma ordem de manutenção e tira a máquina de operação |
| Excluir Máquina | Remove a máquina do sistema. **Ação grave: use só se tiver certeza** |
| Distribuir (só admin) | Troca o dono da máquina |

![Detalhe da máquina](site/s04_detalhe_totem.png)

Em **Configurar** você define, para cada plano (Básica, Intermediária, Avançada), se ele está **Ativado**, o **preço** e a duração de cada fase em segundos. O total do ciclo é recalculado embaixo de cada plano. As mudanças chegam ao totem pela sincronização.

![Configurar estação](site/s04b_configurar.png)

Na aba **Histórico de vendas** aparecem o gráfico de ciclos por dia, as vendas confirmadas, o faturamento total, o ticket médio, os dias com venda e a tabela de vendas (data, modalidade, forma de pagamento e valor). **Exportar para Excel** baixa o histórico completo.

![Histórico de vendas](site/s05_historico_totem.png)

### Locais

Cadastre os pontos de instalação: toque em **+ Novo Local** ou clique no mapa no ponto desejado (a busca por endereço ajuda). A tabela lista código, nome, endereço, totem, faturamento do dia e status. Mais abaixo ficam **Realocar estação** (mover uma máquina de local; fica registrado no histórico) e **Trocar dono da máquina** (somente admin).

![Locais](site/s06_locais.png)

### Manutenção

Acompanha as ordens de manutenção (OM): quantas estão abertas, quantas máquinas estão fora de operação e quantas foram resolvidas nos últimos 30 dias. Para abrir uma OM, toque em **+ Nova Ordem de Manutenção**, escolha a máquina, o tipo (mecânico, elétrico, sensor, limpeza ou outro), a prioridade (baixa, média ou alta) e, se quiser, a equipe responsável. A tabela filtra por **Abertas**, **Resolvidas** ou **Todas**. A **Rota semanal do técnico** monta o roteiro de visitas por dia da semana com **+ Adicionar Parada**.

![Manutenção](site/s07_manutencao.png)

![Nova ordem de manutenção](site/s07b_nova_om.png)

### Insumos

Controla o sanitizante e o finalizador usados nas lavagens. Em **Catálogo e preços** cadastre cada insumo (embalagem e preço). Quando trocar o galão numa máquina, toque em **+ Colocar insumo** e informe qual insumo foi instalado: o sistema passa a contar as lavagens desde a troca, calcula o consumo e o **custo de insumo por lavagem** e avisa quando o estoque estimado chega a 15% ou menos. O **Histórico de trocas** guarda cada troca com período, lavagens, preço pago e quem trocou.

![Insumos](site/s08_insumos.png)

### Dashboard e relatórios

Escolha local, dono e máquina nos filtros e o período (**Hoje**, **7 dias**, **30 dias**, **Mês** ou **Período** personalizado). A página mostra faturamento total, ciclos, máquinas ativas, OMs abertas, os históricos de faturamento e de ciclos e os rankings por máquina e por dono. **Gerar relatório** cria o relatório geral, por dono ou por máquina do período escolhido.

![Dashboard](site/s09_dashboard.png)

### Custos (só admin)

Cadastra os custos operacionais usados nos relatórios: fixos mensais (energia, internet, aluguel, software) e percentuais sobre o resultado (marketing, manutenção). Cada item pode estar **Cobrado** ou **Isento** e vale para todas as máquinas, a menos que você use **Ajustar nesta máquina**. Os valores da tela são os padrões do sistema, não dados reais da sua operação.

![Custos](site/s13_custos.png)

### Cupons & Vouchers

Todo cupom usado no totem nasce aqui. A tabela mostra código, descrição, desconto, modalidade, máquinas permitidas, usos, limite por CPF e status. Em cada linha: **Editar**, **QR Code** (para imprimir e o cliente ler no leitor do totem), **Resetar** (zera os usos) e **Excluir cupom**.

![Cupons](site/s10_cupons.png)

**Criar um cupom**

1. Toque em **+ Adicionar Novo Cupom**.
2. Preencha o **código** (ex.: VERAO2026) e a **descrição**.
3. Em **Cupom de**, escolha quem enxerga o cupom (a rede toda ou a conta de um dono).
4. Defina a **porcentagem de desconto** (100 = gratuidade) e **quantas vezes pode ser usado**.
5. Defina quantas vezes o mesmo CPF pode usar e se o cliente precisa informar CPF válido.
6. Escolha a **modalidade** (todas ou só Básica, Intermediária ou Avançada) e as **máquinas** onde vale.
7. Toque em **Criar Cupom**. O totem recebe o cupom na próxima sincronização.

![Novo cupom](site/s11_novo_cupom.png)

Depois de criado, a tela mostra o QR Code do cupom, que também abre ao clicar no código na tabela.

![QR Code do cupom](site/s12_cupom_qr.png)

### Cadastros e Funcionários

**Cadastros** lista os donos (nome, CNPJ, e-mail, telefone, empresa, nível, vínculo e máquinas atribuídas); **+ Cadastrar Novo Dono** cria uma conta nova. **Funcionários** lista a equipe de cada dono; **+ Cadastrar Funcionário** dá acesso com permissões e máquinas específicas.

![Cadastros](site/s14_cadastros.png)

![Funcionários](site/s15_funcionarios.png)

# 6. Problemas comuns e soluções rápidas

| O que aparece | Causa provável | O que fazer |
| --- | --- | --- |
| *Porta da cabine aberta* com a porta fechada (ou o contrário) | Polaridade do sensor de porta | Painel → Identificação (ou Atuadores) → ligar ou desligar **Sensor de Porta Invertido** e tocar em **Ler Agora** |
| A trava solta quando deveria travar | Relé da trava com fiação invertida | Ligar **Acionamento Trava Invertido** |
| *Pagamento não aprovado — Falha ao iniciar leitura no Pinpad* | Pinpad desconectado ou sem licença | Conferir o cabo USB; aba Pagamentos → **Testar Pinpad**; ler os logs (*Pinpad não aberto*) |
| PIX não gera o QR Code | Totem sem internet ou servidor fora do ar | Seções 3 e 4 |
| Cupom recusado | O app informa o motivo: limite de usos atingido, cupom não autorizado para este totem, válido só para outra modalidade, ou CPF inválido | Conferir as regras do cupom em Cupons & Vouchers; use **Resetar** só em testes |
| Porta serial sem *UART Conectada* | Cabo ou porta serial errados | Aba Identificação: conferir **Porta Serial UPUS** (padrão `/dev/ttyS0`) e **Baud Rate** (padrão 9600) e salvar |
| Relé liga na tela e nada acontece na máquina | Falha de comunicação com a placa ou relé/fiação com defeito | Ver a aba Logs; se o comando saiu, testar fiação e fonte; abrir uma OM no site |
| Reservatório de sanitizante baixo | Sensor de nível (canal 1) indica baixo | Repor o líquido e registrar a troca em **Insumos → + Colocar insumo**; ciclos pagos podem ser bloqueados até repor |
| Cliente conseguiu sair do app | Tela ficou desafixada após manutenção | Painel → Identificação → **Fixar Tela** |
| Máquina offline no site | Sem internet no totem | Seção 4 |

Se nada resolver, abra uma **ordem de manutenção** no site (página Manutenção) para a máquina sair de operação e o técnico ser acionado.
